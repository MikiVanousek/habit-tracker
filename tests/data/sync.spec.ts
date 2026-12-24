import { expect, test } from '@playwright/test'
import { mark, newHabit, stamper } from '../../src/actions'
import type { Context } from '../../src/actions'
import { markKey, merge, project } from '../../src/model'
import type { Entry } from '../../src/model'
import { BATCH, isScriptUrl, joinLink, readJoinLink, sync, SyncError } from '../../src/sync'
import type { Remote, SyncIO } from '../../src/sync'
import { fakeSheet } from '../sheet'
import type { FakeSheet } from '../sheet'

const KEY = 'k'.repeat(32)
const URL_ = 'https://script.google.com/macros/s/AKfy-abc_123/exec'
const remote: Remote = { url: URL_, key: KEY }

/** A device: its own entries, an outbox of its own unsent ones, how far it has read the sheet. */
function device(name: string, sheet: FakeSheet, now = Date.parse('2026-12-23T03:00:00.000Z')) {
  let n = 0
  let entries: Entry[] = []
  let outbox: string[] = []
  let cursor = 0
  let network: 'up' | 'down' | 'drops replies' = 'up'
  const stamp = stamper({ now: () => now, uuid: () => `${name}-${++n}` })
  const ctx = (): Context => ({ stamp: () => stamp(entries), newId: () => `${name}-h${++n}`, day: '2026-12-23' })
  const io: SyncIO = {
    post: async (_url, body) => {
      if (network === 'down') throw new TypeError('Failed to fetch')
      const reply = sheet.request(body)
      if (network === 'drops replies') throw new TypeError('Failed to fetch') // the sheet got it; we never hear back
      return JSON.parse(reply)
    },
    outbox: async () => entries.filter((e) => outbox.includes(e.id)),
    cursor: async () => cursor,
    save: async (r) => {
      entries = merge(entries, r.received) // from the sheet: not into the outbox
      outbox = outbox.filter((id) => !r.confirmed.includes(id))
      cursor = r.cursor
    },
  }
  return {
    /** What the user does: saved, and queued for the sheet. */
    add(e: Entry | Entry[] | null) {
      const list = e ? ([] as Entry[]).concat(e) : []
      entries = merge(entries, list)
      outbox.push(...list.map((x) => x.id))
    },
    ctx,
    sync: () => sync(remote, io),
    setNetwork: (m: typeof network) => (network = m),
    tick: (ms: number) => (now += ms),
    get entries() { return entries },
    get outbox() { return outbox },
    get view() { return project(entries) },
  }
}
type Device = ReturnType<typeof device>
const readId = (d: Device) => d.view.habits.find((h) => h.name === 'Read')!.id

test('the first device sets the key; another key is refused', async () => {
  const sheet = fakeSheet()
  expect(JSON.parse(sheet.request(JSON.stringify({ key: KEY, after: 0, entries: [] })))).toMatchObject({ ok: true })
  expect(JSON.parse(sheet.request(JSON.stringify({ key: 'x'.repeat(32), after: 0, entries: [] })))).toEqual({ ok: false, error: 'wrong key' })
  expect(JSON.parse(sheet.request(JSON.stringify({ after: 0 })))).toEqual({ ok: false, error: 'missing key' })
})

test('a sync with the wrong key fails without changing anything here', async () => {
  const sheet = fakeSheet()
  const a = device('a', sheet)
  a.add(newHabit('Read', {}, a.ctx()))
  sheet.request(JSON.stringify({ key: 'someone-else-was-first', after: 0, entries: [] }))
  await expect(a.sync()).rejects.toThrow(new SyncError('wrong key'))
  expect(a.outbox).toHaveLength(2)
})

test('one device: its entries end up in the sheet, once, and the outbox empties', async () => {
  const sheet = fakeSheet()
  const a = device('a', sheet)
  a.add(newHabit('Read', {}, a.ctx()))
  expect(await a.sync()).toBe(0)
  expect(sheet.rows.map((r) => r[0])).toEqual(a.entries.map((e) => e.id))
  expect(a.outbox).toEqual([])
  await a.sync()
  expect(sheet.rows).toHaveLength(2) // nothing sent twice
})

test('another device picks everything up, and its own taps go back', async () => {
  const sheet = fakeSheet()
  const a = device('a', sheet)
  const b = device('b', sheet)
  a.add(newHabit('Read', {}, a.ctx()))
  a.add(mark(a.view.marks, readId(a), '2026-12-23', 'done', a.ctx()))
  await a.sync()
  expect(await b.sync()).toBe(3)
  expect(b.view).toEqual(a.view)
  expect(b.outbox).toEqual([]) // what came from the sheet isn't sent back
  b.tick(60_000)
  b.add(mark(b.view.marks, readId(b), '2026-12-23', 'missed', b.ctx()))
  await b.sync()
  await a.sync()
  expect(a.view.marks.get(markKey(readId(a), '2026-12-23'))).toBe('missed')
})

test('both devices offline for days, then syncing in any order: the same on both, nothing lost', async () => {
  for (const order of [['a', 'b', 'a'], ['b', 'a', 'b']]) {
    const sheet = fakeSheet()
    const d: Record<string, Device> = { a: device('a', sheet), b: device('b', sheet) }
    d.a!.add(newHabit('Read', {}, d.a!.ctx()))
    await d.a!.sync()
    await d.b!.sync()
    for (const x of [d.a!, d.b!]) x.setNetwork('down')
    for (let day = 1; day <= 5; day++) {
      d.a!.tick(86_400_000)
      d.a!.add(mark(d.a!.view.marks, readId(d.a!), `2026-12-2${day}`, 'done', d.a!.ctx()))
      d.b!.tick(86_400_000 + 7)
      d.b!.add(newHabit(`Habit ${day}`, {}, d.b!.ctx()))
    }
    await expect(d.a!.sync()).rejects.toThrow('Failed to fetch')
    for (const x of [d.a!, d.b!]) x.setNetwork('up')
    for (const name of order) await d[name]!.sync()
    expect(d.a!.view).toEqual(d.b!.view)
    expect(d.a!.entries.length).toBe(2 + 5 + 10)
    expect(new Set(sheet.rows.map((r) => r[0])).size).toBe(sheet.rows.length)
  }
})

test('a reply lost on the way back: the next sync sends again, and the sheet keeps one copy', async () => {
  const sheet = fakeSheet()
  const a = device('a', sheet)
  a.add(newHabit('Read', {}, a.ctx()))
  a.setNetwork('drops replies')
  await expect(a.sync()).rejects.toThrow()
  expect(sheet.rows).toHaveLength(2) // it arrived
  expect(a.outbox).toHaveLength(2) // but we don't know that yet
  a.setNetwork('up')
  await a.sync()
  expect(sheet.rows).toHaveLength(2)
  expect(a.outbox).toEqual([])
})

test('big histories go in batches and come back in pages', async () => {
  const sheet = fakeSheet()
  const a = device('a', sheet)
  a.add(newHabit('Read', {}, a.ctx()))
  const id = readId(a)
  let day = '2020-01-01'
  for (let i = 0; i < 2600; i++) {
    a.tick(86_400_000)
    a.add({ ...a.ctx().stamp(), habitId: id, kind: 'mark', day, status: 'done' })
    day = new Date(Date.parse(day) + 86_400_000).toISOString().slice(0, 10)
  }
  const requests: number[] = []
  const posts = sheet.request
  sheet.request = (body: string) => (requests.push(JSON.parse(body).entries.length), posts(body))
  await a.sync()
  expect(requests[0]).toBe(BATCH)
  expect(sheet.rows).toHaveLength(2602)
  const b = device('b', sheet)
  expect(await b.sync()).toBe(2602) // more than one page of 2000
  expect(b.view).toEqual(a.view)
})

test('a broken row in the sheet is skipped, and the rest still comes through', async () => {
  const sheet = fakeSheet()
  const a = device('a', sheet)
  a.add(newHabit('Read', {}, a.ctx()))
  await a.sync()
  sheet.rows.splice(1, 0, ['bad', 'x', 'mark', '{not json'], ['odd', 'x', 'mark', '{"v":1,"id":"odd"}'])
  const b = device('b', sheet)
  expect(await b.sync()).toBe(2)
  expect(b.view.habits.map((h) => h.name)).toEqual(['Read'])
})

test('entries from a newer version travel through the sheet untouched', async () => {
  const sheet = fakeSheet()
  const a = device('a', sheet)
  const future = { v: 1, id: 'f1', at: '2026-12-23T04:00:00.000Z', kind: 'note', habitId: 'x', text: 'hi', extra: { nested: [1, 2] } }
  a.add(future as unknown as Entry)
  await a.sync()
  const b = device('b', sheet)
  await b.sync()
  expect(b.entries).toEqual([future])
})

test('script addresses and join links', () => {
  expect(isScriptUrl(URL_)).toBe(true)
  expect(isScriptUrl('https://script.google.com/macros/s/abc/dev')).toBe(false)
  expect(isScriptUrl('https://evil.example/macros/s/abc/exec')).toBe(false)
  const link = joinLink('https://example.github.io/habit-tracker/', remote)
  expect(link).toMatch(/^https:\/\/example\.github\.io\/habit-tracker\/#sync=/)
  expect(readJoinLink(new URL(link).hash)).toEqual(remote)
  expect(readJoinLink('#sync=garbage')).toBeNull()
  expect(readJoinLink('')).toBeNull()
})
