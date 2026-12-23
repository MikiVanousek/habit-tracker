import { expect, test } from '@playwright/test'
import { calendarMonth, checkin, cleanEdit, dayResult, filterHabits, merge, project, shiftMonth } from '../../src/model'
import type { Entry } from '../../src/model'
import { SAMPLE } from '../sample'

// What each screen shows, worked out without the screen. Sample "today": Wednesday 23 December 2026.
const view = project(merge([], SAMPLE))
const habit = (id: string) => view.habits.find((h) => h.id === id)!
const TODAY = '2026-12-23'

test('checkin: only Tracking habits, unmarked first, same order in both lists', () => {
  const c = checkin(view, TODAY)
  expect(c.tracked.map((h) => h.name)).toEqual(['Read', 'Run', 'Journal'])
  expect(c.toMark.map((h) => h.name)).toEqual(['Run', 'Journal'])
  expect(c.marked.map((h) => h.name)).toEqual(['Read'])
  expect(checkin(view, '2026-12-24').marked).toEqual([]) // a new day starts unmarked
})

test('filterHabits: all, or one status', () => {
  expect(filterHabits(view.habits, 'all')).toHaveLength(6)
  expect(filterHabits(view.habits, 'queue').map((h) => h.name)).toEqual(['Stretch'])
  expect(filterHabits(view.habits, 'nothing-like-this')).toEqual([])
})

test('calendarMonth: marks, unmarked, before, upcoming, and other statuses', () => {
  const kind = (id: string, day: string) =>
    calendarMonth(habit(id), view.marks, day.slice(0, 7), TODAY).days.find((d) => d.day === day)?.kind
  expect(kind('read', '2026-12-10')).toBe('missed')
  expect(kind('read', '2026-12-16')).toBe('partial')
  expect(kind('read', '2026-12-04')).toBe('unmarked')
  expect(kind('read', '2026-12-24')).toBe('upcoming')
  expect(kind('stretch', '2026-12-21')).toBe('before')
  expect(kind('stretch', '2026-12-22')).toBe('status') // in the Queue
  expect(kind('sugar', '2026-12-22')).toBe('done') // a mark wins over the status
  expect(kind('sugar', '2026-12-23')).toBe('status') // Acquired
})

test('calendarMonth: layout and how far it can move', () => {
  const dec = calendarMonth(habit('read'), view.marks, '2026-12', TODAY)
  expect(dec.days).toHaveLength(31)
  expect(dec.offset).toBe(1) // 1 December 2026 is a Tuesday
  expect(dec).toMatchObject({ canGoBack: true, canGoForward: false })
  expect(calendarMonth(habit('read'), view.marks, '2026-10', TODAY)).toMatchObject({ canGoBack: false, canGoForward: true })
  expect(calendarMonth(habit('read'), view.marks, '2027-02', TODAY).days).toHaveLength(28)
  expect(calendarMonth(habit('read'), view.marks, '2028-02', TODAY).days).toHaveLength(29) // leap year
})

test('shiftMonth crosses years both ways', () => {
  expect(shiftMonth('2026-12', 1)).toBe('2027-01')
  expect(shiftMonth('2027-01', -1)).toBe('2026-12')
  expect(shiftMonth('2026-03', -14)).toBe('2025-01')
})

test('cleanEdit: trims, skips unchanged, and keeps required fields from emptying', () => {
  expect(cleanEdit('Read', '  Read  ')).toBeNull()
  expect(cleanEdit('Read', ' Read more ')).toBe('Read more')
  expect(cleanEdit('A few pages', '')).toBe('') // clearing an optional field is a real change
  expect(cleanEdit(undefined, '   ')).toBeNull()
  expect(cleanEdit('Read', '   ', true)).toBeNull()
})

test('dayResult: nothing until every tracked habit is marked, then by the worst mark', () => {
  // Sample today: Read is done, Run and Journal are unmarked.
  const withMarks = (run: string, journal: string) =>
    project(merge(SAMPLE, [
      { v: 1, id: 'r', at: '2026-12-23T05:00:00.000Z', kind: 'mark', habitId: 'run', day: TODAY, status: run },
      { v: 1, id: 'j', at: '2026-12-23T05:00:01.000Z', kind: 'mark', habitId: 'journal', day: TODAY, status: journal },
    ] as Entry[]))
  expect(dayResult(view, TODAY)).toBeNull()
  expect(dayResult(withMarks('done', 'missed'), TODAY)).toBe('marked')
  expect(dayResult(withMarks('partial', 'done'), TODAY)).toBe('covered')
  expect(dayResult(withMarks('done', 'done'), TODAY)).toBe('perfect')
  expect(dayResult(project([]), TODAY)).toBeNull() // nothing tracked is not a finished day
})
