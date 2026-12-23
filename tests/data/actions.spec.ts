import { expect, test } from '@playwright/test'
import { deleteHabit, editHabit, mark, newHabit, newStatus, stamper } from '../../src/actions'
import type { Context } from '../../src/actions'
import { checkin, merge, parseBackup, project, markKey, BUILT_IN } from '../../src/model'
import type { Entry } from '../../src/model'

/** A fake device: a controllable clock, predictable ids, and a day. */
function device(now = Date.parse('2026-12-23T03:00:00.000Z'), day = '2026-12-23') {
  let n = 0
  const clock = { now: () => now, uuid: () => `id-${++n}` }
  const stamp = stamper(clock)
  let entries: Entry[] = []
  const ctx: Context = { stamp: () => stamp(entries), newId: () => `new-${++n}`, day }
  return {
    ctx,
    setNow: (t: number) => (now = t),
    add: (e: Entry | Entry[] | null) => (entries = merge(entries, e ? ([] as Entry[]).concat(e) : [])),
    get entries() { return entries },
    get view() { return project(entries) },
  }
}

test('stamps always move forward, even when the clock stands still or goes back', () => {
  const d = device()
  const times: string[] = []
  for (let i = 0; i < 3; i++) {
    const e = newStatus(`S${i}`, d.view.categories, d.ctx)!
    times.push(e.at)
    d.add(e)
  }
  d.setNow(Date.parse('2020-01-01T00:00:00.000Z')) // clock jumps back years
  const later = newStatus('Later', d.view.categories, d.ctx)!
  times.push(later.at)
  expect([...times].sort()).toEqual(times)
  expect(new Set(times).size).toBe(4)
})

test('stamps move past entries that came from a device with a faster clock', () => {
  const d = device()
  d.add({ v: 1, id: 'far', at: '2027-06-01T00:00:00.000Z', kind: 'category', categoryId: 'x', name: 'From the future' })
  const e = newStatus('Mine', d.view.categories, d.ctx)!
  expect(e.at > '2027-06-01T00:00:00.000Z').toBe(true)
})

test('mark: tapping sets, tapping the same again clears, another status replaces', () => {
  const d = device()
  d.add(newHabit('Read', { state: 'tracking' }, d.ctx))
  const id = d.view.habits[0]!.id
  const status = () => d.view.marks.get(markKey(id, '2026-12-23'))
  d.add(mark(d.view.marks, id, '2026-12-23', 'done', d.ctx))
  expect(status()).toBe('done')
  d.add(mark(d.view.marks, id, '2026-12-23', 'missed', d.ctx))
  expect(status()).toBe('missed')
  d.add(mark(d.view.marks, id, '2026-12-23', 'missed', d.ctx))
  expect(status()).toBeUndefined() // cleared: unmarked, not missed
  expect(d.entries.filter((e) => e.kind === 'mark')).toHaveLength(3) // nothing was edited or deleted
})

test('newHabit trims, drops empty fields, records the day, and refuses no name', () => {
  const d = device()
  expect(newHabit('   ', {}, d.ctx)).toBeNull()
  const entries = newHabit('  Floss ', { state: 'queue', success: ' all ', partial: '  ', notes: '' }, d.ctx)!
  expect(entries).toHaveLength(2)
  expect(entries[0]).toMatchObject({ kind: 'habit', name: 'Floss', day: '2026-12-23' })
  expect(entries[1]).toMatchObject({ kind: 'set', state: 'queue', success: 'all', day: '2026-12-23' })
  expect(entries[1]).not.toHaveProperty('partial')
  expect(entries[1]).not.toHaveProperty('notes')
  d.add(entries)
  expect(d.view.habits[0]).toMatchObject({ name: 'Floss', state: 'queue', since: '2026-12-23', success: 'all' })
})

test('editHabit records the day only when the status changes', () => {
  const d = device()
  expect(editHabit('h', { notes: 'x' }, d.ctx)).not.toHaveProperty('day')
  expect(editHabit('h', { state: 'acquired' }, d.ctx)).toMatchObject({ day: '2026-12-23' })
})

test('newStatus refuses empty and taken names, ignoring case', () => {
  const d = device()
  expect(newStatus('', d.view.categories, d.ctx)).toBeNull()
  expect(newStatus(' queue ', d.view.categories, d.ctx)).toBeNull()
  expect(newStatus('Someday', d.view.categories, d.ctx)).toMatchObject({ name: 'Someday', color: BUILT_IN.length })
})

test('status colours are kept for good, and wrap after 32', () => {
  const d = device()
  for (let i = 0; i < 30; i++) d.add(newStatus(`S${i}`, d.view.categories, d.ctx))
  const colors = d.view.categories.map((c) => c.color)
  expect(colors.slice(0, 32)).toEqual([...Array(32).keys()])
  expect(colors.slice(32)).toEqual([0, 1])
  // Renaming keeps the colour.
  const s5 = d.view.categories.find((c) => c.name === 'S5')!
  d.add({ v: 1, id: 'rename', at: '2030-01-01T00:00:00.000Z', kind: 'category', categoryId: s5.id, name: 'Five', color: 31 })
  expect(d.view.categories.find((c) => c.id === s5.id)).toMatchObject({ name: 'Five', color: s5.color })
})

test('deleting a habit hides it everywhere, but nothing is removed from the history', () => {
  const d = device()
  d.add(newHabit('Test habit', { state: 'tracking' }, d.ctx))
  d.add(newHabit('Read', { state: 'tracking' }, d.ctx))
  const id = d.view.habits[0]!.id
  d.add(mark(d.view.marks, id, '2026-12-23', 'done', d.ctx))
  const before = d.entries.length
  d.add(deleteHabit(id, d.ctx))
  expect(d.entries).toHaveLength(before + 1)
  expect(d.view.habits.map((h) => h.name)).toEqual(['Read'])
  expect(checkin(d.view, '2026-12-23').tracked.map((h) => h.name)).toEqual(['Read'])
})

test('a deleted habit stays deleted when another device edits or marks it later', () => {
  const d = device()
  d.add(newHabit('Test habit', { state: 'tracking' }, d.ctx))
  const id = d.view.habits[0]!.id
  d.add(deleteHabit(id, d.ctx))
  // Arriving later from a device that hadn't heard of the deletion yet.
  d.add([
    { v: 1, id: 'late-1', at: '2030-01-01T00:00:00.000Z', kind: 'set', habitId: id, name: 'Renamed' },
    { v: 1, id: 'late-2', at: '2030-01-01T00:00:01.000Z', kind: 'mark', habitId: id, day: '2029-12-31', status: 'done' },
  ])
  expect(d.view.habits).toEqual([])
})

test('a version that knows nothing of deleting keeps the entry and still imports the backup', () => {
  const d = device()
  d.add(newHabit('Test habit', {}, d.ctx))
  d.add(deleteHabit(d.view.habits[0]!.id, d.ctx))
  const entry = d.entries.at(-1)!
  expect(entry.kind).not.toBe('set') // its own kind, so older versions skip it rather than misread it
  expect(parseBackup(JSON.stringify(d.entries))).toHaveLength(d.entries.length)
})
