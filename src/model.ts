// Pure logic only: no storage, no DOM, no clock.

export type Status = 'done' | 'partial' | 'missed'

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

export type Habit = { id: string; name: string }

export type View = {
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

/** Derives what the screen shows from the full history. Expects entries sorted by merge(). */
export function project(entries: Entry[]): View {
  const habits = new Map<string, Habit>()
  const marks = new Map<string, Status>()
  for (const e of entries) {
    if (e.kind === 'habit') {
      habits.set(e.habitId, { id: e.habitId, name: e.name })
    } else if (e.status === null) {
      marks.delete(markKey(e.habitId, e.day))
    } else {
      marks.set(markKey(e.habitId, e.day), e.status)
    }
  }
  return { habits: [...habits.values()], marks }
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

/** Checks an import file. Throws instead of letting bad data into the history. */
export function parseBackup(text: string): Entry[] {
  const data: unknown = JSON.parse(text)
  if (!Array.isArray(data)) throw new Error('not a habit tracker backup')
  for (const e of data) {
    const ok =
      e && e.v === 1 && isText(e.id) && isText(e.at) && isText(e.habitId) &&
      ((e.kind === 'habit' && isText(e.name)) ||
        (e.kind === 'mark' && isText(e.day) && [null, 'done', 'partial', 'missed'].includes(e.status)))
    if (!ok) throw new Error('contains an entry this version does not understand')
  }
  return data
}
