import { expect, test } from '@playwright/test'
import { addDays, markKey, merge, parseBackup, project, stateOn, stats } from '../../src/model'
import type { Entry } from '../../src/model'
import { SAMPLE } from '../sample'

// Pure logic: no page needed.

const base = { v: 1 as const, habitId: 'read' }
const habit: Entry = { ...base, id: 'h', at: '2026-12-01T00:00:00.000Z', kind: 'habit', name: 'Read' }
const done: Entry = { ...base, id: 'm1', at: '2026-12-23T01:00:00.000Z', kind: 'mark', day: '2026-12-23', status: 'done' }

/** Entries a newer version of the app might write, which this version does not understand. */
const fromTheFuture = [
  { ...base, id: 'f1', at: '2026-12-23T02:00:00.000Z', kind: 'note', day: '2026-12-23', text: 'felt great' },
  { ...base, id: 'f2', at: '2026-12-23T03:00:00.000Z', kind: 'mark', day: '2026-12-24', status: 'skipped' },
] as unknown as Entry[]

test('entries from a newer version are ignored on screen', () => {
  const view = project(merge([], [habit, done, ...fromTheFuture]))
  expect(view.habits).toEqual([{ id: 'read', name: 'Read', state: 'tracking', schedule: 'daily', schedules: [], since: '2026-12-01', history: [{ day: '2026-12-01', state: 'tracking' }] }])
  expect(view.marks.get(markKey('read', '2026-12-23'))).toBe('done')
  expect(view.marks.has(markKey('read', '2026-12-24'))).toBe(false)
})

test('entries from a newer version are kept, so they still sync and back up', () => {
  const all = merge([habit, done], fromTheFuture)
  expect(all.map((e) => e.id)).toEqual(['h', 'm1', 'f1', 'f2'])
  expect(parseBackup(JSON.stringify(all))).toHaveLength(4)
})

test('a backup with broken entries is still refused', () => {
  expect(() => parseBackup('[{"v":99}]')).toThrow()
  expect(() => parseBackup(JSON.stringify([{ ...done, status: 7 }]))).toThrow()
  expect(() => parseBackup(JSON.stringify([{ ...habit, name: undefined }]))).toThrow()
})

test('the sample database reads as intended', () => {
  const view = project(merge([], SAMPLE))
  expect(view.habits.map((h) => `${h.name}: ${h.state}`)).toEqual([
    'Read: tracking', 'Run: tracking', 'No sugar: acquired', 'Meditate: dropped', 'Journal: tracking', 'Stretch: queue',
  ])
  expect(view.habits.find((h) => h.id === 'journal')?.success).toBe('Three lines')
  expect(view.habits.find((h) => h.id === 'run')?.partial).toBeUndefined()
  const on = (habitId: string, day: string) => view.marks.get(markKey(habitId, day))
  expect(on('read', '2026-10-26')).toBe('done')
  expect(on('read', '2026-12-23')).toBe('done') // today
  expect(on('run', '2026-12-23')).toBeUndefined()
  expect(on('sugar', '2026-11-16')).toBe('missed') // its first day
  expect(on('sugar', '2026-11-15')).toBeUndefined() // before it existed
  expect(on('journal', '2026-12-22')).toBe('done') // corrected from missed
  expect(on('journal', '2026-12-20')).toBeUndefined() // cleared
})

test('habit details: each field keeps its own latest value', () => {
  const set = (id: string, at: string, fields: object) => ({ ...base, id, at, kind: 'set', ...fields }) as Entry
  const view = project(merge([], [
    habit,
    set('s1', '2026-12-02T00:00:00.000Z', { state: 'tracking', success: '30 minutes' }),
    set('s2', '2026-12-03T00:00:00.000Z', { notes: 'before bed' }), // from another device
    set('s3', '2026-12-04T00:00:00.000Z', { success: '20 pages', name: 'Read a book' }),
  ]))
  expect(view.habits).toEqual([
    { id: 'read', name: 'Read a book', state: 'tracking', success: '20 pages', notes: 'before bed', schedule: 'daily', schedules: [], since: '2026-12-01',
      history: [{ day: '2026-12-01', state: 'tracking' }, { day: '2026-12-02', state: 'tracking' }] },
  ])
})

test('a habit from before states existed is tracked', () => {
  expect(project([habit]).habits[0]?.state).toBe('tracking')
})

test('a state from a newer version keeps the previous one', () => {
  const later = { ...base, id: 's', at: '2026-12-05T00:00:00.000Z', kind: 'set', state: 'paused' } as unknown as Entry
  expect(project(merge([], [habit, later])).habits[0]?.state).toBe('tracking')
})

test('a backup checks the fields of detail entries', () => {
  const ok = { ...base, id: 's', at: '2026-12-05T00:00:00.000Z', kind: 'set', state: 'queue', notes: '' }
  expect(parseBackup(JSON.stringify([ok]))).toHaveLength(1)
  expect(() => parseBackup(JSON.stringify([{ ...ok, notes: 7 }]))).toThrow()
})

test('days are counted as calendar text, across months and years', () => {
  expect(addDays('2026-12-30', 3)).toBe('2027-01-02')
  expect(addDays('2026-03-01', -1)).toBe('2026-02-28')
})

test('a habit remembers the day it was created, even after a rename', () => {
  const renamed = { ...habit, id: 'h2', at: '2026-12-09T00:00:00.000Z', name: 'Read more', day: '2026-12-09' }
  expect(project(merge([], [{ ...habit, day: '2026-11-30' }, renamed])).habits[0]?.since).toBe('2026-11-30')
})

test('recorded days are used as they are, not worked out from the time', () => {
  // Created at 23:30 UTC on the 1st, but it was already the 2nd where the user was.
  const late = { ...habit, at: '2026-12-01T23:30:00.000Z', day: '2026-12-02' }
  const set = { ...base, id: 's', at: '2026-12-05T23:30:00.000Z', kind: 'set', state: 'queue', day: '2026-12-06' } as Entry
  const h = project(merge([], [late, set])).habits[0]!
  expect(h.since).toBe('2026-12-02')
  expect(h.history).toEqual([{ day: '2026-12-02', state: 'tracking' }, { day: '2026-12-06', state: 'queue' }])
})

test('stats count every day from the first to today, unmarked included', () => {
  const { marks, habits } = project(merge([], SAMPLE))
  const h = (id: string) => habits.find((x) => x.id === id)!
  // Read, from its first day (Monday 26 October) to today (Wednesday 23 December): 59 days.
  expect(stats(marks, h('read'), '2026-10-26', '2026-12-23')).toEqual({ days: 59, done: 47, partial: 5, missed: 4, unmarked: 3 })
})

test('stats only count days the habit was tracked, or marked', () => {
  const { marks, habits } = project(merge([], SAMPLE))
  const h = (id: string) => habits.find((x) => x.id === id)!
  // Still in the Queue: nothing to count.
  expect(stats(marks, h('stretch'), '2026-12-22', '2026-12-23').days).toBe(0)
  // No sugar: tracked 16 November to 20 December (35 days), then Acquired, but marked on the 21st and 22nd.
  expect(stats(marks, h('sugar'), '2026-11-16', '2026-12-23')).toMatchObject({ days: 37, unmarked: 0 })
})

test('a habit remembers its status on each day', () => {
  const { habits } = project(merge([], SAMPLE))
  const sugar = habits.find((x) => x.id === 'sugar')!
  expect(stateOn(sugar, '2026-12-20')).toBe('tracking')
  expect(stateOn(sugar, '2026-12-21')).toBe('acquired') // changed that day
  expect(stateOn(sugar, '2026-12-23')).toBe('acquired')
})

test('statuses added in Settings come after the built-in ones and can be used', () => {
  const cat = { v: 1, id: 'c1', at: '2026-12-02T00:00:00.000Z', kind: 'category', categoryId: 'someday', name: 'Someday' } as Entry
  const use = { ...base, id: 's', at: '2026-12-03T00:00:00.000Z', kind: 'set', state: 'someday' } as Entry
  const view = project(merge([], [habit, cat, use]))
  expect(view.categories.map((c) => c.name)).toEqual(['Tracking', 'Queue', 'Acquired', 'Dropped', 'Someday'])
  expect(view.habits[0]?.state).toBe('someday')
  expect(parseBackup(JSON.stringify([cat]))).toHaveLength(1) // needs no habitId
  expect(() => parseBackup(JSON.stringify([{ ...cat, name: 3 }]))).toThrow()
})

test('merge gives the same result whether the list it starts from is sorted or not', () => {
  const shuffled = [...SAMPLE].reverse()
  const fromScratch = merge(shuffled, [])
  expect(fromScratch).toEqual(merge([], SAMPLE))
  const late = { ...SAMPLE[0]!, id: 'zz-late', at: '2020-01-01T00:00:00.000Z' } // older than everything
  expect(merge(merge([], SAMPLE), [late])[0]).toBe(late)
  expect(merge(shuffled, [late, late]).filter((e) => e.id === 'zz-late')).toHaveLength(1)
})
