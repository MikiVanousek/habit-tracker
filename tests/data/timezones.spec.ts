import { expect, test } from '@playwright/test'
import { editHabit, mark, newHabit, stamper } from '../../src/actions'
import type { Context } from '../../src/actions'
import { addDays, calendarMonth, checkin, dayOf, markKey, merge, project, shiftMonth, stateOn, stats } from '../../src/model'
import type { Entry, Habit, Status, View } from '../../src/model'
import { SAMPLE } from '../sample'

// Time zones and calendar days. Node recomputes the local zone whenever process.env.TZ is set,
// so each check runs inside inZone(), which switches the zone and puts it back afterwards.
// Entries that record their `day` must read the same everywhere; legacy entries without it
// fall back to the day of `at` in the viewing device's zone, and the tests below document how they shift.

const ZONES = [
  'Etc/GMT+12', // UTC-12, the last place on Earth to reach a new day
  'Pacific/Pago_Pago', // UTC-11
  'Pacific/Honolulu', // UTC-10
  'America/St_Johns', // UTC-3:30, -2:30 in summer
  'America/New_York',
  'America/Santiago', // DST starts at midnight: some days have no 00:00
  'UTC',
  'Europe/Prague',
  'Asia/Kolkata', // UTC+5:30
  'Asia/Kathmandu', // UTC+5:45
  'Asia/Tokyo',
  'Australia/Lord_Howe', // UTC+10:30, half-hour DST to +11
  'Pacific/Chatham', // UTC+12:45 / +13:45
  'Pacific/Kiritimati', // UTC+14, the first place to reach a new day
] as const

function inZone<T>(zone: string, fn: () => T): T {
  const old = process.env.TZ
  process.env.TZ = zone
  try {
    return fn()
  } finally {
    if (old === undefined) delete process.env.TZ
    else process.env.TZ = old
  }
}
const eachZone = <T>(fn: (zone: string) => T) => Object.fromEntries(ZONES.map((z) => [z, inZone(z, () => fn(z))]))

/** A View as plain data, so two can be compared with toEqual. */
const plain = (v: View) => ({ ...v, marks: [...v.marks].sort() })

/** A device with its own clock and calendar day, as the app gives actions. */
function device(at: string, day: string) {
  let now = Date.parse(at)
  let n = 0
  const stamp = stamper({ now: () => now, uuid: () => `${day}-${at}-${++n}` })
  const d = {
    entries: [] as Entry[],
    ctx: { stamp: () => stamp(d.entries), newId: () => 'h', day } as Context,
    /** Moves this device to another instant and calendar day (a flight, or just time passing). */
    go(next: string, nextDay: string) {
      now = Date.parse(next)
      d.ctx = { ...d.ctx, day: nextDay }
    },
    add(e: Entry | Entry[] | null) {
      d.entries = merge(d.entries, e ? ([] as Entry[]).concat(e) : [])
    },
    get view() {
      return project(d.entries)
    },
  }
  return d
}

const habitOf = (v: View, id = 'h') => v.habits.find((h) => h.id === id)!
const legacyHabit = (at: string, id = 'h'): Entry => ({ v: 1, id: `${id}-created`, at, kind: 'habit', habitId: id, name: 'Read' })
const legacySet = (id: string, at: string, state: string): Entry => ({ v: 1, id, at, kind: 'set', habitId: 'h', state })
const markOn = (id: string, at: string, day: string, status: Status | null): Entry => ({ v: 1, id, at, kind: 'mark', habitId: 'h', day, status })

// ---------------------------------------------------------------------------------------------
// The mechanism itself

test('switching process.env.TZ really changes the local day in this runner', () => {
  const instant = new Date('2026-12-23T11:30:00.000Z')
  expect(eachZone(() => dayOf(instant))).toEqual({
    'Etc/GMT+12': '2026-12-22', // 23:30 the day before
    'Pacific/Pago_Pago': '2026-12-23',
    'Pacific/Honolulu': '2026-12-23',
    'America/St_Johns': '2026-12-23',
    'America/New_York': '2026-12-23',
    'America/Santiago': '2026-12-23',
    UTC: '2026-12-23',
    'Europe/Prague': '2026-12-23',
    'Asia/Kolkata': '2026-12-23', // 17:00
    'Asia/Kathmandu': '2026-12-23', // 17:15
    'Asia/Tokyo': '2026-12-23', // 20:30
    'Australia/Lord_Howe': '2026-12-23', // 22:30 (+11 in summer)
    'Pacific/Chatham': '2026-12-24', // 01:15 (+13:45 in summer)
    'Pacific/Kiritimati': '2026-12-24', // 01:30
  })
})

// ---------------------------------------------------------------------------------------------
// Recorded days read the same everywhere

/** The sample, with each habit and status change given the day it had in Tokyo, as the app now records. */
const SAMPLE_WITH_DAYS: Entry[] = inZone('Asia/Tokyo', () =>
  SAMPLE.map((e) => (e.kind === 'habit' || e.kind === 'set' ? { ...e, day: e.day ?? dayOf(new Date(e.at)) } : e)),
)

test('the sample with recorded days projects identically in every zone', () => {
  const tokyo = inZone('Asia/Tokyo', () => plain(project(merge([], SAMPLE))))
  for (const [zone, view] of Object.entries(eachZone(() => plain(project(merge([], SAMPLE_WITH_DAYS)))))) {
    expect(view, zone).toEqual(tokyo)
  }
})

test('the sample with recorded days: stats, calendars and check-in agree in every zone', () => {
  const today = '2026-12-23'
  const read = () => {
    const v = project(merge([], SAMPLE_WITH_DAYS))
    return {
      stats: v.habits.map((h) => stats(v.marks, h, h.since, today)),
      months: v.habits.flatMap((h) => ['2026-10', '2026-11', '2026-12'].map((m) => calendarMonth(h, v.marks, m, today))),
      states: v.habits.map((h) => ['2026-11-15', '2026-11-16', '2026-12-20', '2026-12-21', '2026-12-22', today].map((d) => stateOn(h, d))),
      checkin: Object.fromEntries(Object.entries(checkin(v, today)).map(([k, hs]) => [k, hs.map((h) => h.id)])),
    }
  }
  const all = eachZone(read)
  for (const zone of ZONES) expect(all[zone], zone).toEqual(all['Asia/Tokyo'])
  expect(all.UTC!.checkin).toEqual({ tracked: ['read', 'run', 'journal'], resting: [], toMark: ['run', 'journal'], marked: ['read'] })
})

test('a habit created through actions keeps its recorded day even when the instant is another UTC date', () => {
  // 2026-12-23 00:30 in Kiritimati is still 2026-12-22 10:30 UTC, and 2026-12-22 00:30 in UTC-12.
  const d = device('2026-12-22T10:30:00.000Z', '2026-12-23')
  d.add(newHabit('Read', { state: 'tracking' }, d.ctx))
  d.add(mark(d.view.marks, 'h', d.ctx.day, 'done', d.ctx))
  const seen = eachZone(() => {
    const h = habitOf(d.view)
    return { since: h.since, history: h.history, marks: [...d.view.marks] }
  })
  for (const zone of ZONES) {
    expect(seen[zone], zone).toEqual({
      since: '2026-12-23',
      history: [{ day: '2026-12-23', state: 'tracking' }],
      marks: [[markKey('h', '2026-12-23'), 'done']],
    })
  }
})

// ---------------------------------------------------------------------------------------------
// Legacy entries without a day: expected to shift with the viewer's zone, never to crash or double count

test('legacy sample: marks and their totals are identical in every zone; only since and unmarked shift', () => {
  const all = eachZone(() => {
    const v = project(merge([], SAMPLE))
    return v.habits.map((h) => {
      const s = stats(v.marks, h, h.since, '2026-12-23')
      // Every day is counted at most once.
      let span = 0
      for (let d = h.since; d <= '2026-12-23'; d = addDays(d, 1)) span++
      expect(s.days).toBe(s.done + s.partial + s.missed + s.unmarked)
      expect(s.days).toBeLessThanOrEqual(span)
      return { id: h.id, since: h.since, state: h.state, marks: [...v.marks].sort(), done: s.done, partial: s.partial, missed: s.missed, unmarked: s.unmarked }
    })
  })
  for (const zone of ZONES) {
    expect(all[zone]!.map(({ since: _s, unmarked: _u, ...rest }) => rest), zone).toEqual(
      all['Asia/Tokyo']!.map(({ since: _s, unmarked: _u, ...rest }) => rest),
    )
  }
})

test('legacy habit created at 01:00 UTC starts a day earlier west of UTC-1 (Read: 2026-10-25 instead of 10-26)', () => {
  const since = eachZone(() => habitOf(project(merge([], SAMPLE)), 'read').since)
  expect(since['Etc/GMT+12']).toBe('2026-10-25')
  expect(since['America/New_York']).toBe('2026-10-25') // 21:00 EDT
  expect(since['America/St_Johns']).toBe('2026-10-25') // 22:30 NDT
  expect(since.UTC).toBe('2026-10-26')
  expect(since['Asia/Kolkata']).toBe('2026-10-26')
  expect(since['Pacific/Kiritimati']).toBe('2026-10-26')
  // ...so in those zones Read has one more unmarked day, not one more missed one.
  const unmarked = eachZone(() => {
    const v = project(merge([], SAMPLE))
    const h = habitOf(v, 'read')
    return stats(v.marks, h, h.since, '2026-12-23')
  })
  expect(unmarked['Etc/GMT+12']!.unmarked).toBe(unmarked.UTC!.unmarked + 1)
  expect(unmarked['Etc/GMT+12']!.missed).toBe(unmarked.UTC!.missed)
})

test('legacy status change at 11:00 UTC: Acquired from 12-20 in UTC-12, 12-21 in Tokyo, 12-22 in Kiritimati', () => {
  // No sugar was set to Acquired at 2026-12-21T11:00Z, without a recorded day.
  const from = eachZone(() => habitOf(project(merge([], SAMPLE)), 'sugar').history.at(-1))
  expect(from['Etc/GMT+12']).toEqual({ day: '2026-12-20', state: 'acquired' }) // 23:00 the 20th
  expect(from['Asia/Tokyo']).toEqual({ day: '2026-12-21', state: 'acquired' })
  expect(from['Pacific/Chatham']).toEqual({ day: '2026-12-22', state: 'acquired' }) // 00:45 the 22nd
  expect(from['Pacific/Kiritimati']).toEqual({ day: '2026-12-22', state: 'acquired' })
  // Whatever the zone, it is Acquired today and out of the check-in.
  const today = eachZone(() => checkin(project(merge([], SAMPLE)), '2026-12-23').tracked.map((h) => h.id))
  for (const zone of ZONES) expect(today[zone], zone).toEqual(['read', 'run', 'journal'])
})

test('legacy status changes 2 hours apart: one day in UTC (replaced), two days in Kiritimati (both kept)', () => {
  const entries = merge([], [
    legacyHabit('2026-12-01T12:00:00.000Z'),
    legacySet('s1', '2026-12-10T09:00:00.000Z', 'queue'),
    legacySet('s2', '2026-12-10T11:00:00.000Z', 'tracking'),
  ])
  const history = eachZone(() => habitOf(project(entries)).history)
  expect(history.UTC).toEqual([{ day: '2026-12-01', state: 'tracking' }, { day: '2026-12-10', state: 'tracking' }])
  expect(history['Pacific/Kiritimati']).toEqual([
    { day: '2026-12-02', state: 'tracking' },
    { day: '2026-12-10', state: 'queue' }, // 23:00
    { day: '2026-12-11', state: 'tracking' }, // 01:00
  ])
  expect(history['Etc/GMT+12']).toEqual([{ day: '2026-12-01', state: 'tracking' }, { day: '2026-12-09', state: 'tracking' }])
  // Current state is the latest entry everywhere, and no day is counted twice.
  for (const zone of ZONES) {
    inZone(zone, () => {
      const v = project(entries)
      const h = habitOf(v)
      expect(h.state, zone).toBe('tracking')
      const s = stats(v.marks, h, h.since, '2026-12-31')
      expect(s.days, zone).toBe(s.unmarked)
      expect(s.days, zone).toBeLessThanOrEqual(31)
    })
  }
})

test('legacy entry exactly at 00:00:00.000Z: 22nd in St Johns, 23rd in UTC and Kolkata', () => {
  const since = eachZone(() => habitOf(project([legacyHabit('2026-12-23T00:00:00.000Z')])).since)
  expect(since['America/St_Johns']).toBe('2026-12-22') // 20:30
  expect(since.UTC).toBe('2026-12-23')
  expect(since['Asia/Kolkata']).toBe('2026-12-23') // 05:30
  expect(since['Asia/Kathmandu']).toBe('2026-12-23') // 05:45
})

test('legacy habit with a recorded status change before its (zone-shifted) since does not crash', () => {
  // Created by an old version at 11:00 UTC on the 23rd: since is the 22nd in UTC-12, the 24th in Kiritimati.
  // A newer device records a change to the Queue on the 23rd.
  const entries = merge([], [
    legacyHabit('2026-12-23T11:00:00.000Z'),
    { v: 1, id: 's', at: '2026-12-23T12:00:00.000Z', kind: 'set', habitId: 'h', state: 'queue', day: '2026-12-23' },
  ])
  const seen = eachZone(() => {
    const v = project(entries)
    const h = habitOf(v)
    const month = calendarMonth(h, v.marks, '2026-12', '2026-12-25')
    return { since: h.since, state: h.state, on24: stateOn(h, '2026-12-24'), days: stats(v.marks, h, h.since, '2026-12-25').days, len: month.days.length }
  })
  expect(seen['Etc/GMT+12']).toEqual({ since: '2026-12-22', state: 'queue', on24: 'queue', days: 1, len: 31 }) // tracked on the 22nd only
  expect(seen['Pacific/Kiritimati']).toEqual({ since: '2026-12-24', state: 'queue', on24: 'queue', days: 0, len: 31 })
})

// ---------------------------------------------------------------------------------------------
// Travelling across the date line

test('flying west across the date line: marks keep the days they were made on', () => {
  // Tokyo, morning of Wednesday the 23rd: create Read, mark it done.
  const d = device('2026-12-22T23:00:00.000Z', '2026-12-23')
  d.add(newHabit('Read', { state: 'tracking' }, d.ctx))
  d.add(mark(d.view.marks, 'h', d.ctx.day, 'done', d.ctx))
  // Land in Honolulu: it is Tuesday the 22nd again. Today's check-in there starts empty.
  d.go('2026-12-23T08:00:00.000Z', '2026-12-22')
  expect(checkin(d.view, d.ctx.day).toMark.map((h) => h.id)).toEqual(['h'])
  d.add(mark(d.view.marks, 'h', d.ctx.day, 'missed', d.ctx))
  // Next morning in Honolulu, Wednesday the 23rd again: Tokyo's mark is there; change it.
  d.go('2026-12-23T19:00:00.000Z', '2026-12-23')
  expect(checkin(d.view, d.ctx.day).marked.map((h) => h.id)).toEqual(['h'])
  d.add(mark(d.view.marks, 'h', d.ctx.day, 'partial', d.ctx))

  for (const zone of ZONES) {
    inZone(zone, () => {
      const v = d.view
      expect([...v.marks].sort(), zone).toEqual([
        [markKey('h', '2026-12-22'), 'missed'],
        [markKey('h', '2026-12-23'), 'partial'], // the later tap replaced Tokyo's done
      ])
      expect(habitOf(v).since, zone).toBe('2026-12-22') // starts at its earliest mark, made in Honolulu
    })
  }
})

// A habit created in Tokyo on the 23rd and marked in Honolulu on the 22nd has a mark before its
// first day. The habit then starts at that mark, so the calendar shows it and the stats count it.
test('a mark made on a day before the habit was created (after flying west) still shows and counts', () => {
  const d = device('2026-12-22T23:00:00.000Z', '2026-12-23')
  d.add(newHabit('Read', { state: 'tracking' }, d.ctx))
  d.go('2026-12-23T08:00:00.000Z', '2026-12-22')
  d.add(mark(d.view.marks, 'h', d.ctx.day, 'missed', d.ctx))
  const v = d.view
  const h = habitOf(v)
  const month = calendarMonth(h, v.marks, '2026-12', '2026-12-23')
  expect(month.days.find((x) => x.day === '2026-12-22')?.kind).toBe('missed')
  expect(stats(v.marks, h, h.since, '2026-12-23').missed).toBe(1)
})

test('flying east across the date line: "today" jumps a day ahead, and the skipped day stays unmarked', () => {
  // Honolulu, Monday the 21st evening: mark done. Fly to Tokyo, land Wednesday the 23rd.
  const d = device('2026-12-22T05:00:00.000Z', '2026-12-21')
  d.add(newHabit('Read', { state: 'tracking' }, d.ctx))
  d.add(mark(d.view.marks, 'h', d.ctx.day, 'done', d.ctx))
  d.go('2026-12-22T16:00:00.000Z', '2026-12-23')
  d.add(mark(d.view.marks, 'h', d.ctx.day, 'done', d.ctx))
  const v = d.view
  const s = stats(v.marks, habitOf(v), '2026-12-21', '2026-12-23')
  expect(s).toEqual({ days: 3, done: 2, partial: 0, missed: 0, unmarked: 1 }) // the 22nd: unmarked, not missed
})

test('two status changes on the same recorded day replace each other, even across UTC midnight', () => {
  // In Kolkata, the 23rd from 05:30 to 23:59 local spans two UTC dates.
  const d = device('2026-12-23T00:30:00.000Z', '2026-12-23') // 06:00 local
  d.add(newHabit('Read', { state: 'queue' }, d.ctx))
  d.go('2026-12-23T01:00:00.000Z', '2026-12-23')
  d.add(editHabit('h', { state: 'tracking' }, d.ctx))
  d.go('2026-12-23T18:00:00.000Z', '2026-12-23') // 23:30 local, already the 24th in UTC
  d.add(editHabit('h', { state: 'dropped' }, d.ctx))
  for (const zone of ZONES) {
    inZone(zone, () => {
      const h = habitOf(d.view)
      expect(h.history, zone).toEqual([{ day: '2026-12-23', state: 'dropped' }])
      expect(h.state, zone).toBe('dropped')
    })
  }
})

test('a status change recorded on a day before the habit was created (by a device behind it)', () => {
  // Kiritimati creates it on the 24th; a device in UTC-12 drops it a minute later, on its 22nd.
  const a = device('2026-12-23T10:30:00.000Z', '2026-12-24')
  a.add(newHabit('Read', { state: 'tracking' }, a.ctx))
  const b = device('2026-12-23T10:31:00.000Z', '2026-12-22')
  b.add(a.entries)
  b.add(editHabit('h', { state: 'dropped' }, b.ctx))
  for (const zone of ZONES) {
    inZone(zone, () => {
      const v = b.view
      const h = habitOf(v)
      expect(h.state, zone).toBe('dropped')
      expect(h.since, zone).toBe('2026-12-24')
      expect(stateOn(h, '2026-12-24'), zone).toBe('dropped')
      expect(checkin(v, '2026-12-24').tracked, zone).toEqual([])
      const month = calendarMonth(h, v.marks, '2026-12', '2026-12-24')
      expect(month.days.find((x) => x.day === '2026-12-22')?.kind, zone).toBe('before')
      expect(month.days.find((x) => x.day === '2026-12-24')?.kind, zone).toBe('status')
      expect(stats(v.marks, h, h.since, '2026-12-24').days, zone).toBe(0)
    })
  }
})

// ---------------------------------------------------------------------------------------------
// Recorded days out of order with timestamps: device B's clock is behind, but its day is later

/** Entries where the day order and the time order disagree. */
function outOfOrder() {
  return merge([], [
    { v: 1, id: 'c', at: '2026-12-20T00:00:00.000Z', kind: 'habit', habitId: 'h', name: 'Read', day: '2026-12-20' },
    // B (UTC+14, clock 3h slow) drops it on its 24th...
    { v: 1, id: 'b1', at: '2026-12-23T08:00:00.000Z', kind: 'set', habitId: 'h', state: 'dropped', day: '2026-12-24' },
    { v: 1, id: 'b2', at: '2026-12-23T08:00:00.001Z', kind: 'mark', habitId: 'h', day: '2026-12-24', status: 'done' },
    // ...then A (UTC-10) puts it in the Queue, later in time, on its 23rd.
    { v: 1, id: 'a1', at: '2026-12-23T10:00:00.000Z', kind: 'set', habitId: 'h', state: 'queue', day: '2026-12-23' },
    { v: 1, id: 'a2', at: '2026-12-23T10:00:00.001Z', kind: 'mark', habitId: 'h', day: '2026-12-23', status: 'missed' },
  ] as Entry[])
}

test('out of order: the latest entry wins the current status, and every zone agrees', () => {
  const all = eachZone(() => {
    const v = project(outOfOrder())
    const h = habitOf(v)
    return {
      state: h.state,
      on: ['2026-12-21', '2026-12-22', '2026-12-23', '2026-12-24', '2026-12-25'].map((d) => stateOn(h, d)),
      stats: stats(v.marks, h, h.since, '2026-12-25'),
      cal: calendarMonth(h, v.marks, '2026-12', '2026-12-25').days.slice(19, 25).map((x) => x.kind),
    }
  })
  for (const zone of ZONES) expect(all[zone], zone).toEqual(all.UTC)
  expect(all.UTC!.state).toBe('queue')
  expect(all.UTC!.on).toEqual(['tracking', 'tracking', 'queue', 'queue', 'queue'])
  // Marks always count, whatever the status; the 20th-22nd were tracked and unmarked.
  expect(all.UTC!.stats).toEqual({ days: 5, done: 1, partial: 0, missed: 1, unmarked: 3 })
  expect(all.UTC!.cal).toEqual(['unmarked', 'unmarked', 'unmarked', 'missed', 'done', 'status'])
})

test('out of order: on any day after every recorded change, stateOn agrees with the current status', () => {
  const v = project(outOfOrder())
  const h = habitOf(v)
  for (let d = '2026-12-24'; d <= '2027-01-31'; d = addDays(d, 1)) expect(stateOn(h, d)).toBe(h.state)
})

// Check-in, calendar and stats all use the habit's status on that day, so a device that is a day
// behind agrees with itself even after another device recorded a change for its tomorrow.
test('a device behind in time agrees with itself: check-in and calendar give today the same status', () => {
  // Kiritimati drops it on its 24th; it is still the 23rd in Honolulu.
  const entries = merge([], [
    { v: 1, id: 'c', at: '2026-12-20T00:00:00.000Z', kind: 'habit', habitId: 'h', name: 'Read', day: '2026-12-20' },
    { v: 1, id: 's', at: '2026-12-23T11:00:00.000Z', kind: 'set', habitId: 'h', state: 'dropped', day: '2026-12-24' },
  ] as Entry[])
  const v = project(entries)
  const h = habitOf(v)
  const today = '2026-12-23'
  const inCheckin = checkin(v, today).tracked.includes(h)
  const calendarTracked = calendarMonth(h, v.marks, '2026-12', today).days.find((x) => x.day === today)?.kind === 'unmarked'
  expect(inCheckin).toBe(calendarTracked)
})

test('out of order: a later same-day change after another day in between still wins its day', () => {
  const entries = merge([], [
    { v: 1, id: 'c', at: '2026-12-20T00:00:00.000Z', kind: 'habit', habitId: 'h', name: 'Read', day: '2026-12-20' },
    { v: 1, id: 's1', at: '2026-12-23T01:00:00.000Z', kind: 'set', habitId: 'h', state: 'queue', day: '2026-12-23' },
    { v: 1, id: 's2', at: '2026-12-23T02:00:00.000Z', kind: 'set', habitId: 'h', state: 'dropped', day: '2026-12-22' },
    { v: 1, id: 's3', at: '2026-12-23T03:00:00.000Z', kind: 'set', habitId: 'h', state: 'tracking', day: '2026-12-23' },
  ] as Entry[])
  const h = habitOf(project(entries))
  expect(h.state).toBe('tracking')
  expect(stateOn(h, '2026-12-22')).toBe('dropped')
  expect(stateOn(h, '2026-12-23')).toBe('tracking')
})

// Stamps are written as UTC ("…Z"), but a backup may carry any ISO text, so merge sorts by the real instant.
test('an imported entry whose time carries a UTC offset still sorts by its real instant', () => {
  const early: Entry = markOn('early', '2026-12-23T10:00:00+09:00', '2026-12-23', 'missed') // 01:00 UTC
  const late: Entry = markOn('late', '2026-12-23T02:00:00.000Z', '2026-12-23', 'done')
  expect(project(merge([], [early, late])).marks.get(markKey('h', '2026-12-23'))).toBe('done')
})

// ---------------------------------------------------------------------------------------------
// The local day itself: midnight, DST, leap days, year ends

test('dayOf: 23:59:59.999 is still today and 00:00 is tomorrow, in every zone, at year end and leap day', () => {
  const cases: [number, number, number, string, string][] = [
    [2026, 11, 23, '2026-12-23', '2026-12-24'],
    [2026, 11, 31, '2026-12-31', '2027-01-01'],
    [2028, 1, 28, '2028-02-28', '2028-02-29'],
    [2028, 1, 29, '2028-02-29', '2028-03-01'],
    [2027, 1, 28, '2027-02-28', '2027-03-01'],
    [2026, 2, 28, '2026-03-28', '2026-03-29'], // Europe springs forward that night
    [2026, 9, 24, '2026-10-24', '2026-10-25'], // Europe falls back that night
    [2026, 10, 1, '2026-11-01', '2026-11-02'], // New York fell back that day
    [2026, 8, 5, '2026-09-05', '2026-09-06'], // Santiago skips 00:00 on the 6th
  ]
  for (const zone of ZONES) {
    inZone(zone, () => {
      for (const [y, m, d, today, tomorrow] of cases) {
        const last = new Date(y, m, d, 23, 59, 59, 999)
        expect(dayOf(last), `${zone} ${today}`).toBe(today)
        expect(dayOf(new Date(last.getTime() + 1)), `${zone} ${today}`).toBe(tomorrow)
      }
    })
  }
})

test('dayOf at hand-checked DST instants', () => {
  const at = (zone: string, iso: string) => inZone(zone, () => dayOf(new Date(iso)))
  // Prague: spring forward 2026-03-29 02:00 CET -> 03:00 CEST; the next midnight is at 22:00 UTC.
  expect(at('Europe/Prague', '2026-03-28T22:59:59.999Z')).toBe('2026-03-28')
  expect(at('Europe/Prague', '2026-03-28T23:00:00.000Z')).toBe('2026-03-29')
  expect(at('Europe/Prague', '2026-03-29T21:59:59.999Z')).toBe('2026-03-29')
  expect(at('Europe/Prague', '2026-03-29T22:00:00.000Z')).toBe('2026-03-30')
  // Prague: fall back 2026-10-25; that day lasts 25 hours, midnight to midnight is 22:00Z to 23:00Z.
  expect(at('Europe/Prague', '2026-10-24T21:59:59.999Z')).toBe('2026-10-24')
  expect(at('Europe/Prague', '2026-10-24T22:00:00.000Z')).toBe('2026-10-25')
  expect(at('Europe/Prague', '2026-10-25T22:59:59.999Z')).toBe('2026-10-25')
  expect(at('Europe/Prague', '2026-10-25T23:00:00.000Z')).toBe('2026-10-26')
  // New York: 2026-03-08 is 23 hours long, 2026-11-01 is 25.
  expect(at('America/New_York', '2026-03-08T04:59:59.999Z')).toBe('2026-03-07')
  expect(at('America/New_York', '2026-03-08T05:00:00.000Z')).toBe('2026-03-08')
  expect(at('America/New_York', '2026-03-09T03:59:59.999Z')).toBe('2026-03-08')
  expect(at('America/New_York', '2026-03-09T04:00:00.000Z')).toBe('2026-03-09')
  expect(at('America/New_York', '2026-11-01T03:59:59.999Z')).toBe('2026-10-31')
  expect(at('America/New_York', '2026-11-01T04:00:00.000Z')).toBe('2026-11-01')
  expect(at('America/New_York', '2026-11-02T04:59:59.999Z')).toBe('2026-11-01')
  expect(at('America/New_York', '2026-11-02T05:00:00.000Z')).toBe('2026-11-02')
  // Lord Howe: +10:30 until 2026-10-04 02:00, then +11.
  expect(at('Australia/Lord_Howe', '2026-10-03T13:29:59.999Z')).toBe('2026-10-03')
  expect(at('Australia/Lord_Howe', '2026-10-03T13:30:00.000Z')).toBe('2026-10-04')
  expect(at('Australia/Lord_Howe', '2026-10-04T12:59:59.999Z')).toBe('2026-10-04')
  expect(at('Australia/Lord_Howe', '2026-10-04T13:00:00.000Z')).toBe('2026-10-05')
  // Chatham: +12:45 until 2026-09-27 02:45, then +13:45.
  expect(at('Pacific/Chatham', '2026-09-26T11:14:59.999Z')).toBe('2026-09-26')
  expect(at('Pacific/Chatham', '2026-09-26T11:15:00.000Z')).toBe('2026-09-27')
  expect(at('Pacific/Chatham', '2026-09-27T10:14:59.999Z')).toBe('2026-09-27')
  expect(at('Pacific/Chatham', '2026-09-27T10:15:00.000Z')).toBe('2026-09-28')
  // Santiago: midnight 2026-09-06 never happens; the day starts at 01:00 (04:00 UTC).
  expect(at('America/Santiago', '2026-09-06T03:59:59.999Z')).toBe('2026-09-05')
  expect(at('America/Santiago', '2026-09-06T04:00:00.000Z')).toBe('2026-09-06')
})

test('dayOf through all of 2026 in 15-minute steps: every zone moves one day at a time, never back or skipping', () => {
  for (const zone of ZONES) {
    inZone(zone, () => {
      let prev = dayOf(new Date(Date.UTC(2025, 11, 31)))
      let changes = 0
      for (let t = Date.UTC(2025, 11, 31); t <= Date.UTC(2027, 0, 2); t += 15 * 60_000) {
        const d = dayOf(new Date(t))
        if (d !== prev) {
          expect(d, `${zone} at ${new Date(t).toISOString()}`).toBe(addDays(prev, 1))
          changes++
        }
        prev = d
      }
      expect(changes, zone).toBe(367) // 2025-12-31 to 2027-01-02, whatever the offset
    })
  }
})

test('Samoa skipped 30 December 2011: dayOf jumps over it, addDays and stats still count it', () => {
  inZone('Pacific/Apia', () => {
    expect(dayOf(new Date('2011-12-30T09:59:59.999Z'))).toBe('2011-12-29')
    expect(dayOf(new Date('2011-12-30T10:00:00.000Z'))).toBe('2011-12-31')
    expect(addDays('2011-12-29', 1)).toBe('2011-12-30')
    const v = project([{ v: 1, id: 'c', at: '2011-12-28T00:00:00.000Z', kind: 'habit', habitId: 'h', name: 'Read', day: '2011-12-28' }])
    expect(stats(v.marks, habitOf(v), '2011-12-28', '2011-12-31').unmarked).toBe(4) // the day that never was counts as unmarked
  })
})

// ---------------------------------------------------------------------------------------------
// Day arithmetic works on text alone: same answers in every zone, through DST and leap years

test('addDays: every day from 2026 to 2028 round-trips, identically in every zone', () => {
  const walk = () => {
    const days: string[] = []
    for (let d = '2025-12-25'; d <= '2029-01-05'; d = addDays(d, 1)) {
      if (addDays(addDays(d, 1), -1) !== d) throw new Error(`${d} does not round-trip`)
      days.push(d)
    }
    return days
  }
  const all = eachZone(walk)
  expect(all.UTC).toHaveLength(7 + 365 + 365 + 366 + 5) // 2025-12-25..2029-01-05
  expect(all.UTC).toContain('2028-02-29')
  expect(all.UTC).not.toContain('2027-02-29')
  for (const zone of ZONES) expect(all[zone], zone).toEqual(all.UTC)
})

test('addDays and shiftMonth across DST dates, year ends and leap days, in every zone', () => {
  const answers = eachZone(() => [
    addDays('2026-03-28', 1), addDays('2026-03-29', 1), addDays('2026-10-25', -1), addDays('2026-11-01', 1),
    addDays('2026-03-08', 1), addDays('2026-09-06', -1), addDays('2026-10-04', 1), addDays('2026-09-27', 1),
    addDays('2026-12-31', 1), addDays('2027-01-01', -1), addDays('2028-02-28', 1), addDays('2028-02-29', 1),
    addDays('2027-02-28', 1), addDays('2026-12-23', 366), addDays('2026-12-23', -365), addDays('2100-02-28', 1), addDays('2000-02-28', 1),
    shiftMonth('2026-12', 1), shiftMonth('2027-01', -1), shiftMonth('2026-03', 1), shiftMonth('2026-11', -1),
    shiftMonth('2026-12', -12), shiftMonth('2026-12', 25), shiftMonth('2028-02', 12),
  ])
  for (const zone of ZONES) {
    expect(answers[zone], zone).toEqual([
      '2026-03-29', '2026-03-30', '2026-10-24', '2026-11-02',
      '2026-03-09', '2026-09-05', '2026-10-05', '2026-09-28',
      '2027-01-01', '2026-12-31', '2028-02-29', '2028-03-01',
      '2027-03-01', '2027-12-24', '2025-12-23', '2100-03-01', '2000-02-29',
      '2027-01', '2026-12', '2026-04', '2026-10',
      '2025-12', '2029-01', '2029-02',
    ])
  }
})

test('calendarMonth: lengths and Monday-first offsets for every month of 2026-2028, identical in every zone', () => {
  const v = project([{ v: 1, id: 'c', at: '2026-01-01T00:00:00.000Z', kind: 'habit', habitId: 'h', name: 'Read', day: '2026-01-01' }])
  const h = habitOf(v)
  const read = () => {
    const out: { month: string; length: number; offset: number; first: string; last: string; kinds: string[] }[] = []
    for (let m = '2026-01'; m <= '2028-12'; m = shiftMonth(m, 1)) {
      const c = calendarMonth(h, v.marks, m, '2027-06-15')
      out.push({ month: m, length: c.days.length, offset: c.offset, first: c.days[0]!.day, last: c.days.at(-1)!.day, kinds: [...new Set(c.days.map((d) => d.kind))] })
    }
    return out
  }
  const all = eachZone(read)
  for (const zone of ZONES) expect(all[zone], zone).toEqual(all.UTC)
  const by = Object.fromEntries(all.UTC!.map((x) => [x.month, x]))
  expect(all.UTC).toHaveLength(36)
  expect(by['2026-02']!.length).toBe(28)
  expect(by['2028-02']!.length).toBe(29)
  expect(by['2028-02']!.last).toBe('2028-02-29')
  expect(by['2026-03']!.length).toBe(31) // DST month in Europe and America
  expect(by['2026-10']!.length).toBe(31)
  expect(by['2026-03']!.offset).toBe(6) // 1 March 2026 is a Sunday
  expect(by['2026-11']!.offset).toBe(6) // 1 November 2026 is a Sunday
  expect(by['2026-12']!.offset).toBe(1) // Tuesday
  expect(by['2028-02']!.offset).toBe(1) // 1 February 2028 is a Tuesday
  expect(by['2027-06']!.kinds).toEqual(['unmarked', 'upcoming'])
})

test('calendarMonth on a DST day in each zone: the day is there exactly once, marked', () => {
  const dstDays = ['2026-03-08', '2026-03-29', '2026-04-05', '2026-09-06', '2026-09-27', '2026-10-04', '2026-10-25', '2026-11-01']
  const entries = merge([], [
    { v: 1, id: 'c', at: '2026-01-01T00:00:00.000Z', kind: 'habit', habitId: 'h', name: 'Read', day: '2026-01-01' },
    ...dstDays.map((day, i) => markOn(`m${i}`, `2026-12-01T00:00:0${i}.000Z`, day, 'done')),
  ] as Entry[])
  for (const zone of ZONES) {
    inZone(zone, () => {
      const v = project(entries)
      const h = habitOf(v)
      for (const day of dstDays) {
        const days = calendarMonth(h, v.marks, day.slice(0, 7), '2026-12-31').days.filter((d) => d.day === day)
        expect(days.map((d) => d.kind), `${zone} ${day}`).toEqual(['done'])
      }
      expect(stats(v.marks, h, '2026-01-01', '2026-12-31'), zone).toEqual({ days: 365, done: 8, partial: 0, missed: 0, unmarked: 357 })
    })
  }
})

test('stats and calendar include the habit\'s first and today\'s last day, around midnight in every zone', () => {
  // A habit created at 23:59:59.999 local, marked at 00:00 local the next day.
  for (const zone of ZONES) {
    inZone(zone, () => {
      const created = new Date(2026, 11, 22, 23, 59, 59, 999)
      const next = new Date(created.getTime() + 1)
      const d = device(created.toISOString(), dayOf(created))
      d.add(newHabit('Read', { state: 'tracking' }, d.ctx))
      d.go(next.toISOString(), dayOf(next))
      d.add(mark(d.view.marks, 'h', d.ctx.day, 'done', d.ctx))
      const v = d.view
      const h: Habit = habitOf(v)
      expect(h.since, zone).toBe('2026-12-22')
      expect(stats(v.marks, h, h.since, '2026-12-23'), zone).toEqual({ days: 2, done: 1, partial: 0, missed: 0, unmarked: 1 })
      expect(checkin(v, '2026-12-23').marked.map((x) => x.id), zone).toEqual(['h'])
      expect(checkin(v, '2026-12-22').toMark.map((x) => x.id), zone).toEqual(['h'])
    })
  }
})
