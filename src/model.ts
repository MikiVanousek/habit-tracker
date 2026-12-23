// Pure logic only: no storage, no DOM, no clock.

export type Status = 'done' | 'partial' | 'missed'

/**
 * A habit's status (its category), such as Tracking or Queue. Only Tracking habits are in the
 * daily check-in. The built-in ones come first; more are added in Settings, as 'category' entries.
 * The order sets each one's colour.
 */
export type Category = { id: string; name: string }
export const BUILT_IN: readonly Category[] = [
  { id: 'tracking', name: 'Tracking' },
  { id: 'queue', name: 'Queue' },
  { id: 'acquired', name: 'Acquired' },
  { id: 'dropped', name: 'Dropped' },
]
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

/** The whole database is an append-only list of these. */
export type Entry =
  | (Base & { kind: 'habit'; name: string })
  | (Base & { kind: 'mark'; day: string; status: Status | null }) // null = cleared
  | (Base & { kind: 'set' } & Details) // only the fields that changed
  | (Omit<Base, 'habitId'> & { kind: 'category'; categoryId: string; name: string }) // a new status, or a new name

export type Habit = Omit<Details, 'name' | 'state'> & {
  id: string
  name: string
  state: HabitState
  created: string // timestamp of its first entry
  history: { day: string; state: HabitState }[] // the status from each day on, oldest first
}

export type View = {
  categories: Category[]
  habits: Habit[]
  marks: Map<string, Status> // key: markKey(habitId, day). No key = not tracked, which is not "missed".
}

export const markKey = (habitId: string, day: string) => `${habitId}|${day}`

const byTime = (a: Entry, b: Entry) =>
  a.at < b.at ? -1 : a.at > b.at ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0

/** Union by id. Running it twice changes nothing, which is what makes sync and import safe. */
export function merge(current: Entry[], incoming: Entry[]): Entry[] {
  const byId = new Map(current.map((e) => [e.id, e]))
  for (const e of incoming) if (!byId.has(e.id)) byId.set(e.id, e)
  return [...byId.values()].sort(byTime)
}

const STATUSES: readonly unknown[] = [null, 'done', 'partial', 'missed']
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
  const habits = new Map<string, Habit>()
  const marks = new Map<string, Status>()
  for (const e of entries) {
    if (e.kind === 'category') {
      categories.set(e.categoryId, { id: e.categoryId, name: e.name }) // a rename keeps its place
    } else if (e.kind === 'habit') {
      const known = habits.get(e.habitId)
      if (known) known.name = e.name
      // Habits from before states existed were all in the daily check-in.
      else habits.set(e.habitId, { id: e.habitId, name: e.name, state: 'tracking', created: e.at, history: [{ day: dayOf(new Date(e.at)), state: 'tracking' }] })
    } else if (e.kind === 'set') {
      const h = habits.get(e.habitId)
      if (!h) continue
      for (const f of TEXT_FIELDS) if (typeof e[f] === 'string') h[f] = e[f]
      if (typeof e.state === 'string' && categories.has(e.state)) setState(h, e.state, dayOf(new Date(e.at)))
    } else if (e.kind === 'mark' && STATUSES.includes(e.status)) {
      if (e.status === null) marks.delete(markKey(e.habitId, e.day))
      else marks.set(markKey(e.habitId, e.day), e.status)
    }
  }
  return { categories: [...categories.values()], habits: [...habits.values()], marks }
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
      e && e.v === 1 && isText(e.id) && isText(e.at) && isText(e.kind) &&
      (!['habit', 'mark', 'set'].includes(e.kind) || isText(e.habitId)) &&
      (e.kind !== 'category' || (isText(e.categoryId) && isText(e.name))) &&
      (e.kind !== 'habit' || isText(e.name)) &&
      (e.kind !== 'mark' || (isText(e.day) && (e.status === null || isText(e.status)))) &&
      (e.kind !== 'set' || ['state', ...TEXT_FIELDS].every((f) => e[f] === undefined || isText(e[f])))
    if (!ok) throw new Error('contains a broken entry')
  }
  return data
}
