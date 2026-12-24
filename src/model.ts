// Pure logic only: no storage, no DOM, no clock.

export type Status = 'done' | 'partial' | 'missed'

/**
 * A habit's status (its category), such as Tracking or Queue. Only Tracking habits are in the
 * daily check-in. The built-in ones come first; more are added in Settings, as 'category' entries.
 * The order sets each one's colour.
 */
export type Category = { id: string; name: string; color: number } // color: index into the palette
export const BUILT_IN: readonly Category[] = [
  { id: 'tracking', name: 'Tracking', color: 0 },
  { id: 'queue', name: 'Queue', color: 1 },
  { id: 'acquired', name: 'Acquired', color: 2 },
  { id: 'dropped', name: 'Dropped', color: 3 },
]
export const PALETTE_SIZE = 32
export type HabitState = string // a Category id

/** What a habit says about itself. Each field is edited on its own; '' clears a text field. */
export type Details = {
  name?: string
  state?: HabitState
  success?: string // what counts as done
  partial?: string // what counts as partial; none means no partial button
  notes?: string
  schedule?: Schedule // which days it's due; changes apply from the day they're made
}

/**
 * Which days a habit is due, as text so old versions and backups carry it untouched:
 * 'daily', 'weekdays', 'days:1,3,5' (1 = Monday ... 7 = Sunday), or 'every:3' (counted from the
 * day it was set). Anything else is from a newer version and is ignored.
 */
export type Schedule = string
const SCHEDULE = /^(daily|weekdays|days:[1-7](,[1-7])*|every:[1-9]\d{0,2})$/
export const isSchedule = (x: unknown): x is Schedule => typeof x === 'string' && SCHEDULE.test(x)

type Base = {
  v: 1
  id: string // random UUID, so two devices can never collide
  at: string // ISO timestamp; the latest entry wins
  habitId: string
}

/**
 * The whole database is an append-only list of these.
 * `day` is the user's calendar day when it happened, kept as text like marks' days, so a later
 * time zone never moves it. Entries from before it was recorded work it out from `at`.
 */
export type Entry =
  | (Base & { kind: 'habit'; name: string; day?: string })
  | (Base & { kind: 'mark'; day: string; status: Status | null }) // null = cleared
  | (Base & { kind: 'set'; day?: string } & Details) // only the fields that changed
  | (Base & { kind: 'delete' }) // the habit is hidden for good; its entries stay
  | (Omit<Base, 'habitId'> & { kind: 'category'; categoryId: string; name: string; color?: number }) // a new status, or a new name

export type Habit = Omit<Details, 'name' | 'state' | 'schedule'> & {
  id: string
  name: string
  state: HabitState
  schedule: Schedule
  schedules: { day: string; schedule: Schedule }[] // each change from its day on, oldest first; none = daily
  since: string // the day it was created
  history: { day: string; state: HabitState }[] // the status from each day on, oldest first
}

export type View = {
  categories: Category[]
  habits: Habit[]
  marks: Map<string, Status> // key: markKey(habitId, day). No key = not tracked, which is not "missed".
}

export const markKey = (habitId: string, day: string) => `${habitId}|${day}`

/** An entry's real instant (an imported time may carry any offset); an unreadable one sorts first. */
const instant = (e: Entry) => Date.parse(e.at) || 0
const byId = (a: Entry, b: Entry) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)

/** Sorts by time, then id, the same on every device. Each time is read once, not on every comparison. */
function sortByTime(entries: Entry[]): Entry[] {
  return entries
    .map((e) => ({ e, t: instant(e) }))
    .sort((a, b) => a.t - b.t || byId(a.e, b.e))
    .map((x) => x.e)
}

const knownIds = new WeakMap<Entry[], Set<string>>() // the ids in a merged list, kept for the next merge

/**
 * Union by id, sorted by time. Running it twice changes nothing, which is what makes sync and import
 * safe. When `current` came from merge() it is known to be sorted, so new taps, which are newer
 * than everything, are added at the end without sorting the rest again.
 */
export function merge(current: Entry[], incoming: Entry[]): Entry[] {
  if (!knownIds.has(current) && current.length > 1) {
    // Not from merge(), so not known to be sorted or free of repeats: start over from scratch.
    const first = new Map<string, Entry>()
    for (const e of current) if (!first.has(e.id)) first.set(e.id, e)
    current = sortByTime([...first.values()])
    knownIds.set(current, new Set(first.keys()))
  }
  const ids = knownIds.get(current) ?? new Set(current.map((e) => e.id))
  const fresh = new Map<string, Entry>()
  for (const e of incoming) if (!ids.has(e.id) && !fresh.has(e.id)) fresh.set(e.id, e)
  let result: Entry[]
  if (!fresh.size) result = current
  else {
    const added = sortByTime([...fresh.values()])
    const last = current.at(-1)
    const first = added[0]!
    const after = !last || instant(first) > instant(last) || (instant(first) === instant(last) && first.id > last.id)
    result = after ? current.concat(added) : sortByTime(current.concat(added))
  }
  if (result !== current || !knownIds.has(result)) {
    const all = new Set(ids)
    for (const id of fresh.keys()) all.add(id)
    knownIds.set(result, all)
  }
  return result
}

const STATUSES: readonly unknown[] = [null, 'done', 'partial', 'missed']
/** The day an entry happened on: recorded, or for older entries worked out in this device's time zone. */
const dayOfEntry = (e: { day?: string; at: string }) => e.day ?? dayOf(new Date(e.at))
const TEXT_FIELDS = ['name', 'success', 'partial', 'notes'] as const

/** Records a status from `day` on; a second change on the same day replaces the first. */
function setState(habit: Habit, state: HabitState, day: string) {
  habit.state = state
  const last = habit.history.at(-1)
  if (last?.day === day) last.state = state
  else habit.history.push({ day, state })
}

/** Records a schedule from `day` on; a second change on the same day replaces the first. */
function setSchedule(habit: Habit, schedule: Schedule, day: string) {
  habit.schedule = schedule
  const last = habit.schedules.at(-1)
  if (last?.day === day) last.schedule = schedule
  else habit.schedules.push({ day, schedule })
}

/** Monday 1 ... Sunday 7, from the day's text alone. */
function weekday(day: string): number {
  const [y, m, d] = day.split('-').map(Number) as [number, number, number]
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay() || 7
}

/** Whole days from one calendar day to another. */
export function daysBetween(from: string, to: string): number {
  const utc = (day: string) => {
    const [y, m, d] = day.split('-').map(Number) as [number, number, number]
    return Date.UTC(y, m - 1, d)
  }
  return Math.round((utc(to) - utc(from)) / 86_400_000)
}

/** Whether the habit is due on a day, by the schedule it had then. Its status doesn't matter here. */
export function isDue(habit: Habit, day: string): boolean {
  let current = { day: habit.since, schedule: 'daily' }
  for (const s of habit.schedules) if (s.day <= day) current = s
  const [kind, arg = ''] = current.schedule.split(':')
  if (kind === 'weekdays') return weekday(day) <= 5
  if (kind === 'days') return arg.split(',').map(Number).includes(weekday(day))
  if (kind === 'every') return daysBetween(current.day, day) % Number(arg) === 0
  return true
}

const DAY_NAMES = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
/** A schedule in words: "Every day", "Weekdays", "Mon, Wed, Fri", "Every 3 days". */
export function describeSchedule(schedule: Schedule): string {
  const [kind, arg = ''] = schedule.split(':')
  if (kind === 'weekdays') return 'Weekdays'
  if (kind === 'days') return arg.split(',').map((n) => DAY_NAMES[Number(n) - 1]).join(', ')
  if (kind === 'every') return `Every ${arg} days`
  return 'Every day'
}

export type ScheduleKind = 'daily' | 'weekdays' | 'days' | 'every'
export const scheduleKind = (s: Schedule): ScheduleKind => {
  const kind = s.split(':')[0]
  return kind === 'weekdays' || kind === 'days' || kind === 'every' ? kind : 'daily'
}

/** Picking another kind: chosen days start with today's weekday, every-N with 2; the current one stays. */
export function switchSchedule(current: Schedule, kind: ScheduleKind, today: string): Schedule {
  if (scheduleKind(current) === kind) return current
  if (kind === 'days') return `days:${weekday(today)}`
  if (kind === 'every') return 'every:2'
  return kind
}

/** Turns one weekday (1 = Monday) on or off. The last day left can't be turned off. */
export function toggleDay(schedule: Schedule, n: number): Schedule {
  const days = new Set(schedule.split(':')[1]?.split(',').map(Number) ?? [])
  if (days.has(n)) days.delete(n)
  else days.add(n)
  return days.size ? `days:${[...days].sort().join(',')}` : schedule
}

/** Every n days, for a whole n from 1 (every day) to 365; null otherwise. */
export const everyN = (n: number): Schedule | null =>
  Number.isInteger(n) && n >= 1 && n <= 365 ? (n === 1 ? 'daily' : `every:${n}`) : null

/** The status a habit had on a day: the last change made on or before it. */
export function stateOn(habit: Habit, day: string): HabitState {
  let state = habit.history[0]?.state ?? habit.state
  for (const h of habit.history) if (h.day <= day) state = h.state
  return state
}

/**
 * Derives what the screen shows from the full history. Expects entries sorted by merge().
 * Entries written by a newer version (unknown kind or status) are skipped here but kept in the history.
 */
export function project(entries: Entry[]): View {
  const categories = new Map(BUILT_IN.map((c) => [c.id, { ...c }]))
  const deleted = new Set<string>()
  const sameAs = new Map<string, string>() // a status id → the earlier status with the same name
  const habits = new Map<string, Habit>()
  const marks = new Map<string, Status>()
  for (const e of entries) {
    if (e.kind === 'category') {
      // Two devices can add the same name offline: the later one becomes the earlier one.
      const id = sameAs.get(e.categoryId) ?? e.categoryId
      const twin = [...categories.values()].find((c) => c.id !== id && c.name.toLowerCase() === e.name.toLowerCase())
      if (twin && !categories.has(id)) {
        sameAs.set(e.categoryId, twin.id)
        continue
      }
      // A rename keeps its place and colour. Older entries without a colour take their position.
      const known = categories.get(id)
      const color = known?.color ?? (typeof e.color === 'number' ? e.color : categories.size) % PALETTE_SIZE
      categories.set(id, { id, name: e.name, color })
    } else if (e.kind === 'habit') {
      const known = habits.get(e.habitId)
      const day = dayOfEntry(e)
      if (known) known.name = e.name
      // Habits from before states existed were all in the daily check-in.
      else
        habits.set(e.habitId, {
          id: e.habitId, name: e.name, state: 'tracking', schedule: 'daily', schedules: [], since: day, history: [{ day, state: 'tracking' }],
        })
    } else if (e.kind === 'set') {
      const h = habits.get(e.habitId)
      if (!h) continue
      for (const f of TEXT_FIELDS) if (typeof e[f] === 'string') h[f] = e[f]
      const state = typeof e.state === 'string' ? (sameAs.get(e.state) ?? e.state) : undefined
      if (state && categories.has(state)) setState(h, state, dayOfEntry(e))
      if (isSchedule(e.schedule)) setSchedule(h, e.schedule, dayOfEntry(e))
    } else if (e.kind === 'delete') {
      deleted.add(e.habitId) // final, whatever arrives later from a device that hadn't heard yet
    } else if (e.kind === 'mark' && STATUSES.includes(e.status)) {
      if (e.status === null) marks.delete(markKey(e.habitId, e.day))
      else marks.set(markKey(e.habitId, e.day), e.status)
    }
  }
  // A mark can be on a day before the habit was created where it was created (made after
  // flying west, say). It still counts: the habit's history starts at its earliest mark.
  for (const key of marks.keys()) {
    const [habitId, day] = key.split('|') as [string, string]
    const h = habits.get(habitId)
    if (h && day < h.since) h.since = day
  }
  return { categories: [...categories.values()], habits: [...habits.values()].filter((h) => !deleted.has(h.id)), marks }
}

/** Moves a calendar day by n days. Works on the text alone, so time zones and clock changes don't matter. */
export function addDays(day: string, n: number): string {
  const [y, m, d] = day.split('-').map(Number) as [number, number, number]
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10)
}

export type Stats = { days: number; done: number; partial: number; missed: number; unmarked: number }

/**
 * Counts the days from `from` to `to`, both included, on which the habit was tracked or marked.
 * A tracked day without a mark is unmarked, not missed. Days in another status don't count.
 */
export function stats(marks: Map<string, Status>, habit: Habit, from: string, to: string): Stats {
  const s: Stats = { days: 0, done: 0, partial: 0, missed: 0, unmarked: 0 }
  for (let day = from; day <= to; day = addDays(day, 1)) {
    const mark = marks.get(markKey(habit.id, day))
    if (!mark && (stateOn(habit, day) !== 'tracking' || !isDue(habit, day))) continue
    s.days++
    s[mark ?? 'unmarked']++
  }
  return s
}

/**
 * Today's check-in: the Tracking habits due that day, split into not yet marked and marked, in
 * the same order. Tracking habits with a day off are resting.
 */
export function checkin(view: View, day: string) {
  const tracking = view.habits.filter((h) => stateOn(h, day) === 'tracking') // as of that day, like the calendar
  const tracked = tracking.filter((h) => isDue(h, day))
  const isMarked = (h: Habit) => view.marks.has(markKey(h.id, day))
  return {
    tracked,
    resting: tracking.filter((h) => !isDue(h, day)),
    toMark: tracked.filter((h) => !isMarked(h)),
    marked: tracked.filter(isMarked),
  }
}

/**
 * How today went, once every Tracking habit is marked: 'perfect' (all done), 'covered' (nothing
 * missed) or 'marked' (some missed). Null while something is left, or when nothing is tracked.
 */
export function dayResult(view: View, day: string): 'marked' | 'covered' | 'perfect' | null {
  const { tracked, toMark } = checkin(view, day)
  if (!tracked.length || toMark.length) return null
  const marks = tracked.map((h) => view.marks.get(markKey(h.id, day)))
  return marks.includes('missed') ? 'marked' : marks.includes('partial') ? 'covered' : 'perfect'
}

/** The habits in one status, or all of them. */
export const filterHabits = (habits: Habit[], filter: HabitState | 'all') =>
  filter === 'all' ? habits : habits.filter((h) => h.state === filter)

export type DayKind = Status | 'unmarked' | 'rest' | 'before' | 'upcoming' | 'status'
export type CalendarDay = { day: string; n: number; kind: DayKind; state: HabitState }

/**
 * One month of a habit's calendar ("2026-12"). Each day is its mark; or, without one, unmarked
 * when the habit was being tracked, or its status (Queue, Acquired, ...) when it wasn't.
 */
export function calendarMonth(habit: Habit, marks: Map<string, Status>, month: string, today: string) {
  const [y, m] = month.split('-').map(Number) as [number, number]
  const length = new Date(Date.UTC(y, m, 0)).getUTCDate()
  const days: CalendarDay[] = Array.from({ length }, (_, i) => {
    const day = addDays(`${month}-01`, i)
    const mark = marks.get(markKey(habit.id, day))
    const state = stateOn(habit, day)
    const kind: DayKind =
      day > today ? 'upcoming'
      : day < habit.since ? 'before'
      : (mark ?? (state !== 'tracking' ? 'status' : isDue(habit, day) ? 'unmarked' : 'rest'))
    return { day, n: i + 1, kind, state }
  })
  return {
    days,
    offset: (new Date(Date.UTC(y, m - 1, 1)).getUTCDay() + 6) % 7, // Monday first
    canGoBack: month > habit.since.slice(0, 7),
    canGoForward: month < today.slice(0, 7),
  }
}

/** The month n months after "2026-12". */
export function shiftMonth(month: string, n: number): string {
  const [y, m] = month.split('-').map(Number) as [number, number]
  return new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7)
}

/**
 * What an edit of a text field saves: the trimmed text, or null when there is nothing to save
 * (unchanged, or emptied when the field can't be empty).
 */
export function cleanEdit(old: string | undefined, typed: string, required = false): string | null {
  const v = typed.trim()
  return v === (old ?? '') || (required && !v) ? null : v
}

/** The user's local calendar day, as plain text such as "2026-12-23". */
export function dayOf(date: Date): string {
  const p = (n: number) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())}`
}

export type State = { entries: Entry[]; day: string; error: string | null }

export type Msg =
  | { type: 'entriesAdded'; entries: Entry[] }
  | { type: 'dayChanged'; day: string }
  | { type: 'failed'; error: string }

export function update(state: State, msg: Msg): State {
  switch (msg.type) {
    case 'entriesAdded':
      return { ...state, entries: merge(state.entries, msg.entries), error: null }
    case 'dayChanged':
      return state.day === msg.day ? state : { ...state, day: msg.day }
    case 'failed':
      return { ...state, error: msg.error }
    default:
      return msg satisfies never
  }
}

const isText = (x: unknown): x is string => typeof x === 'string'

/**
 * Whether something is an entry this app can keep: every entry needs v, id, a readable time and a
 * kind, and the kinds this version knows must have their fields. Unknown kinds and statuses pass,
 * so entries from a newer version are kept. Used for imports and for everything sync brings in.
 */
export function isEntry(e: any): e is Entry {
  return !!(
    e && e.v === 1 && isText(e.id) && isText(e.at) && !Number.isNaN(Date.parse(e.at)) && isText(e.kind) &&
    (!['habit', 'mark', 'set', 'delete'].includes(e.kind) || isText(e.habitId)) &&
    (e.kind !== 'category' || (isText(e.categoryId) && isText(e.name))) &&
    (e.day === undefined || isText(e.day)) &&
    (e.kind !== 'habit' || isText(e.name)) &&
    (e.kind !== 'mark' || (isText(e.day) && (e.status === null || isText(e.status)))) &&
    (e.kind !== 'set' || ['state', 'schedule', ...TEXT_FIELDS].every((f) => e[f] === undefined || isText(e[f])))
  )
}

/** Checks an import file. Throws instead of letting broken data into the history. */
export function parseBackup(text: string): Entry[] {
  const data: unknown = JSON.parse(text)
  if (!Array.isArray(data)) throw new Error('not a habit tracker backup')
  if (!data.every(isEntry)) throw new Error('contains a broken entry')
  return data
}
