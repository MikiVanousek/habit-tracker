import { useLayoutEffect, useRef, useState } from 'preact/hooks'
import { calendarMonth, cleanEdit, shiftMonth, stats } from './model'
import type { Category, DayKind, Details, Habit, Status } from './model'
import { colorStyle } from './colors'
import { Repeats } from './Repeats'

type Props = {
  categories: Category[]
  habit: Habit
  marks: Map<string, Status>
  today: string
  onBack(): void
  onChange(fields: Details): void
  onDelete(): void
}

/** One habit: its calendar, stats, and every detail, each changed by tapping it. */
export function Detail({ categories, habit, marks, today, onBack, onChange, onDelete }: Props) {
  const [deleting, setDeleting] = useState(false)
  const s = stats(marks, habit, habit.since, today)
  const percent = s.days ? Math.round((s.done / s.days) * 100) : 0

  return (
    <article class="detail">
      <button type="button" class="back" onClick={onBack}>‹ Back</button>
      <h1>{habit.name}</h1>

      <Calendar categories={categories} habit={habit} marks={marks} today={today} />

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
        <Repeats value={habit.schedule} today={today} onChange={(schedule) => onChange({ schedule })} />
        <Field label="Name" value={habit.name} required onSave={(name) => onChange({ name })} />
        <Field label="Done means" value={habit.success} onSave={(success) => onChange({ success })} />
        <Field label="Partial means" value={habit.partial} onSave={(partial) => onChange({ partial })} />
        <Field label="Notes" value={habit.notes} multiline onSave={(notes) => onChange({ notes })} />
      </div>

      <button type="button" class="delete" onClick={() => setDeleting(true)}>Delete habit</button>
      {deleting && <ConfirmDelete name={habit.name} onCancel={() => setDeleting(false)} onDelete={onDelete} />}
    </article>
  )
}

/** Deleting can't be undone from the app, so the name has to be typed out first. */
function ConfirmDelete(p: { name: string; onCancel(): void; onDelete(): void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [typed, setTyped] = useState('')
  useLayoutEffect(() => dialog.current?.showModal(), [])
  const matches = typed.trim() === p.name
  return (
    <dialog ref={dialog} class="confirm" aria-labelledby="confirm-title" onClose={p.onCancel}>
      <form
        method="dialog"
        onSubmit={(e) => {
          e.preventDefault()
          if (matches) p.onDelete()
        }}
      >
        <h2 id="confirm-title">Delete “{p.name}”?</h2>
        <p class="muted">It disappears with all its history. To keep the history, set it to Dropped instead.</p>
        <label class="field editing">
          <span class="label">Type <strong>{p.name}</strong> to confirm</span>
          <input aria-label="Type the name to confirm" value={typed} onInput={(e) => setTyped(e.currentTarget.value)} autocomplete="off" autocapitalize="off" spellcheck={false} />
        </label>
        <div class="buttons">
          <button type="button" onClick={() => dialog.current?.close()}>Cancel</button>
          <button type="submit" class="danger" disabled={!matches}>Delete</button>
        </div>
      </form>
    </dialog>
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
    const v = cleanEdit(p.value, text.current, p.required)
    if (save && v !== null) p.onSave(v)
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

const LABEL: Record<DayKind, string> = {
  done: 'done',
  partial: 'partial',
  missed: 'missed',
  unmarked: 'not marked',
  rest: 'rest day',
  before: 'before this habit',
  upcoming: 'upcoming',
  status: '', // the status's own name
}

/**
 * A month at a time, Monday first. Each day is coloured by its mark; a day when the habit
 * wasn't being tracked (in the Queue, Acquired, ...) and has no mark shows that status instead.
 */
function Calendar(p: { categories: Category[]; habit: Habit; marks: Map<string, Status>; today: string }) {
  const [month, setMonth] = useState(p.today.slice(0, 7)) // "2026-12"
  const { days: raw, offset, canGoBack, canGoForward } = calendarMonth(p.habit, p.marks, month, p.today)
  const [y, m] = month.split('-').map(Number) as [number, number]
  const monthName = new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString('en-GB', { month: 'long', timeZone: 'UTC' })
  const statusName = (id: string) => p.categories.find((c) => c.id === id)?.name ?? id
  const days = raw.map((d) => ({ ...d, label: d.kind === 'status' ? statusName(d.state) : LABEL[d.kind] }))

  return (
    <section class="calendar">
      <header>
        <button type="button" aria-label="Previous month" disabled={!canGoBack} onClick={() => setMonth(shiftMonth(month, -1))}>‹</button>
        <h2>{monthName} {y}</h2>
        <button type="button" aria-label="Next month" disabled={!canGoForward} onClick={() => setMonth(shiftMonth(month, 1))}>›</button>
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
        {days.some((d) => d.kind === 'rest') && <> <span class="rest">Rest day</span></>}
        {[...new Set(days.filter((d) => d.kind === 'status').map((d) => d.state))].map((st) => (
          <span key={st} class="status" style={colorStyle(p.categories, st)}>
            {p.categories.find((c) => c.id === st)?.name ?? st}
          </span>
        ))}
      </p>
    </section>
  )
}
