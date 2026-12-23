import { useLayoutEffect, useRef, useState } from 'preact/hooks'
import { addDays, dayOf, markKey, stateOn, stats } from './model'
import type { Category, Details, Habit, Status } from './model'
import { colorStyle } from './colors'

type Props = {
  categories: Category[]
  habit: Habit
  marks: Map<string, Status>
  today: string
  onBack(): void
  onChange(fields: Details): void
}

/** One habit: its calendar, stats, and every detail, each changed by tapping it. */
export function Detail({ categories, habit, marks, today, onBack, onChange }: Props) {
  const since = dayOf(new Date(habit.created))
  const s = stats(marks, habit, since, today)
  const percent = s.days ? Math.round((s.done / s.days) * 100) : 0

  return (
    <article class="detail">
      <button type="button" class="back" onClick={onBack}>‹ Back</button>
      <h1>{habit.name}</h1>

      <Calendar categories={categories} habit={habit} marks={marks} since={since} today={today} />

      <ul class="stats" aria-label="Stats">
        <Stat label="Done" n={s.done} status="done" />
        <Stat label="Partial" n={s.partial} status="partial" />
        <Stat label="Missed" n={s.missed} status="missed" />
        <Stat label="Not marked" n={s.unmarked} status="unmarked" />
      </ul>
      <p class="muted">Done on {percent}% of {s.days} {s.days === 1 ? 'day' : 'days'}</p>

      <div class="fields">
        <label class="field" style={colorStyle(categories, habit.state)}>
          <span class="label">Status</span>
          <select aria-label="Status" value={habit.state} onChange={(e) => onChange({ state: e.currentTarget.value })}>
            {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </label>
        <Field label="Name" value={habit.name} required onSave={(name) => onChange({ name })} />
        <Field label="Done means" value={habit.success} onSave={(success) => onChange({ success })} />
        <Field label="Partial means" value={habit.partial} onSave={(partial) => onChange({ partial })} />
        <Field label="Notes" value={habit.notes} multiline onSave={(notes) => onChange({ notes })} />
      </div>
    </article>
  )
}

function Stat(p: { label: string; n: number; status: string }) {
  return (
    <li aria-label={p.label} class={p.status}>
      <strong>{p.n}</strong>
      <span>{p.label}</span>
    </li>
  )
}

/**
 * Shows a value; tapping it turns it into a text box. Enter (one-line fields), Save, tapping
 * anywhere else, or leaving the page saves it. Escape cancels.
 */
function Field(p: { label: string; value?: string; multiline?: boolean; required?: boolean; onSave(v: string): void }) {
  const [editing, setEditing] = useState(false)
  const finished = useRef(false)
  const text = useRef('') // what is typed, readable even while the page is closing
  const box = useRef<HTMLInputElement & HTMLTextAreaElement>(null)
  const wrapper = useRef<HTMLDivElement>(null)

  const finish = (save: boolean) => {
    if (finished.current) return
    finished.current = true
    setEditing(false)
    const v = text.current.trim()
    if (save && v !== (p.value ?? '') && (v || !p.required)) p.onSave(v)
  }
  const latest = useRef(finish)
  latest.current = finish

  // Runs right as the box appears, before anything can be typed into it.
  useLayoutEffect(() => {
    if (!editing) return
    // Fill the box once when it opens, so a re-render never resets what is being typed.
    if (box.current) {
      box.current.value = text.current
      box.current.focus()
    }
    // Phones don't always move focus away on a tap, so watch for taps outside instead.
    const outside = (e: PointerEvent) => {
      if (!wrapper.current?.contains(e.target as Node)) latest.current(true)
    }
    document.addEventListener('pointerdown', outside, true)
    return () => {
      document.removeEventListener('pointerdown', outside, true)
      latest.current(true) // leaving the page while editing saves too
    }
  }, [editing])

  const shown = p.value || 'None'
  if (!editing) {
    return (
      <button
        type="button"
        class="field"
        aria-label={`${p.label}: ${shown}`}
        onClick={() => {
          finished.current = false
          text.current = p.value ?? ''
          setEditing(true)
        }}
      >
        <span class="label">{p.label}</span>
        <span class={p.value ? 'value' : 'value none'}>{shown}</span>
      </button>
    )
  }

  const Box = p.multiline ? 'textarea' : 'input'
  return (
    <div class="field editing" ref={wrapper}>
      <span class="label">{p.label}</span>
      <Box
        aria-label={p.label}
        ref={box}
        rows={p.multiline ? 4 : undefined}
        onInput={(e) => (text.current = e.currentTarget.value)}
        onBlur={() => finish(true)}
        onKeyDown={(e) => {
          if (e.key === 'Escape') finish(false)
          else if (e.key === 'Enter' && !p.multiline) finish(true)
        }}
      />
      {p.multiline && <button type="button" class="save" onClick={() => finish(true)}>Save</button>}
    </div>
  )
}

const LABEL: Record<Status | 'unmarked' | 'before' | 'upcoming' | 'status', string> = {
  done: 'done',
  partial: 'partial',
  missed: 'missed',
  unmarked: 'not marked',
  before: 'before this habit',
  upcoming: 'upcoming',
  status: '', // the status's own name
}

/**
 * A month at a time, Monday first. Each day is coloured by its mark; a day when the habit
 * wasn't being tracked (in the Queue, Acquired, ...) and has no mark shows that status instead.
 */
function Calendar(p: { categories: Category[]; habit: Habit; marks: Map<string, Status>; since: string; today: string }) {
  const [month, setMonth] = useState(p.today.slice(0, 7)) // "2026-12"
  const [y, m] = month.split('-').map(Number) as [number, number]
  const first = `${month}-01`
  const length = new Date(Date.UTC(y, m, 0)).getUTCDate()
  const offset = (new Date(Date.UTC(y, m - 1, 1)).getUTCDay() + 6) % 7
  const monthName = new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString('en-GB', { month: 'long', timeZone: 'UTC' })
  const shift = (n: number) => setMonth(addDays(`${month}-15`, n * 30).slice(0, 7))

  const days = Array.from({ length }, (_, i) => {
    const day = addDays(first, i)
    const mark = p.marks.get(markKey(p.habit.id, day))
    const state = stateOn(p.habit, day)
    const kind: keyof typeof LABEL =
      day > p.today ? 'upcoming' : day < p.since ? 'before' : (mark ?? (state === 'tracking' ? 'unmarked' : 'status'))
    const name = p.categories.find((c) => c.id === state)?.name ?? state
    return { day, n: i + 1, kind, state, label: kind === 'status' ? name : LABEL[kind] }
  })

  return (
    <section class="calendar">
      <header>
        <button type="button" aria-label="Previous month" disabled={month <= p.since.slice(0, 7)} onClick={() => shift(-1)}>‹</button>
        <h2>{monthName} {y}</h2>
        <button type="button" aria-label="Next month" disabled={month >= p.today.slice(0, 7)} onClick={() => shift(1)}>›</button>
      </header>
      <ol class="weekdays" aria-hidden="true">
        {['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((d, i) => <li key={i}>{d}</li>)}
      </ol>
      <ol class="days" aria-label={`${monthName} ${y}`}>
        {days.map((d) => (
          <li
            key={d.day}
            aria-label={`${d.n} ${monthName}: ${d.label}`}
            class={`${d.kind}${d.day === p.today ? ' today' : ''}`}
            style={`${d.kind === 'status' ? colorStyle(p.categories, d.state) + ';' : ''}${d.n === 1 ? `grid-column-start: ${offset + 1}` : ''}`}
          >
            {d.n}
          </li>
        ))}
      </ol>
      <p class="legend" aria-hidden="true">
        <span class="done">Done</span> <span class="partial">Partial</span> <span class="missed">Missed</span>{' '}
        <span class="unmarked">Not marked</span>
        {[...new Set(days.filter((d) => d.kind === 'status').map((d) => d.state))].map((st) => (
          <span key={st} class="status" style={colorStyle(p.categories, st)}>
            {p.categories.find((c) => c.id === st)?.name ?? st}
          </span>
        ))}
      </p>
    </section>
  )
}
