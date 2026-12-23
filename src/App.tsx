import { useEffect, useMemo, useReducer, useRef, useState } from 'preact/hooks'
import { dayOf, markKey, merge, parseBackup, project, update } from './model'
import type { Entry, Habit, Status } from './model'
import type { LocalStore } from './store'
import { phoneCheck, useUpdate } from './pwa'
import type { PhoneCheck } from './pwa'

declare const __BUILD__: string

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

  const left = habits.filter((h) => !marks.has(markKey(h.id, state.day))).length
  const title = new Date(`${state.day}T12:00`).toLocaleDateString('en-GB', {
    weekday: 'long', day: 'numeric', month: 'long',
  })

  return (
    <main>
      {applyUpdate && (
        <p class="banner">A new version is ready. <button type="button" onClick={applyUpdate}>Update</button></p>
      )}
      {state.error && <p class="banner error" role="alert">{state.error}</p>}

      <h1>{title}</h1>
      <p class="muted">
        {habits.length === 0 ? 'Add your first habit below.' : left === 0 ? 'Everything is marked' : `${left} left to mark`}
      </p>

      <ul>
        {habits.map((h) => {
          const current = marks.get(markKey(h.id, state.day))
          return (
            <li key={h.id} role="group" aria-label={h.name}>
              <span>{h.name}</span>
              {CHOICES.map((c) => (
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
              ))}
            </li>
          )
        })}
      </ul>

      <form
        onSubmit={(e) => {
          e.preventDefault()
          const input = e.currentTarget.elements.namedItem('name') as HTMLInputElement
          const name = input.value.trim()
          if (name) add([{ ...stamp(crypto.randomUUID()), kind: 'habit', name }])
          input.value = ''
        }}
      >
        <input name="name" aria-label="New habit" placeholder="New habit" autocomplete="off" />
        <button type="submit">Add</button>
      </form>

      <Data entries={state.entries} onImport={add} onError={(error) => dispatch({ type: 'failed', error })} />
    </main>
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
      <h2>Backup and phone check</h2>
      <div class="buttons">
        <button type="button" onClick={exportFile}>Export</button>
        <label class="button">Import
          <input type="file" accept="application/json,.json" onChange={(e) => importFile(e.currentTarget)} />
        </label>
      </div>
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
