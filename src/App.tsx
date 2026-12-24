import { useEffect, useMemo, useReducer, useRef, useState } from 'preact/hooks'
import type { JSX } from 'preact'
import { checkin, dayOf, dayResult, filterHabits, markKey, merge, project, update } from './model'
import type { Category, Details, Entry, Habit, HabitState, Status } from './model'
import * as act from './actions'
import { colorStyle } from './colors'
import { Detail } from './Detail'
import { NewHabit } from './NewHabit'
import { Settings } from './Settings'
import { useScreen } from './nav'
import type { Tab } from './nav'
import type { LocalStore } from './store'
import { readJoinLink } from './sync'
import { useSync } from './useSync'
import { JoinSync } from './SyncSettings'
import { useUpdate } from './pwa'
import { playFanfare, unlockSound } from './sound'

const CHOICES: { status: Status; icon: string; label: string }[] = [
  { status: 'done', icon: '✓', label: 'Done' },
  { status: 'partial', icon: '◐', label: 'Partial' },
  { status: 'missed', icon: '✗', label: 'Missed' },
]

export function App({ store, initial }: { store: LocalStore; initial: Entry[] }) {
  const [state, dispatch] = useReducer(update, undefined, () => ({
    entries: merge([], initial),
    day: dayOf(new Date()),
    error: null,
  }))
  const view = useMemo(() => project(state.entries), [state.entries])
  const { categories, habits, marks } = view
  const applyUpdate = useUpdate()

  // Save first, then show. It takes milliseconds, and nothing on screen is ever unsaved.
  const add = (entries: Entry[] | Entry | null) => {
    if (!entries) return
    entries = Array.isArray(entries) ? entries : [entries]
    return store.append(entries).then(
      () => (dispatch({ type: 'entriesAdded', entries }), sync.soon()),
      (err) => dispatch({ type: 'failed', error: `Not saved: ${err}` }),
    )
  }

  // Everything the user changes goes through ./actions, which builds the entries.
  const stamp = useRef(act.stamper({ now: Date.now, uuid: () => crypto.randomUUID() })).current
  const ctx: act.Context = { stamp: () => stamp(state.entries), newId: () => crypto.randomUUID(), day: state.day }
  const mark = (habit: Habit, tapped: Status) => add(act.mark(marks, habit.id, state.day, tapped, ctx))

  // Entries saved elsewhere (another tab, a sync) are read back in. merge() makes repeats harmless.
  const reload = () =>
    store.load().then(
      (entries) => dispatch({ type: 'entriesAdded', entries }),
      (err) => dispatch({ type: 'failed', error: `Could not read saved data: ${err}` }),
    )
  const sync = useSync(store, reload)
  useEffect(() => {
    const onVisible = () => document.visibilityState === 'visible' && reload()
    document.addEventListener('visibilitychange', onVisible)
    const stop = store.onChange(reload)
    return () => {
      stop()
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [store])

  // An installed app can stay open overnight, so re-check the date whenever it comes back.
  useEffect(() => {
    const check = () => dispatch({ type: 'dayChanged', day: dayOf(new Date()) })
    document.addEventListener('visibilitychange', check)
    const timer = setInterval(check, 60_000)
    return () => {
      document.removeEventListener('visibilitychange', check)
      clearInterval(timer)
    }
  }, [])

  const [joining, setJoining] = useState(() => readJoinLink(location.hash)) // opened from "Link for another device"
  const nav = useScreen()
  const { tab, openId, adding } = nav.screen
  const [filter, setFilter] = useState<Filter>('all') // kept while switching tabs
  const opened = habits.find((h) => h.id === openId)
  const change = (habitId: string, fields: Details) => add(act.editHabit(habitId, fields, ctx))
  const addHabit = (name: string, details: Details) => {
    add(act.newHabit(name, details, ctx))
    nav.back()
  }
  const addCategory = (name: string) => add(act.newStatus(name, categories, ctx))

  let page: JSX.Element
  if (opened) {
    page = (
      <Detail
        key={opened.id}
        categories={categories}
        habit={opened}
        marks={marks}
        today={state.day}
        onBack={nav.back}
        onChange={(fields) => change(opened.id, fields)}
        onDelete={() => {
          add(act.deleteHabit(opened.id, ctx))
          nav.back()
        }}
      />
    )
  } else if (adding) {
    // A new habit starts in the status being shown, or in Tracking when showing all.
    page = <NewHabit categories={categories} today={state.day} state={filter === 'all' ? 'tracking' : filter} onSave={addHabit} onBack={nav.back} />
  } else if (tab === 'tracking') {
    page = <Today {...checkin(view, state.day)} result={dayResult(view, state.day)} marks={marks} day={state.day} onMark={mark} onOpen={nav.openDetails} />
  } else if (tab === 'explore') {
    page = <Explore categories={categories} habits={habits} filter={filter} onFilter={setFilter} onOpen={nav.openDetails} onNew={nav.openNew} />
  } else {
    page = (
      <Settings
        categories={categories}
        entries={state.entries}
        onAddCategory={addCategory}
        onImport={add}
        onError={(error) => dispatch({ type: 'failed', error })}
        sync={sync}
      />
    )
  }

  return (
    <>
      <main>
        {applyUpdate && (
          <p class="banner">A new version is ready. <button type="button" onClick={applyUpdate}>Update</button></p>
        )}
        {state.error && <p class="banner error" role="alert">{state.error}</p>}
        {page}
        {joining && (
          <JoinSync
            onAnswer={(yes) => {
              history.replaceState(history.state, '', location.pathname + location.search) // the key leaves the address bar
              if (yes) sync.join(joining).catch((err) => dispatch({ type: 'failed', error: (err as Error).message }))
              setJoining(null)
            }}
          />
        )}
      </main>

      <nav role="tablist" aria-label="Views">
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-label={t.label}
            title={t.label}
            aria-selected={tab === t.id}
            onClick={() => nav.showTab(t.id)}
          >
            {t.icon}
          </button>
        ))}
      </nav>
    </>
  )
}

type Filter = HabitState | 'all'

/** Every habit, filtered by status with the chips at the top. New habits come from the + button. */
function Explore(p: {
  categories: Category[]
  habits: Habit[]
  filter: Filter
  onFilter(f: Filter): void
  onOpen(id: string): void
  onNew(): void
}) {
  const shown = filterHabits(p.habits, p.filter)
  const name = (id: string) => p.categories.find((c) => c.id === id)?.name ?? id
  return (
    <>
      <h1>Explore</h1>
      <div class="chips" role="group" aria-label="Show">
        <button type="button" aria-pressed={p.filter === 'all'} onClick={() => p.onFilter('all')}>All</button>
        {p.categories.map((c) => (
          <button key={c.id} type="button" style={colorStyle(p.categories, c.id)} aria-pressed={p.filter === c.id} onClick={() => p.onFilter(c.id)}>
            <span class="dot" />
            {c.name}
          </button>
        ))}
      </div>

      {shown.length === 0 ? (
        <p class="muted empty">
          {p.filter === 'all' ? 'No habits yet. Add one with +.' : `No ${name(p.filter).toLowerCase()} habits.`}
        </p>
      ) : (
        <ul class="list habits" aria-label="Habits">
          {shown.map((h) => (
            <li key={h.id} aria-label={h.name}>
              <button type="button" class="row" onClick={() => p.onOpen(h.id)}>
                <span>{h.name}</span>
                {p.filter === 'all' && <span class="tag" style={colorStyle(p.categories, h.state)}>{name(h.state)}</span>}
              </button>
            </li>
          ))}
        </ul>
      )}

      <button type="button" class="fab" aria-label="New habit" title="New habit" onClick={p.onNew}>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>
      </button>
    </>
  )
}

/** Simple line icons, drawn in the text colour. */
const icon = (d: string) => (
  <svg viewBox="0 0 24 24" aria-hidden="true"><path d={d} /></svg>
)
const TABS: { id: Tab; label: string; icon: JSX.Element }[] = [
  { id: 'tracking', label: 'Tracking', icon: icon('M4 12.5l5 5L20 6.5') },
  { id: 'explore', label: 'Explore', icon: icon('M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z') },
  {
    id: 'settings',
    label: 'Settings',
    icon: icon('M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z'),
  },
]

/** Today's check-in: unmarked habits on top, marked ones below, both in the same order. */
type Result = ReturnType<typeof dayResult>
const RESULT_TITLE = { marked: 'Done for today', covered: 'Nothing missed', perfect: 'Perfect day' } as const

/** Faint drawings behind a finished day: a moon, a sun, a flower. */
const RESULT_ICON = {
  marked: <path d="M20 14.5A8.5 8.5 0 1 1 9.5 4a7 7 0 0 0 10.5 10.5z" />,
  covered: (
    <>
      <circle cx="12" cy="12" r="4.5" />
      <path d="M12 2v2.5M12 19.5V22M2 12h2.5M19.5 12H22M4.9 4.9l1.8 1.8M17.3 17.3l1.8 1.8M4.9 19.1l1.8-1.8M17.3 6.7l1.8-1.8" />
    </>
  ),
  perfect: (
    <>
      {[0, 72, 144, 216, 288].map((a) => <ellipse key={a} cx="12" cy="5.6" rx="2.3" ry="3.1" transform={`rotate(${a} 12 9)`} />)}
      <circle cx="12" cy="9" r="1.9" />
      <path d="M12 13.2V22M12 18.5c0-2.2 1.8-3.8 4.2-3.8 0 2.2-1.8 3.8-4.2 3.8z" />
    </>
  ),
}

function Today(p: {
  result: Result
  tracked: Habit[]
  resting: Habit[]
  toMark: Habit[]
  marked: Habit[]
  marks: Map<string, Status>
  day: string
  onMark(h: Habit, s: Status): void
  onOpen(id: string): void
}) {
  // A habit moving between the lists (marked, or its mark cleared) folds away where it was while,
  // at the same time, it unfolds in the other list. Space lost above is gained below, so what
  // sits between them stays still. The fading copy is hidden from screen readers.
  const [moving, setMoving] = useState<ReadonlyMap<string, { from: 'top' | 'bottom'; height: number }>>(new Map())
  const isMarked = (h: Habit) => p.marked.includes(h)
  const top = p.tracked.filter((h) => moving.has(h.id) || !isMarked(h))
  const bottom = p.tracked.filter((h) => moving.has(h.id) || isMarked(h))
  const left = p.toMark.length

  const done = (id: string) =>
    setMoving((m) => {
      if (!m.has(id)) return m
      const next = new Map(m)
      next.delete(id)
      return next
    })
  const mark = (h: Habit, s: Status, e: Event) => {
    unlockSound()
    const clearing = p.marks.get(markKey(h.id, p.day)) === s
    if (isMarked(h) === clearing && !moving.has(h.id)) {
      const height = (e.currentTarget as HTMLElement).closest('li')?.offsetHeight ?? 60
      setMoving((m) => new Map(m).set(h.id, { from: isMarked(h) ? 'bottom' : 'top', height }))
      setTimeout(() => done(h.id), 300) // in case animationend never comes (it can be skipped)
    }
    p.onMark(h, s)
  }

  const title = new Date(`${p.day}T12:00`).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })
  const row = (list: 'top' | 'bottom') => (h: Habit) => {
    const current = p.marks.get(markKey(h.id, p.day))
    const move = moving.get(h.id)
    const leaving = move?.from === list
    // A marked habit is coloured in with its mark.
    const cls = [current, move && (leaving ? 'leaving' : 'arriving')].filter(Boolean).join(' ')
    return (
      <li
        key={h.id}
        role="group"
        aria-label={h.name}
        aria-hidden={leaving || undefined}
        class={cls || undefined}
        style={move && `--h: ${move.height}px`}
        onAnimationEnd={() => !leaving && done(h.id)}
      >
        <button type="button" class="name" onClick={() => p.onOpen(h.id)}>{h.name}</button>
        {CHOICES.map((c) =>
          c.status === 'partial' && !h.partial ? (
            <span key={c.status} /> // keeps the other buttons lined up
          ) : (
            <button
              key={c.status}
              type="button"
              class={c.status}
              aria-label={c.label}
              aria-pressed={current === c.status}
              onClick={(e) => mark(h, c.status, e)}
            >
              {c.icon}
            </button>
          ),
        )}
      </li>
    )
  }

  // A fanfare when the day becomes perfect by a tap; not when opening on a day that already is.
  const before = useRef(p.result)
  useEffect(() => {
    if (p.result === 'perfect' && before.current !== 'perfect') playFanfare()
    before.current = p.result
  }, [p.result])

  // A finished day tints the whole screen, quietly, for as long as Tracking shows that day.
  useEffect(() => {
    if (p.result) document.documentElement.dataset.day = p.result
    return () => void delete document.documentElement.dataset.day
  }, [p.result])

  return (
    <>
      <h1>{title}</h1>
      <p class="muted day-line" role="status">
        {p.result
          ? RESULT_TITLE[p.result]
          : p.tracked.length === 0
            ? p.resting.length ? 'Nothing due today' : 'Nothing is being tracked. Start a habit in Explore.'
            : `${left} left to mark`}
      </p>
      {p.result && <svg class="day-icon" viewBox="0 0 24 24" aria-hidden="true">{RESULT_ICON[p.result]}</svg>}
      {top.length > 0 && <ul class="list checkin" aria-label="To mark">{top.map(row('top'))}</ul>}
      {bottom.length > 0 && (
        <>
          <h2 id="marked" class="small">Marked today</h2>
          <ul class="list checkin" aria-labelledby="marked">{bottom.map(row('bottom'))}</ul>
        </>
      )}
    </>
  )
}
