import { expect, test } from '@playwright/test'
import { addDays, markKey, merge, parseBackup, project, stats } from '../src/model'
import type { Entry } from '../src/model'
import { SAMPLE } from './sample'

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
  expect(view.habits).toEqual([{ id: 'read', name: 'Read', state: 'tracking', created: habit.at }])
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
    { id: 'read', name: 'Read a book', state: 'tracking', success: '20 pages', notes: 'before bed', created: habit.at },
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

test('a habit remembers when it was created', () => {
  const renamed = { ...habit, id: 'h2', at: '2026-12-09T00:00:00.000Z', name: 'Read more' }
  expect(project(merge([], [habit, renamed])).habits[0]?.created).toBe('2026-12-01T00:00:00.000Z')
})

test('stats count every day from the first to today, unmarked included', () => {
  const { marks } = project(merge([], SAMPLE))
  // Read, from its first day (Monday 26 October) to today (Wednesday 23 December): 59 days.
  expect(stats(marks, 'read', '2026-10-26', '2026-12-23')).toEqual({ days: 59, done: 47, partial: 5, missed: 4, unmarked: 3 })
  expect(stats(marks, 'stretch', '2026-12-22', '2026-12-23')).toEqual({ days: 2, done: 0, partial: 0, missed: 0, unmarked: 2 })
})
