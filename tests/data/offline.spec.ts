import { expect, test } from '@playwright/test'
import { editHabit, mark, newHabit, newStatus, stamper } from '../../src/actions'
import type { Context } from '../../src/actions'
import { addDays, calendarMonth, checkin, markKey, merge, project, stats } from '../../src/model'
import type { Entry } from '../../src/model'

// Stories of devices that can't reach each other for days, then sync. Sync is simulated: each
// device keeps its own history, and syncing hands entries over through merge(), as the cloud will.

function device(name: string) {
  let n = 0
  let now = Date.parse('2026-12-01T09:00:00.000Z')
  let day = '2026-12-01'
  let entries: Entry[] = []
  const stamp = stamper({ now: () => now, uuid: () => `${name}-${++n}` })
  const ctx = (): Context => ({ stamp: () => stamp(entries), newId: () => `${name}-habit-${++n}`, day })
  return {
    get entries() { return entries },
    get view() { return project(entries) },
    get ctx() { return ctx() },
    /** Move this device to a later day (each device's own clock). */
    goTo(d: string, hour = 9) {
      day = d
      now = Date.parse(`${d}T${String(hour).padStart(2, '0')}:00:00.000Z`)
    },
    add(e: Entry | Entry[] | null) { entries = merge(entries, e ? ([] as Entry[]).concat(e) : []) },
    receive(from: { entries: Entry[] }) { entries = merge(entries, from.entries) },
  }
}
type Device = ReturnType<typeof device>
const sync = (...ds: Device[]) => {
  for (const a of ds) for (const b of ds) a.receive(b)
}
const habitNamed = (d: Device, name: string) => d.view.habits.find((h) => h.name === name)!

/** Phone and laptop share Read, then lose touch for days 2–6 of December. */
function apart() {
  const phone = device('phone')
  const laptop = device('laptop')
  phone.add(newHabit('Read', { state: 'tracking' }, phone.ctx))
  sync(phone, laptop)
  return { phone, laptop, id: phone.view.habits[0]!.id }
}

test('renamed on one device while marked for days on another: one habit, new name, every mark', () => {
  const { phone, laptop, id } = apart()
  laptop.goTo('2026-12-02')
  laptop.add(editHabit(id, { name: 'Read books' }, laptop.ctx))
  for (let i = 2; i <= 6; i++) {
    const day = `2026-12-0${i}`
    phone.goTo(day, 20)
    phone.add(mark(phone.view.marks, id, day, 'done', phone.ctx))
  }
  expect(habitNamed(phone, 'Read')).toBeDefined() // the phone still shows the old name while apart

  sync(phone, laptop)
  for (const d of [phone, laptop]) {
    expect(d.view.habits.map((h) => h.name)).toEqual(['Read books'])
    for (let i = 2; i <= 6; i++) expect(d.view.marks.get(markKey(id, `2026-12-0${i}`))).toBe('done')
    expect(stats(d.view.marks, d.view.habits[0]!, '2026-12-01', '2026-12-06')).toMatchObject({ days: 6, done: 5, unmarked: 1 })
  }
})

test('both renamed it while apart: the later rename wins everywhere, marks untouched', () => {
  const { phone, laptop, id } = apart()
  laptop.goTo('2026-12-02')
  laptop.add(editHabit(id, { name: 'Read books' }, laptop.ctx))
  phone.goTo('2026-12-04')
  phone.add(editHabit(id, { name: 'Reading' }, phone.ctx))
  phone.add(mark(phone.view.marks, id, '2026-12-04', 'partial', phone.ctx))
  sync(laptop, phone)
  for (const d of [phone, laptop]) {
    expect(d.view.habits.map((h) => h.name)).toEqual(['Reading'])
    expect(d.view.marks.get(markKey(id, '2026-12-04'))).toBe('partial')
  }
})

test('dropped on one device while still marked on another: marks are kept and shown, status changes from that day', () => {
  const { phone, laptop, id } = apart()
  laptop.goTo('2026-12-03')
  laptop.add(editHabit(id, { state: 'dropped' }, laptop.ctx))
  for (let i = 2; i <= 6; i++) {
    phone.goTo(`2026-12-0${i}`, 20)
    phone.add(mark(phone.view.marks, id, `2026-12-0${i}`, i === 5 ? 'missed' : 'done', phone.ctx))
  }
  sync(phone, laptop)
  for (const d of [phone, laptop]) {
    const h = d.view.habits[0]!
    expect(h.state).toBe('dropped')
    expect(h.history.map((x) => x.day)).toEqual(['2026-12-01', '2026-12-03'])
    // Nothing the phone recorded is lost: marked days show their marks, even after it was dropped.
    const kinds = calendarMonth(h, d.view.marks, '2026-12', '2026-12-06').days.slice(0, 6).map((x) => x.kind)
    expect(kinds).toEqual(['unmarked', 'done', 'done', 'done', 'missed', 'done'])
    expect(stats(d.view.marks, h, '2026-12-01', '2026-12-06')).toMatchObject({ days: 6, done: 4, missed: 1, unmarked: 1 })
    // From now on it's no longer in the daily check-in.
    expect(checkin(d.view, '2026-12-07').tracked).toEqual([])
  }
})

test('a habit created on a device offline for a week arrives with all its history', () => {
  const { phone, laptop } = apart()
  phone.goTo('2026-12-02')
  phone.add(newHabit('Stretch', { state: 'tracking', success: '10 min' }, phone.ctx))
  const sid = habitNamed(phone, 'Stretch').id
  for (let day = '2026-12-02'; day <= '2026-12-08'; day = addDays(day, 1)) {
    phone.goTo(day, 21)
    phone.add(mark(phone.view.marks, sid, day, 'done', phone.ctx))
  }
  laptop.goTo('2026-12-09')
  expect(laptop.view.habits.map((h) => h.name)).toEqual(['Read'])
  sync(laptop, phone)
  const s = habitNamed(laptop, 'Stretch')
  expect(s).toMatchObject({ since: '2026-12-02', success: '10 min', state: 'tracking' })
  expect(stats(laptop.view.marks, s, s.since, '2026-12-08')).toMatchObject({ days: 7, done: 7 })
})

test('three devices, each offline for a different stretch, syncing pairwise: all end up the same', () => {
  const { phone, laptop, id } = apart()
  const tablet = device('tablet')
  tablet.receive(phone)
  phone.goTo('2026-12-02'); phone.add(mark(phone.view.marks, id, '2026-12-02', 'done', phone.ctx))
  tablet.goTo('2026-12-03'); tablet.add(newStatus('Someday', tablet.view.categories, tablet.ctx))
  laptop.goTo('2026-12-04'); laptop.add(editHabit(id, { notes: 'Before bed' }, laptop.ctx))
  tablet.goTo('2026-12-05'); tablet.add(editHabit(id, { state: tablet.view.categories.at(-1)!.id }, tablet.ctx))
  sync(phone, tablet) // laptop still away
  phone.goTo('2026-12-06'); phone.add(editHabit(id, { notes: 'After lunch' }, phone.ctx))
  sync(laptop, tablet) // phone away now
  sync(phone, laptop)
  sync(tablet, phone)
  const views = [phone, laptop, tablet].map((d) => d.view)
  for (const v of views) expect(v).toEqual(views[0])
  expect(views[0]!.habits[0]).toMatchObject({ name: 'Read', notes: 'After lunch' })
  expect(views[0]!.categories.find((c) => c.id === views[0]!.habits[0]!.state)?.name).toBe('Someday')
})

test('the same habit created on two devices while apart stays two habits (it can be renamed or dropped)', () => {
  // Unlike statuses, two habits may share a name on purpose, so they are not joined.
  const phone = device('phone')
  const laptop = device('laptop')
  phone.add(newHabit('Floss', { state: 'tracking' }, phone.ctx))
  laptop.add(newHabit('Floss', { state: 'tracking' }, laptop.ctx))
  sync(phone, laptop)
  expect(phone.view.habits.map((h) => h.name)).toEqual(['Floss', 'Floss'])
  expect(phone.view).toEqual(laptop.view)
})
