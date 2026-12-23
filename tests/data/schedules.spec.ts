import { expect, test } from '@playwright/test'
import { editHabit, mark, newHabit, stamper } from '../../src/actions'
import type { Context } from '../../src/actions'
import { calendarMonth, checkin, dayResult, describeSchedule, everyN, isDue, merge, parseBackup, project, scheduleKind, stats, switchSchedule, toggleDay } from '../../src/model'
import type { Details, Entry } from '../../src/model'

// 2026-12-21 is a Monday. Schedules are text: daily, weekdays, days:1,3,5 (1 = Monday), every:3.

function device(day = '2026-12-01') {
  let n = 0
  let entries: Entry[] = []
  let today = day
  const stamp = stamper({ now: () => Date.parse(`${today}T09:00:00.000Z`), uuid: () => `e${++n}` })
  const ctx = (): Context => ({ stamp: () => stamp(entries), newId: () => `h${++n}`, day: today })
  return {
    goTo: (d: string) => (today = d),
    add: (e: Entry | Entry[] | null) => (entries = merge(entries, e ? ([] as Entry[]).concat(e) : [])),
    habit(name: string, details: Details = {}) {
      this.add(newHabit(name, { state: 'tracking', ...details }, ctx()))
      return this.view.habits.find((h) => h.name === name)!
    },
    edit(id: string, fields: Details) { this.add(editHabit(id, fields, ctx())) },
    mark(id: string, d: string, s: 'done' | 'missed') { this.add(mark(this.view.marks, id, d, s, { ...ctx(), day: d })) },
    get entries() { return entries },
    get view() { return project(entries) },
  }
}
const h = (d: ReturnType<typeof device>, name: string) => d.view.habits.find((x) => x.name === name)!

test('a new habit is daily unless told otherwise', () => {
  const d = device()
  expect(d.habit('Read').schedule).toBe('daily')
  for (const day of ['2026-12-05', '2026-12-06', '2026-12-07']) expect(isDue(h(d, 'Read'), day)).toBe(true)
})

test('weekdays: Monday to Friday', () => {
  const d = device()
  d.habit('Work out', { schedule: 'weekdays' })
  const due = ['2026-12-21', '2026-12-22', '2026-12-23', '2026-12-24', '2026-12-25', '2026-12-26', '2026-12-27'].map((x) => isDue(h(d, 'Work out'), x))
  expect(due).toEqual([true, true, true, true, true, false, false])
})

test('days of the week: only the chosen ones', () => {
  const d = device()
  d.habit('Run', { schedule: 'days:1,3,5' })
  const due = ['2026-12-21', '2026-12-22', '2026-12-23', '2026-12-24', '2026-12-25', '2026-12-26', '2026-12-27'].map((x) => isDue(h(d, 'Run'), x))
  expect(due).toEqual([true, false, true, false, true, false, false])
})

test('every N days counts from the day it was set', () => {
  const d = device('2026-12-02')
  d.habit('Water plants', { schedule: 'every:3' })
  const due = (x: string) => isDue(h(d, 'Water plants'), x)
  expect(['2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05', '2026-12-08', '2026-12-31', '2027-01-01'].map(due))
    .toEqual([true, false, false, true, true, false, true])
})

test('changing the schedule applies from that day; past days keep the old one', () => {
  const d = device('2026-12-01')
  const run = d.habit('Run')
  d.goTo('2026-12-14')
  d.edit(run.id, { schedule: 'days:1,3,5' })
  expect(d.entries.at(-1)).toMatchObject({ day: '2026-12-14' })
  expect(isDue(h(d, 'Run'), '2026-12-08')).toBe(true) // a Tuesday, back when it was daily
  expect(isDue(h(d, 'Run'), '2026-12-15')).toBe(false) // a Tuesday, after the change
  expect(h(d, 'Run').schedule).toBe('days:1,3,5')
})

test('a schedule this version does not understand keeps the one before', () => {
  const d = device()
  const run = d.habit('Run', { schedule: 'weekdays' })
  d.add({ v: 1, id: 'future', at: '2030-01-01T00:00:00.000Z', kind: 'set', habitId: run.id, schedule: 'twice-a-week', day: '2026-12-10' } as Entry)
  expect(h(d, 'Run').schedule).toBe('weekdays')
  expect(isDue(h(d, 'Run'), '2026-12-12')).toBe(false) // Saturday
})

test('check-in only lists habits due that day; the rest are resting', () => {
  const d = device()
  d.habit('Read')
  d.habit('Run', { schedule: 'days:1,3,5' })
  const tue = checkin(d.view, '2026-12-22')
  expect(tue.tracked.map((x) => x.name)).toEqual(['Read'])
  expect(tue.resting.map((x) => x.name)).toEqual(['Run'])
  expect(checkin(d.view, '2026-12-23').tracked.map((x) => x.name)).toEqual(['Read', 'Run'])
})

test('a finished day only needs the habits due that day', () => {
  const d = device()
  const read = d.habit('Read')
  d.habit('Run', { schedule: 'days:1,3,5' })
  d.mark(read.id, '2026-12-22', 'done')
  expect(dayResult(d.view, '2026-12-22')).toBe('perfect')
})

test('stats: rest days without a mark do not count; a mark on a rest day still does', () => {
  const d = device('2026-12-21')
  const run = d.habit('Run', { schedule: 'days:1,3,5' })
  d.mark(run.id, '2026-12-21', 'done')
  d.mark(run.id, '2026-12-22', 'done') // a bonus run on Tuesday
  // Wednesday 23rd due and unmarked, Thursday 24th a rest day.
  expect(stats(d.view.marks, h(d, 'Run'), '2026-12-21', '2026-12-24')).toEqual({ days: 3, done: 2, partial: 0, missed: 0, unmarked: 1 })
})

test('the calendar shows rest days', () => {
  const d = device('2026-12-21')
  d.habit('Run', { schedule: 'days:1,3,5' })
  const kinds = calendarMonth(h(d, 'Run'), d.view.marks, '2026-12', '2026-12-25').days.slice(20, 25).map((x) => x.kind)
  expect(kinds).toEqual(['unmarked', 'rest', 'unmarked', 'rest', 'unmarked'])
})

test('describeSchedule says it in words', () => {
  expect(['daily', 'weekdays', 'days:1,3,5', 'days:6,7', 'every:3', 'every:2'].map(describeSchedule)).toEqual([
    'Every day', 'Weekdays', 'Mon, Wed, Fri', 'Sat, Sun', 'Every 3 days', 'Every 2 days',
  ])
})

test('backups keep schedules, and refuse one that is not text', () => {
  const d = device()
  d.habit('Run', { schedule: 'every:2' })
  expect(parseBackup(JSON.stringify(d.entries))).toHaveLength(d.entries.length)
  const broken = d.entries.map((e) => (e.kind === 'set' ? { ...e, schedule: 2 } : e))
  expect(() => parseBackup(JSON.stringify(broken))).toThrow()
})

test('switching kind: days start from today, every-N from 2, and keep what was there', () => {
  expect(switchSchedule('daily', 'days', '2026-12-23')).toBe('days:3') // a Wednesday
  expect(switchSchedule('days:1,5', 'days', '2026-12-23')).toBe('days:1,5')
  expect(switchSchedule('daily', 'every', '2026-12-23')).toBe('every:2')
  expect(switchSchedule('every:4', 'every', '2026-12-23')).toBe('every:4')
  expect(switchSchedule('days:1,5', 'weekdays', '2026-12-23')).toBe('weekdays')
  expect(switchSchedule('every:4', 'daily', '2026-12-23')).toBe('daily')
  expect(scheduleKind('days:1,5')).toBe('days')
  expect(scheduleKind('twice-a-week')).toBe('daily')
})

test('toggling days keeps them in order and never leaves none', () => {
  expect(toggleDay('days:3', 1)).toBe('days:1,3')
  expect(toggleDay('days:1,3', 3)).toBe('days:1')
  expect(toggleDay('days:1', 1)).toBe('days:1') // at least one day stays
})

test('every N accepts whole numbers 2 to 365; 1 is every day', () => {
  expect(everyN(3)).toBe('every:3')
  expect(everyN(1)).toBe('daily')
  expect(everyN(0)).toBeNull()
  expect(everyN(2.5)).toBeNull()
  expect(everyN(400)).toBeNull()
})
