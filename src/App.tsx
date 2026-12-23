import { useEffect, useMemo, useReducer, useRef, useState } from 'preact/hooks'
import type { JSX } from 'preact'
import { checkin, dayOf, filterHabits, markKey, merge, project, update } from './model'
import type { Category, Details, Entry, Habit, HabitState, Status } from './model'
import * as act from './actions'
import { colorStyle } from './colors'
import { Detail } from './Detail'
import { NewHabit } from './NewHabit'
import { Settings } from './Settings'
import { useScreen } from './nav'
import type { Tab } from './nav'
import type { LocalStore } from './store'
import { useUpdate } from './pwa'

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
      () => dispatch({ type: 'entriesAdded', entries }),
      (err) => dispatch({ type: 'failed', error: `Not saved: ${err}` }),
    )
  }

  // Everything the user changes goes through ./actions, which builds the entries.
  const stamp = useRef(act.stamper({ now: Date.now, uuid: () => crypto.randomUUID() })).current
  const ctx: act.Context = { stamp: () => stamp(state.entries), newId: () => crypto.randomUUID(), day: state.day }
  const mark = (habit: Habit, tapped: Status) => add(act.mark(marks, habit.id, state.day, tapped, ctx))

  // Entries saved elsewhere (another tab, later sync) are read back in. merge() makes repeats harmless.
  useEffect(() => {
    const reload = () =>
      store.load().then(
        (entries) => dispatch({ type: 'entriesAdded', entries }),
        (err) => dispatch({ type: 'failed', error: `Could not read saved data: ${err}` }),
      )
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
    // A new habit starts in the status being shown, or in the Queue when showing all.
    page = <NewHabit categories={categories} state={filter === 'all' ? 'queue' : filter} onSave={addHabit} onBack={nav.back} />
  } else if (tab === 'tracking') {
    page = <Today {...checkin(view, state.day)} marks={marks} day={state.day} onMark={mark} onOpen={nav.openDetails} />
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
function Today(p: {
  tracked: Habit[]
  toMark: Habit[]
  marked: Habit[]
  marks: Map<string, Status>
  day: string
  onMark(h: Habit, s: Status): void
  onOpen(id: string): void
}) {
  // A habit that was just marked shrinks away in the top list before it shows up below.
  const [leaving, setLeaving] = useState<ReadonlySet<string>>(new Set())
  const isMarked = (h: Habit) => p.marked.includes(h)
  const top = p.tracked.filter((h) => !isMarked(h) || leaving.has(h.id))
  const bottom = p.marked.filter((h) => !leaving.has(h.id))
  const left = p.toMark.length

  const mark = (h: Habit, s: Status) => {
    if (!isMarked(h)) {
      setLeaving((l) => new Set(l).add(h.id))
      setTimeout(() => gone(h.id), 400) // in case animationend never comes (it can be skipped)
    }
    p.onMark(h, s)
  }
  const gone = (id: string) =>
    setLeaving((l) => {
      const next = new Set(l)
      next.delete(id)
      return next
    })

  const title = new Date(`${p.day}T12:00`).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })
  const row = (h: Habit) => {
    const current = p.marks.get(markKey(h.id, p.day))
    // A marked habit is coloured in with its mark.
    const cls = [current, leaving.has(h.id) && 'leaving'].filter(Boolean).join(' ')
    return (
      <li key={h.id} role="group" aria-label={h.name} class={cls || undefined} onAnimationEnd={() => gone(h.id)}>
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
              onClick={() => mark(h, c.status)}
            >
              {c.icon}
            </button>
          ),
        )}
      </li>
    )
  }

  return (
    <>
      <h1>{title}</h1>
      <p class="muted">
        {p.tracked.length === 0
          ? 'Nothing is being tracked. Start a habit in Explore.'
          : left === 0
            ? 'Everything is marked'
            : `${left} left to mark`}
      </p>
      {top.length > 0 && <ul class="list checkin" aria-label="To mark">{top.map(row)}</ul>}
      {bottom.length > 0 && (
        <>
          <h2 id="marked" class="small">Marked today</h2>
          <ul class="list checkin" aria-labelledby="marked">{bottom.map(row)}</ul>
        </>
      )}
    </>
  )
}
