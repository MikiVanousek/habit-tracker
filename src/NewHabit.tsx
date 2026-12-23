import { useState } from 'preact/hooks'
import type { Category, Details, HabitState } from './model'

type Props = {
  categories: Category[]
  state: HabitState // the status it starts in
  onSave(name: string, details: Details): void
  onBack(): void
}

/** A whole screen for a new habit, with every detail it can have. */
export function NewHabit(p: Props) {
  const [name, setName] = useState('')
  const [state, setState] = useState(p.state)
  const [success, setSuccess] = useState('')
  const [partial, setPartial] = useState('')
  const [notes, setNotes] = useState('')

  const save = (e: Event) => {
    e.preventDefault()
    if (!name.trim()) return
    // Only what was filled in: an empty field stays unset rather than saved as ''.
    const details: Details = { state }
    if (success.trim()) details.success = success.trim()
    if (partial.trim()) details.partial = partial.trim()
    if (notes.trim()) details.notes = notes.trim()
    p.onSave(name.trim(), details)
  }

  return (
    <form class="new-habit" onSubmit={save}>
      <button type="button" class="back" onClick={p.onBack}>‹ Back</button>
      <h1>New habit</h1>
      <div class="fields">
        <label class="field editing">
          <span class="label">Name</span>
          <input aria-label="Name" value={name} onInput={(e) => setName(e.currentTarget.value)} autocomplete="off" required />
        </label>
        <label class="field">
          <span class="label">Status</span>
          <select aria-label="Status" value={state} onChange={(e) => setState(e.currentTarget.value)}>
            {p.categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </label>
        <label class="field">
          <span class="label">Done means</span>
          <input aria-label="Done means" value={success} onInput={(e) => setSuccess(e.currentTarget.value)} placeholder="What counts as done" />
        </label>
        <label class="field">
          <span class="label">Partial means</span>
          <input aria-label="Partial means" value={partial} onInput={(e) => setPartial(e.currentTarget.value)} placeholder="Leave empty for no partial button" />
        </label>
        <label class="field">
          <span class="label">Notes</span>
          <textarea aria-label="Notes" rows={4} value={notes} onInput={(e) => setNotes(e.currentTarget.value)} />
        </label>
      </div>
      <button type="submit" class="primary" disabled={!name.trim()}>Save</button>
    </form>
  )
}
