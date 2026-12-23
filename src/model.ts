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
}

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

export type Habit = Omit<Details, 'name' | 'state'> & {
  id: string
  name: string
  state: HabitState
  since: string // the day it was created
  history: { day: string; state: HabitState }[] // the status from each day on, oldest first
}

export type View = {
  categories: Category[]
  habits: Habit[]
  marks: Map<string, Status> // key: markKey(habitId, day). No key = not tracked, which is not "missed".
}

export const markKey = (habitId: string, day: string) => `${habitId}|${day}`

/** By the real instant (an imported time may carry any offset), then by id, the same on every device. */
const instant = (e: Entry) => Date.parse(e.at) || 0 // an unreadable time sorts first, the same everywhere
const byTime = (a: Entry, b: Entry) => {
  const t = instant(a) - instant(b)
  return t ? t : a.id < b.id ? -1 : a.id > b.id ? 1 : 0
}

/** Union by id. Running it twice changes nothing, which is what makes sync and import safe. */
export function merge(current: Entry[], incoming: Entry[]): Entry[] {
  const byId = new Map(current.map((e) => [e.id, e]))
  for (const e of incoming) if (!byId.has(e.id)) byId.set(e.id, e)
  return [...byId.values()].sort(byTime)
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
      else habits.set(e.habitId, { id: e.habitId, name: e.name, state: 'tracking', since: day, history: [{ day, state: 'tracking' }] })
    } else if (e.kind === 'set') {
      const h = habits.get(e.habitId)
      if (!h) continue
      for (const f of TEXT_FIELDS) if (typeof e[f] === 'string') h[f] = e[f]
      const state = typeof e.state === 'string' ? (sameAs.get(e.state) ?? e.state) : undefined
      if (state && categories.has(state)) setState(h, state, dayOfEntry(e))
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
    if (!mark && stateOn(habit, day) !== 'tracking') continue
    s.days++
    s[mark ?? 'unmarked']++
  }
  return s
}

/** Today's check-in: the Tracking habits, split into not yet marked and marked, in the same order. */
export function checkin(view: View, day: string) {
  const tracked = view.habits.filter((h) => stateOn(h, day) === 'tracking') // as of that day, like the calendar
  const isMarked = (h: Habit) => view.marks.has(markKey(h.id, day))
  return { tracked, toMark: tracked.filter((h) => !isMarked(h)), marked: tracked.filter(isMarked) }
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

export type DayKind = Status | 'unmarked' | 'before' | 'upcoming' | 'status'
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
      day > today ? 'upcoming' : day < habit.since ? 'before' : (mark ?? (state === 'tracking' ? 'unmarked' : 'status'))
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
 * Checks an import file. Throws instead of letting broken data into the history.
 * Entries from a newer version are accepted and kept: every entry needs v, id, at and kind,
 * and the kinds this version knows must have theirs. Unknown kinds and statuses pass through.
 */
export function parseBackup(text: string): Entry[] {
  const data: unknown = JSON.parse(text)
  if (!Array.isArray(data)) throw new Error('not a habit tracker backup')
  for (const e of data) {
    const ok =
      e && e.v === 1 && isText(e.id) && isText(e.at) && !Number.isNaN(Date.parse(e.at)) && isText(e.kind) &&
      (!['habit', 'mark', 'set', 'delete'].includes(e.kind) || isText(e.habitId)) &&
      (e.kind !== 'category' || (isText(e.categoryId) && isText(e.name))) &&
      (e.day === undefined || isText(e.day)) &&
      (e.kind !== 'habit' || isText(e.name)) &&
      (e.kind !== 'mark' || (isText(e.day) && (e.status === null || isText(e.status)))) &&
      (e.kind !== 'set' || ['state', ...TEXT_FIELDS].every((f) => e[f] === undefined || isText(e[f])))
    if (!ok) throw new Error('contains a broken entry')
  }
  return data
}
