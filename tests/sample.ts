import type { Entry, Status } from '../src/model'

/**
 * The default test database: six habits, one or more in each state, with eight weeks of varied history, up to the tests'
 * fixed "today", Wednesday 2026-12-23 (Tokyo time).
 *
 * One line per week, Monday to Sunday, starting Monday 2026-10-26.
 * d = done, p = partial, m = missed, . = unmarked, space = the habit didn't exist yet.
 */
const HISTORY: Record<string, { name: string; weeks: string[] }> = {
  read: {
    name: 'Read', // daily, mostly done, today already done
    weeks: ['ddpdd.d', 'dddmddp', 'dd.dddd', 'pddddmd', 'ddddddd', 'dpdd.dd', 'dddmmdd', 'ddpdddd', 'ddd'],
  },
  run: {
    name: 'Run', // only Monday, Wednesday, Friday; the rest unmarked
    weeks: ['d.d.d..', 'd.m.d..', 'd.d.p..', 'm.d.d..', 'd.d.d.d', 'd.d.m..', 'd.d.d..', 'p.d.d..', 'd..'],
  },
  sugar: {
    name: 'No sugar', // a rough start, then steady
    weeks: ['       ', '       ', '       ', 'mmpmdmm', 'mpddmdd', 'ddpdddd', 'dddddpd', 'dddmddd', 'dd.'],
  },
  meditate: {
    name: 'Meditation', // renamed to "Meditate" below
    weeks: ['       ', '       ', '       ', '       ', '       ', ' dd.pd.', 'dpddd.d', 'ddmdddd', 'pd.'],
  },
  journal: {
    name: 'Journal', // new: started last Friday
    weeks: ['       ', '       ', '       ', '       ', '       ', '       ', '       ', '    dd.', 'dm.'],
  },
}

const FIRST_MONDAY = Date.UTC(2026, 9, 26) // 2026-10-26
const STATUS: Record<string, Status> = { d: 'done', p: 'partial', m: 'missed' }

const dayText = (i: number) => new Date(FIRST_MONDAY + i * 86_400_000).toISOString().slice(0, 10)
/** 02:00 UTC is 11:00 in Tokyo: the same calendar day, and before the tests' "now" today. */
const at = (day: string, hour = 2) => `${day}T${String(hour).padStart(2, '0')}:00:00.000Z`

function build(): Entry[] {
  const entries: Entry[] = []
  for (const [habitId, { name, weeks }] of Object.entries(HISTORY)) {
    const days = [...weeks.join('')]
    const first = days.findIndex((c) => c !== ' ')
    entries.push({ v: 1, id: `${habitId}-created`, at: at(dayText(first), 1), kind: 'habit', habitId, name })
    days.forEach((c, i) => {
      const status = STATUS[c]
      if (status) entries.push({ v: 1, id: `${habitId}-${dayText(i)}`, at: at(dayText(i)), kind: 'mark', habitId, day: dayText(i), status })
    })
  }
  // Later corrections, so the history has more than one entry per day. The latest entry wins.
  entries.push(
    { v: 1, id: 'meditate-renamed', at: at('2026-12-10', 9), kind: 'habit', habitId: 'meditate', name: 'Meditate' },
    { v: 1, id: 'journal-2026-12-22-fixed', at: at('2026-12-22', 9), kind: 'mark', habitId: 'journal', day: '2026-12-22', status: 'done' },
    { v: 1, id: 'journal-2026-12-20-cleared', at: at('2026-12-20', 9), kind: 'mark', habitId: 'journal', day: '2026-12-20', status: null },
  )
  // States and details. Read and Run have no state entry: from before states, so they count as Tracking.
  const set = (habitId: string, day: string, fields: Omit<Extract<Entry, { kind: 'set' }>, 'v' | 'id' | 'at' | 'habitId' | 'kind'>, n = 1) =>
    entries.push({ v: 1, id: `${habitId}-set-${day}-${n}`, at: at(day, 10 + n), kind: 'set', habitId, ...fields })
  set('read', '2026-11-01', { success: '20 pages', partial: 'A few pages', notes: 'Paper books count, audiobooks don’t.' })
  set('run', '2026-11-01', { success: '5 km' }) // no partial criteria: no partial button
  set('sugar', '2026-11-16', { state: 'tracking', success: 'No sweets or sugary drinks', partial: 'One small exception' })
  set('sugar', '2026-12-21', { state: 'acquired' }) // stopped tracking: it's a habit now
  set('meditate', '2026-12-01', { state: 'tracking', success: '10 minutes', partial: '2 minutes' })
  set('meditate', '2026-12-21', { state: 'dropped', notes: 'Not for me right now.' })
  set('journal', '2026-12-18', { state: 'tracking', success: 'One page' })
  set('journal', '2026-12-19', { success: 'Three lines' }, 2) // changed its mind
  entries.push({ v: 1, id: 'stretch-created', at: at('2026-12-22', 12), kind: 'habit', habitId: 'stretch', name: 'Stretch' })
  set('stretch', '2026-12-22', { state: 'queue', notes: 'Start after the holidays.' }, 3)
  return entries
}

export const SAMPLE: Entry[] = build()
