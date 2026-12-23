import { useEffect, useMemo, useReducer, useRef, useState } from 'preact/hooks'
import { STATES, dayOf, markKey, merge, parseBackup, project, update } from './model'
import type { Details, Entry, Habit, HabitState, Status } from './model'
import { Detail, STATE_LABEL } from './Detail'
import type { LocalStore } from './store'
import { phoneCheck, useUpdate } from './pwa'
import type { PhoneCheck } from './pwa'

declare const __BUILD__: string

/** Export and import work and are tested, but are hidden until they get proper feedback. */
const SHOW_BACKUP = false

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
  const { habits, marks } = useMemo(() => project(state.entries), [state.entries])
  const applyUpdate = useUpdate()

  // Save first, then show. It takes milliseconds, and nothing on screen is ever unsaved.
  const add = (entries: Entry[]) =>
    store.append(entries).then(
      () => dispatch({ type: 'entriesAdded', entries }),
      (err) => dispatch({ type: 'failed', error: `Not saved: ${err}` }),
    )

  /** Common fields. The time always moves past the last entry, so the newest tap wins. */
  const lastTime = useRef(0)
  const stamp = (habitId: string) => {
    const newest = state.entries.at(-1)
    lastTime.current = Math.max(Date.now(), lastTime.current + 1, newest ? Date.parse(newest.at) + 1 : 0)
    return { v: 1 as const, id: crypto.randomUUID(), at: new Date(lastTime.current).toISOString(), habitId }
  }

  /** Tapping the selected button again clears the mark. */
  const mark = (habit: Habit, tapped: Status) => {
    const status = marks.get(markKey(habit.id, state.day)) === tapped ? null : tapped
    add([{ ...stamp(habit.id), kind: 'mark', day: state.day, status }])
  }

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

  const [tab, setTab] = useState<Tab>('tracking')
  const [filter, setFilter] = useState<Filter>('all') // kept while switching tabs
  const [openId, setOpenId] = useState<string | null>(null) // the habit whose details are shown
  const opened = habits.find((h) => h.id === openId)
  const open = (id: string | null) => {
    setOpenId(id)
    scrollTo(0, 0)
  }
  const change = (habitId: string, fields: Details) => add([{ ...stamp(habitId), kind: 'set', ...fields }])

  /** A new habit starts in the state being shown, or in the Queue when showing all. */
  const addHabit = (name: string) => {
    const habitId = crypto.randomUUID()
    add([
      { ...stamp(habitId), kind: 'habit', name },
      { ...stamp(habitId), kind: 'set', state: filter === 'all' ? 'queue' : filter },
    ])
  }

  return (
    <>
      <main>
        {applyUpdate && (
          <p class="banner">A new version is ready. <button type="button" onClick={applyUpdate}>Update</button></p>
        )}
        {state.error && <p class="banner error" role="alert">{state.error}</p>}

        {opened ? (
          <Detail
            key={opened.id}
            habit={opened}
            marks={marks}
            today={state.day}
            onBack={() => open(null)}
            onChange={(fields) => change(opened.id, fields)}
          />
        ) : tab === 'tracking' ? (
          <Today habits={habits.filter((h) => h.state === 'tracking')} marks={marks} day={state.day} onMark={mark} onOpen={open} />
        ) : (
          <>
            <Explore habits={habits} filter={filter} onFilter={setFilter} onAdd={addHabit} onOpen={open} />
            <Data entries={state.entries} onImport={add} onError={(error) => dispatch({ type: 'failed', error })} />
          </>
        )}
      </main>

      <nav role="tablist" aria-label="Views">
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={tab === t.id}
            onClick={() => {
              setTab(t.id)
              open(null)
            }}
          >
            {t.label}
          </button>
        ))}
      </nav>
    </>
  )
}

type Filter = HabitState | 'all'

/** Every habit, filtered by state with the chips at the top. */
function Explore(p: { habits: Habit[]; filter: Filter; onFilter(f: Filter): void; onAdd(name: string): void; onOpen(id: string): void }) {
  const shown = p.filter === 'all' ? p.habits : p.habits.filter((h) => h.state === p.filter)
  const chips: { id: Filter; label: string }[] = [{ id: 'all', label: 'All' }, ...STATES.map((s) => ({ id: s, label: STATE_LABEL[s] }))]
  return (
    <>
      <h1>Explore</h1>
      <div class="chips" role="group" aria-label="Show">
        {chips.map((c) => (
          <button key={c.id} type="button" aria-pressed={p.filter === c.id} onClick={() => p.onFilter(c.id)}>
            {c.label}
          </button>
        ))}
      </div>

      {shown.length === 0 ? (
        <p class="muted empty">
          {p.filter === 'all' ? 'No habits yet. Add one below.' : `No ${STATE_LABEL[p.filter].toLowerCase()} habits.`}
        </p>
      ) : (
        <ul class="habits" aria-label="Habits">
          {shown.map((h) => (
            <li key={h.id} aria-label={h.name}>
              <button type="button" class="row" onClick={() => p.onOpen(h.id)}>
                <span>{h.name}</span>
                {p.filter === 'all' && <span class={`state ${h.state}`}>{STATE_LABEL[h.state]}</span>}
              </button>
            </li>
          ))}
        </ul>
      )}

      <form
        onSubmit={(e) => {
          e.preventDefault()
          const input = e.currentTarget.elements.namedItem('name') as HTMLInputElement
          const name = input.value.trim()
          if (name) p.onAdd(name)
          input.value = ''
        }}
      >
        <input name="name" aria-label="New habit" placeholder="New habit" autocomplete="off" />
        <button type="submit">Add</button>
      </form>
    </>
  )
}

type Tab = 'tracking' | 'explore'
const TABS: { id: Tab; label: string }[] = [
  { id: 'tracking', label: 'Tracking' },
  { id: 'explore', label: 'Explore' },
]

/** Today's check-in: unmarked habits on top, marked ones below, both in the same order. */
function Today(p: {
  habits: Habit[]
  marks: Map<string, Status>
  day: string
  onMark(h: Habit, s: Status): void
  onOpen(id: string): void
}) {
  // A habit that was just marked shrinks away in the top list before it shows up below.
  const [leaving, setLeaving] = useState<ReadonlySet<string>>(new Set())
  const isMarked = (h: Habit) => p.marks.has(markKey(h.id, p.day))
  const top = p.habits.filter((h) => !isMarked(h) || leaving.has(h.id))
  const bottom = p.habits.filter((h) => isMarked(h) && !leaving.has(h.id))
  const left = p.habits.filter((h) => !isMarked(h)).length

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
    return (
      <li
        key={h.id}
        role="group"
        aria-label={h.name}
        class={leaving.has(h.id) ? 'leaving' : undefined}
        onAnimationEnd={() => gone(h.id)}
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
        {p.habits.length === 0
          ? 'Nothing is being tracked. Start a habit in Explore.'
          : left === 0
            ? 'Everything is marked'
            : `${left} left to mark`}
      </p>
      {top.length > 0 && <ul aria-label="To mark">{top.map(row)}</ul>}
      {bottom.length > 0 && (
        <>
          <h2 id="marked" class="small">Marked today</h2>
          <ul aria-labelledby="marked">{bottom.map(row)}</ul>
        </>
      )}
    </>
  )
}

function Data(p: { entries: Entry[]; onImport(e: Entry[]): void; onError(e: string): void }) {
  const [check, setCheck] = useState<PhoneCheck | null>(null)

  useEffect(() => {
    const refresh = () => phoneCheck().then(setCheck)
    refresh()
    navigator.serviceWorker?.ready.then(refresh)
  }, [])

  const exportFile = async () => {
    const name = `habits-${dayOf(new Date())}.json`
    const file = new File([JSON.stringify(p.entries, null, 1)], name, { type: 'application/json' })
    // Phones get the share sheet ("Save to Files"); everything else gets a normal download.
    if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [file] })) {
      try {
        return await navigator.share({ files: [file] })
      } catch (err) {
        if ((err as Error).name === 'AbortError') return // the user closed the share sheet
      }
    }
    const a = document.createElement('a')
    a.href = URL.createObjectURL(file)
    a.download = name
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 60_000)
  }

  const importFile = async (input: HTMLInputElement) => {
    const file = input.files?.[0]
    if (!file) return
    try {
      p.onImport(parseBackup(await file.text()))
    } catch (err) {
      p.onError(`Import failed, nothing was changed: ${(err as Error).message}`)
    }
    input.value = ''
  }

  const yes = (b: boolean) => (b ? '✓ yes' : '✗ no')
  return (
    <section>
      <h2>{SHOW_BACKUP ? 'Backup and phone check' : 'Phone check'}</h2>
      {SHOW_BACKUP && <div class="buttons">
        <button type="button" onClick={exportFile}>Export</button>
        <label class="button">Import
          <input type="file" accept="application/json,.json" onChange={(e) => importFile(e.currentTarget)} />
        </label>
      </div>}
      <dl>
        <dt>Running as installed app</dt><dd>{check && yes(check.installed)}</dd>
        <dt>Storage protected from cleanup</dt><dd>{check && yes(check.persistent)}</dd>
        <dt>Works offline</dt><dd>{check && yes(check.offline)}</dd>
        <dt>Entries stored</dt><dd>{p.entries.length}</dd>
        <dt>Version</dt><dd>{__BUILD__}</dd>
      </dl>
    </section>
  )
}
