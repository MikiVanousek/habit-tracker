import { expect, test } from '@playwright/test'
import { editHabit, mark, newHabit, newStatus, stamper } from '../../src/actions'
import type { Context } from '../../src/actions'
import { BUILT_IN, markKey, merge, parseBackup, project } from '../../src/model'
import type { Details, Entry, Status, View } from '../../src/model'

// Several devices sharing one history, before sync exists: each device is an in-memory entry list
// with its own clock and stamper, and "sync" is handing entries over through merge(), in any order.

/** A tiny seeded PRNG (mulberry32), so every random run can be repeated from its seed. */
function rng(seed: number) {
  let a = seed >>> 0
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  const int = (n: number) => Math.floor(next() * n)
  const pick = <T>(xs: readonly T[]): T => xs[int(xs.length)]!
  const shuffle = <T>(xs: readonly T[]): T[] => {
    const out = [...xs]
    for (let i = out.length - 1; i > 0; i--) {
      const j = int(i + 1)
      ;[out[i], out[j]] = [out[j]!, out[i]!]
    }
    return out
  }
  const uuid = () =>
    'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => (c === 'x' ? int(16) : (int(4) + 8)).toString(16))
  return { next, int, pick, shuffle, uuid, chance: (p: number) => next() < p }
}
type Rng = ReturnType<typeof rng>

const T0 = Date.parse('2026-12-23T03:00:00.000Z')
const HOUR = 3_600_000
const DAY = '2026-12-23'

/** A device: its own clock, ids, stamper and copy of the history. */
function device(name: string, ids: () => string, now: () => number, day = DAY) {
  const stamp = stamper({ now, uuid: ids })
  let entries: Entry[] = []
  let view: View | null = null
  const d = {
    name,
    day,
    get entries() { return entries },
    get view() { return (view ??= project(entries)) },
    get ctx(): Context { return { stamp: () => stamp(entries), newId: ids, day: d.day } },
    add(e: Entry | Entry[] | null) {
      if (!e) return
      entries = merge(entries, ([] as Entry[]).concat(e))
      view = null
    },
    /** Pulls entries from another device (all of them, or the ones chosen). */
    pull(from: { entries: Entry[] }, choose: (es: Entry[]) => Entry[] = (es) => es) {
      d.add(choose(from.entries))
    },
  }
  return d
}
type Device = ReturnType<typeof device>

let counter = 0
const seqIds = (prefix: string) => () => `${prefix}-${String(++counter).padStart(6, '0')}`
/** A device whose clock reads `at` (changeable) and whose ids are predictable. */
function fixed(name: string, at = T0) {
  const clock = { t: at }
  return Object.assign(device(name, seqIds(name), () => clock.t), { clock })
}

/** Everything on screen, in a form that can be compared. */
const shown = (v: View) => ({ ...v, marks: [...v.marks].sort(([a], [b]) => (a < b ? -1 : 1)) })
const syncAll = (devices: Device[]) => {
  for (const a of devices) for (const b of devices) a.pull(b)
}

// ---------------------------------------------------------------------------------------------
// Merge itself
// ---------------------------------------------------------------------------------------------

/** Random entries from a few habits, with clashing days and times, as several devices would write. */
function randomEntries(r: Rng, n: number): Entry[] {
  const habits = ['a', 'b', 'c']
  const out: Entry[] = []
  for (let i = 0; i < n; i++) {
    const at = new Date(T0 + r.int(20) * 1000).toISOString() // few distinct times: plenty of ties
    const habitId = r.pick(habits)
    const k = r.int(4)
    if (k === 0) out.push({ v: 1, id: r.uuid(), at, kind: 'habit', habitId, name: r.pick(['A', 'B', 'C']), day: DAY })
    else if (k === 1) out.push({ v: 1, id: r.uuid(), at, kind: 'set', habitId, notes: r.pick(['x', 'y', '']) })
    else if (k === 2) out.push({ v: 1, id: r.uuid(), at, kind: 'category', categoryId: r.pick(['s1', 's2']), name: r.pick(['P', 'Q']), color: r.int(32) })
    else out.push({ v: 1, id: r.uuid(), at, kind: 'mark', habitId, day: r.pick([DAY, '2026-12-22']), status: r.pick(['done', 'partial', 'missed', null] as const) })
  }
  return out
}

test('merge is idempotent, commutative and associative, and duplicates change nothing', () => {
  for (let seed = 1; seed <= 200; seed++) {
    const r = rng(seed)
    const [a, b, c] = [randomEntries(r, r.int(30)), randomEntries(r, r.int(30)), randomEntries(r, r.int(30))]
    const ab = merge(a, b)
    expect(merge(ab, b), `seed ${seed}`).toEqual(ab) // idempotent
    expect(merge(ab, ab), `seed ${seed}`).toEqual(ab)
    expect(merge(b, a), `seed ${seed}`).toEqual(ab) // commutative
    expect(merge(merge(a, b), c), `seed ${seed}`).toEqual(merge(a, merge(b, c))) // associative
    expect(merge(a, [...b, ...b, ...r.shuffle(a)]), `seed ${seed}`).toEqual(ab) // duplicates and re-imports
    expect(merge([], r.shuffle([...a, ...b])), `seed ${seed}`).toEqual(ab) // arrival order doesn't matter
  }
})

test('merge never drops an entry it was given', () => {
  const r = rng(7)
  const all = randomEntries(r, 500)
  let db: Entry[] = []
  for (const e of r.shuffle(all)) db = merge(db, [e])
  expect(new Set(db.map((e) => e.id))).toEqual(new Set(all.map((e) => e.id)))
})

test('two copies of one id: merge keeps the copy it had first (ids are never reused, so this only comes from a tampered file)', () => {
  const one: Entry = { v: 1, id: 'same', at: '2026-12-23T00:00:00.000Z', kind: 'habit', habitId: 'h', name: 'Mine' }
  const other: Entry = { ...one, name: 'Theirs' }
  expect(merge([one], [other])).toEqual([one])
  expect(merge([other], [one])).toEqual([other])
})

// ---------------------------------------------------------------------------------------------
// Random devices, random syncs: everyone ends up seeing the same thing, and nothing is lost
// ---------------------------------------------------------------------------------------------

const NAMES = ['Read', 'Run', 'Floss', 'Swim', 'Write']
const STATUS_NAMES = ['Someday', 'Paused', 'Later', 'Winter']
const DAYS = ['2026-12-20', '2026-12-21', '2026-12-22', '2026-12-23']
const FIELDS = ['name', 'notes', 'success', 'partial'] as const

/** Runs one random scenario; returns the devices and every entry any of them wrote. */
function simulate(seed: number, steps = 250) {
  const r = rng(seed)
  let real = T0
  // Each device's clock: true time plus a skew; some stand still, some jump back now and then.
  const clocks = Array.from({ length: 2 + r.int(4) }, () => ({
    skew: r.pick([0, 0, -365 * 24 * HOUR, -2 * HOUR, 5 * 60_000, 3 * 24 * HOUR]),
    frozen: r.chance(0.2) ? T0 + r.int(10) * HOUR : null,
    back: 0,
  }))
  const devices = clocks.map((c, i) => device(`d${i}`, r.uuid, () => c.frozen ?? real + c.skew - c.back))
  const written = new Set<string>()
  const write = (d: Device, e: Entry | Entry[] | null) => {
    for (const x of ([] as Entry[]).concat(e ?? [])) written.add(x.id)
    d.add(e)
  }

  for (let step = 0; step < steps; step++) {
    real += r.int(3) * r.int(60_000) // often several taps in the same millisecond
    const i = r.int(devices.length)
    const d = devices[i]!
    d.day = r.pick(DAYS)
    const { habits, categories, marks } = d.view
    const custom = categories.filter((c) => !BUILT_IN.some((b) => b.id === c.id))
    const x = r.next()
    if (x < 0.12) {
      write(d, newHabit(r.pick(NAMES), { state: r.pick(categories).id, notes: r.pick(['', 'n']) }, d.ctx))
    } else if (x < 0.4 && habits.length) {
      write(d, mark(marks, r.pick(habits).id, r.pick(DAYS), r.pick(['done', 'partial', 'missed'] as Status[]), d.ctx))
    } else if (x < 0.52 && habits.length) {
      const fields: Details = r.chance(0.4) ? { state: r.pick(categories).id } : { [r.pick(FIELDS)]: r.pick(['a', 'b', 'c', '']) }
      write(d, editHabit(r.pick(habits).id, fields, d.ctx))
    } else if (x < 0.56) {
      write(d, newStatus(r.pick(STATUS_NAMES), categories, d.ctx))
    } else if (x < 0.59 && custom.length) {
      const { v, id, at } = d.ctx.stamp()
      write(d, { v, id, at, kind: 'category', categoryId: r.pick(custom).id, name: `${r.pick(STATUS_NAMES)} ${step}` })
    } else if (x < 0.61 && habits.length) {
      // Written by a newer version of the app.
      write(d, { ...d.ctx.stamp(), kind: 'note', habitId: r.pick(habits).id, text: 'hi' } as unknown as Entry)
    } else if (x < 0.63) {
      clocks[i]!.back += r.int(48) * HOUR // the clock is set back
    } else {
      // Sync with another device: all, or a random part of its history, in a random order.
      const other = r.pick(devices)
      const choose = (es: Entry[]) => (r.chance(0.5) ? r.shuffle(es) : es.filter(() => r.chance(0.5)))
      d.pull(other, choose)
      if (r.chance(0.5)) other.pull(d, choose)
    }
  }
  return { r, devices, written }
}

test('any order of syncs ends with every device showing exactly the same, and nothing lost', () => {
  let habits = 0
  let marks = 0
  for (let seed = 1; seed <= 60; seed++) {
    const { r, devices, written } = simulate(seed)
    // Finish with a few random full syncs until everyone has everything (gossip), not a fixed order.
    for (let round = 0; round < 50; round++) r.pick(devices).pull(r.pick(devices))
    syncAll(r.shuffle(devices))

    const first = devices[0]!
    expect(new Set(first.entries.map((e) => e.id)), `seed ${seed}: nothing lost`).toEqual(written)
    for (const d of devices) {
      expect(d.entries, `seed ${seed}: ${d.name} has the same history`).toEqual(first.entries)
      expect(shown(d.view), `seed ${seed}: ${d.name} shows the same`).toEqual(shown(first.view))
    }
    // Merging every device's copy in any order and chunks gives the same history.
    let pieced: Entry[] = []
    const pool = r.shuffle(devices.flatMap((d) => d.entries))
    while (pool.length) pieced = merge(pieced, pool.splice(0, 1 + r.int(40)))
    expect(pieced, `seed ${seed}`).toEqual(first.entries)
    habits += first.view.habits.length
    marks += first.view.marks.size
  }
  expect(habits).toBeGreaterThan(100) // the runs did build real histories
  expect(marks).toBeGreaterThan(300)
})

test('after syncing, each mark and each field is the one with the latest stamp', () => {
  const later = (a: Entry, b: Entry) => (a.at > b.at || (a.at === b.at && a.id > b.id) ? a : b)
  for (let seed = 100; seed <= 140; seed++) {
    const { devices } = simulate(seed)
    syncAll(devices)
    syncAll(devices)
    const { entries, view } = devices[0]!
    // Marks, worked out independently: the latest mark entry for each habit and day.
    const latest = new Map<string, Entry & { kind: 'mark' }>()
    for (const e of entries) {
      if (e.kind !== 'mark') continue
      const k = markKey(e.habitId, e.day)
      const known = latest.get(k)
      latest.set(k, known ? (later(known, e) as typeof e) : e)
    }
    const expected = [...latest].filter(([, e]) => e.status !== null).map(([k, e]) => [k, e.status])
    expect(shown(view).marks, `seed ${seed}`).toEqual(expected.sort(([a], [b]) => (a! < b! ? -1 : 1)))
    // Notes, worked out independently: the latest set entry that has notes.
    for (const h of view.habits) {
      const sets = entries.filter((e) => e.kind === 'set' && e.habitId === h.id && typeof e.notes === 'string')
      const last = sets.reduce<Entry | undefined>((a, b) => (a ? later(a, b) : b), undefined) as { notes?: string } | undefined
      expect(h.notes, `seed ${seed}, ${h.id}`).toBe(last?.notes)
    }
  }
})

// ---------------------------------------------------------------------------------------------
// Conflicts made offline on two devices
// ---------------------------------------------------------------------------------------------

/** Two devices that share a habit, then go offline. */
function pair() {
  const a = fixed('a')
  const b = fixed('b')
  a.add(newHabit('Read', { state: 'tracking', partial: 'some' }, a.ctx))
  b.pull(a)
  return { a, b, id: a.view.habits[0]!.id }
}
/** Syncs in both orders and checks both devices agree; returns what they show. */
function settle(a: Device, b: Device) {
  const ab = merge(a.entries, b.entries)
  const ba = merge(b.entries, a.entries)
  expect(ba).toEqual(ab)
  a.pull(b)
  b.pull(a)
  expect(shown(a.view)).toEqual(shown(b.view))
  return a.view
}

test('the same field edited offline on two devices: the later edit wins on both', () => {
  const { a, b, id } = pair()
  a.add(editHabit(id, { notes: 'from a' }, a.ctx))
  b.clock.t += 60_000
  b.add(editHabit(id, { notes: 'from b', success: 'all of it' }, b.ctx))
  a.clock.t += 120_000
  a.add(editHabit(id, { name: 'Read books' }, a.ctx)) // another field: kept alongside
  const v = settle(a, b)
  expect(v.habits[0]).toMatchObject({ name: 'Read books', notes: 'from b', success: 'all of it' })
})

test('the same day marked offline on two devices: the later tap wins on both', () => {
  const { a, b, id } = pair()
  a.add(mark(a.view.marks, id, DAY, 'done', a.ctx))
  b.clock.t += 1000
  b.add(mark(b.view.marks, id, DAY, 'missed', b.ctx))
  expect(settle(a, b).marks.get(markKey(id, DAY))).toBe('missed')
})

test('a mark cleared on one device and changed on another: the later one wins, and cleared stays unmarked', () => {
  const { a, b, id } = pair()
  a.add(mark(a.view.marks, id, DAY, 'done', a.ctx))
  b.pull(a)
  a.clock.t += 1000
  a.add(mark(a.view.marks, id, DAY, 'partial', a.ctx)) // a changes it
  b.clock.t += 2000
  b.add(mark(b.view.marks, id, DAY, 'done', b.ctx)) // b taps done again: clears it
  expect(settle(a, b).marks.has(markKey(id, DAY))).toBe(false)
})

test('the same status renamed offline on two devices: the later name wins on both, colour unchanged', () => {
  const { a, b } = pair()
  a.add(newStatus('Someday', a.view.categories, a.ctx))
  b.pull(a)
  const s = a.view.categories.at(-1)!
  const rename = (d: Device, name: string) => {
    const { v, id, at } = d.ctx.stamp()
    d.add({ v, id, at, kind: 'category', categoryId: s.id, name, color: 9 })
  }
  b.clock.t += 5000
  rename(b, 'One day')
  rename(a, 'Maybe') // earlier: a's clock hasn't moved
  const v = settle(a, b)
  expect(v.categories.at(-1)).toEqual({ id: s.id, name: 'One day', color: s.color })
})

test('two edits stamped in the same millisecond: the higher id wins, the same way everywhere', () => {
  const { a, b, id } = pair() // both clocks frozen at the same time, both seen the same history
  const ea = editHabit(id, { notes: 'from a' }, a.ctx)
  const eb = editHabit(id, { notes: 'from b' }, b.ctx)
  expect(ea.at).toBe(eb.at)
  const winner = ea.id > eb.id ? 'from a' : 'from b'
  for (const order of [[ea, eb], [eb, ea]]) {
    const d = fixed('c')
    d.pull(a)
    for (const e of order) d.add(e)
    expect(d.view.habits[0]?.notes).toBe(winner)
  }
  a.add(ea)
  b.add(eb)
  expect(settle(a, b).habits[0]?.notes).toBe(winner)
})

// ---------------------------------------------------------------------------------------------
// Clocks that are wrong
// ---------------------------------------------------------------------------------------------

test('a device a year behind still wins with a later tap, once it has seen the newer entries', () => {
  const { a, b, id } = pair()
  b.clock.t -= 365 * 24 * HOUR
  a.add(mark(a.view.marks, id, DAY, 'done', a.ctx))
  b.pull(a) // b sees a's tap
  b.add(mark(b.view.marks, id, DAY, 'missed', b.ctx))
  expect(b.entries.at(-1)!.at > a.entries.at(-1)!.at).toBe(true) // stamped past it, not by its own clock
  expect(settle(a, b).marks.get(markKey(id, DAY))).toBe('missed')
})

test('a device a year behind loses a conflict it had not seen yet, even when its tap came later in real time', () => {
  const { a, b, id } = pair()
  b.clock.t -= 365 * 24 * HOUR
  a.clock.t += HOUR
  a.add(mark(a.view.marks, id, DAY, 'done', a.ctx)) // first in real time
  b.add(mark(b.view.marks, id, DAY, 'missed', b.ctx)) // later in real time, offline, stamped by its slow clock
  // Last writer wins by stamp, not by real time: the earlier tap from the correct clock is kept.
  expect(settle(a, b).marks.get(markKey(id, DAY))).toBe('done')
})

test('a device with a clock far ahead wins until others have seen its entries, then they move past it', () => {
  const { a, b, id } = pair()
  b.clock.t += 50 * 365 * 24 * HOUR // 2076
  b.add(mark(b.view.marks, id, DAY, 'missed', b.ctx))
  a.clock.t += HOUR
  a.add(mark(a.view.marks, id, DAY, 'done', a.ctx)) // offline: stamped 2026, loses
  expect(settle(a, b).marks.get(markKey(id, DAY))).toBe('missed')
  a.add(mark(a.view.marks, id, DAY, 'partial', a.ctx)) // now a has seen 2076: its next tap goes past it
  expect(a.entries.at(-1)!.at > '2076').toBe(true)
  expect(settle(a, b).marks.get(markKey(id, DAY))).toBe('partial')
})

test('a clock that stands still or jumps back still orders a device’s own taps', () => {
  const { a, id } = pair()
  for (const s of ['done', 'missed', 'partial'] as const) {
    a.add(mark(a.view.marks, id, DAY, s, a.ctx))
    a.clock.t -= 24 * HOUR
  }
  expect(a.view.marks.get(markKey(id, DAY))).toBe('partial')
})

test('a stamp after a synced entry whose time is unreadable', () => {
  const d = fixed('d')
  d.add({ v: 1, id: 'bad', at: 'yesterday', kind: 'habit', habitId: 'h', name: 'Read' })
  expect(() => d.ctx.stamp()).not.toThrow()
})

// ---------------------------------------------------------------------------------------------
// Statuses created offline
// ---------------------------------------------------------------------------------------------

test('two statuses created at once on two devices take the same colour, and keep it after syncing', () => {
  const { a, b } = pair()
  a.add(newStatus('Someday', a.view.categories, a.ctx))
  b.add(newStatus('Paused', b.view.categories, b.ctx))
  const before = [a.view.categories.at(-1)!, b.view.categories.at(-1)!]
  expect(before.map((c) => c.color)).toEqual([4, 4]) // each took "the next colour" it knew of
  const v = settle(a, b)
  for (const c of before) expect(v.categories.find((x) => x.id === c.id)).toEqual(c) // nothing moves
  a.add(newStatus('Winter', a.view.categories, a.ctx))
  expect(a.view.categories.at(-1)!.color).toBe(6) // the next one counts both; colour 5 is skipped
})

test('a status saved before colours were recorded can change colour when an earlier status arrives', () => {
  // Old entries have no colour and take their position; a status synced in before it moves it along.
  const old: Entry = { v: 1, id: 'old', at: '2026-12-10T00:00:00.000Z', kind: 'category', categoryId: 'mine', name: 'Mine' }
  const theirs: Entry = { v: 1, id: 'theirs', at: '2026-12-09T00:00:00.000Z', kind: 'category', categoryId: 'theirs', name: 'Theirs', color: 4 }
  const colour = (es: Entry[]) => project(merge([], es)).categories.find((c) => c.id === 'mine')!.color
  expect(colour([old])).toBe(4)
  expect(colour([old, theirs])).toBe(5) // the same on every device, but not the colour it had
})

test('two devices adding a status with the same name offline end up with one status of that name', () => {
  const { a, b, id } = pair()
  a.add(newStatus('Someday', a.view.categories, a.ctx))
  b.add(newStatus('someday', b.view.categories, b.ctx))
  b.add(editHabit(id, { state: b.view.categories.at(-1)!.id }, b.ctx))
  const v = settle(a, b)
  expect(v.categories.filter((c) => c.name.toLowerCase() === 'someday')).toHaveLength(1)
})

test('two statuses with the same name become the earlier one, and habits set to either follow it', () => {
  const { a, b, id } = pair()
  a.add(newStatus('Someday', a.view.categories, a.ctx))
  b.add(newStatus('Someday', b.view.categories, b.ctx))
  b.add(editHabit(id, { state: b.view.categories.at(-1)!.id }, b.ctx))
  const v = settle(a, b)
  const kept = v.categories.filter((c) => c.name === 'Someday')
  expect(kept).toHaveLength(1)
  expect(v.habits.find((h) => h.id === id)!.state).toBe(kept[0]!.id)
  expect(b.entries.length).toBe(a.entries.length) // both entries are kept in the history
})

// ---------------------------------------------------------------------------------------------
// Entries arriving out of order, and entries from newer versions
// ---------------------------------------------------------------------------------------------

test('a habit marked and edited on one device before its creation reaches a third: shown once it arrives', () => {
  const { a, b, id } = pair()
  b.clock.t += 1000
  b.add(mark(b.view.marks, id, DAY, 'done', b.ctx))
  b.add(editHabit(id, { notes: 'from b', state: 'queue' }, b.ctx))
  const c = fixed('c')
  c.pull(b, (es) => es.filter((e) => e.kind !== 'habit')) // everything but the creation
  expect(c.view.habits).toEqual([]) // not shown yet, and no crash
  c.pull(a) // the creation arrives last
  expect(shown(c.view)).toEqual(shown(settle(a, b)))
  expect(c.view.habits[0]).toMatchObject({ notes: 'from b', state: 'queue' })
  expect(c.view.marks.get(markKey(id, DAY))).toBe('done')
})

test('a status used on one device before the status itself reaches a third: applied once it arrives', () => {
  const { a, b, id } = pair()
  a.add(newStatus('Someday', a.view.categories, a.ctx))
  b.pull(a)
  const s = b.view.categories.at(-1)!.id
  b.add(editHabit(id, { state: s }, b.ctx))
  const c = fixed('c')
  c.pull(b, (es) => es.filter((e) => e.kind !== 'category'))
  expect(c.view.habits[0]?.state).toBe('tracking') // unknown status: keeps the previous one
  c.pull(a)
  expect(c.view.habits[0]?.state).toBe(s)
})

test('entries from a newer version survive merges between devices and a backup round trip, and change nothing on screen', () => {
  const { a, b, id } = pair()
  const future = [
    { ...a.ctx.stamp(), kind: 'note', habitId: id, text: 'felt great' },
    { ...a.ctx.stamp(), kind: 'tag', label: 'health' }, // no habitId at all
    { ...a.ctx.stamp(), kind: 'mark', habitId: id, day: DAY, status: 'skipped' },
    { ...a.ctx.stamp(), kind: 'set', habitId: id, state: 'paused', reminder: '08:00' },
    { ...a.ctx.stamp(), kind: 'category', categoryId: 'x', name: 'X', color: 5, icon: 'star' },
  ] as unknown as Entry[]
  const before = shown(b.view)
  b.add(future.slice(0, 4))
  expect(shown(b.view)).toEqual(before)
  const c = fixed('c')
  c.pull(b)
  const restored = fixed('restored')
  restored.add(parseBackup(JSON.stringify(c.entries)))
  restored.add(parseBackup(JSON.stringify([future[4]])))
  a.pull(restored)
  for (const e of future) expect(a.entries).toContainEqual(e) // kept exactly, unknown fields included
  expect(restored.entries).toEqual(a.entries)
})

// ---------------------------------------------------------------------------------------------
// Size
// ---------------------------------------------------------------------------------------------

test('large histories: 50 000 entries merge and show quickly, and one more tap stays cheap', () => {
  const r = rng(42)
  const big = randomEntries(r, 50_000)
  const half = big.filter(() => r.chance(0.5))
  const other = big.filter(() => r.chance(0.5))
  let t = performance.now()
  const all = merge(half, other)
  const mergeMs = performance.now() - t
  t = performance.now()
  project(all)
  const projectMs = performance.now() - t
  t = performance.now()
  merge(all, randomEntries(r, 1))
  const tapMs = performance.now() - t
  expect(all.length).toBe(new Set([...half, ...other].map((e) => e.id)).size)
  expect(mergeMs).toBeLessThan(2000)
  expect(projectMs).toBeLessThan(2000)
  expect(tapMs).toBeLessThan(500)
})
