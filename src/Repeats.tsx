import { scheduleKind, switchSchedule, toggleDay, everyN } from './model'
import type { Schedule, ScheduleKind } from './model'

const KINDS: { kind: ScheduleKind; label: string }[] = [
  { kind: 'daily', label: 'Every day' },
  { kind: 'weekdays', label: 'Weekdays' },
  { kind: 'days', label: 'On certain days' },
  { kind: 'every', label: 'Every few days' },
]
const WEEK = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']

/** Which days a habit is due. Every change is handed up at once; the screen decides when to save. */
export function Repeats(p: { value: Schedule; today: string; onChange(s: Schedule): void }) {
  const kind = scheduleKind(p.value)
  const chosen = kind === 'days' ? p.value.split(':')[1]!.split(',').map(Number) : []
  const n = kind === 'every' ? Number(p.value.split(':')[1]) : 2
  return (
    <div class="field repeats">
      <label class="label" for="repeats">Repeats</label>
      <select
        id="repeats"
        aria-label="Repeats"
        value={kind}
        onChange={(e) => p.onChange(switchSchedule(p.value, e.currentTarget.value as ScheduleKind, p.today))}
      >
        {KINDS.map((k) => <option key={k.kind} value={k.kind}>{k.label}</option>)}
      </select>
      {kind === 'days' && (
        <div class="week" role="group" aria-label="Days">
          {WEEK.map((name, i) => (
            <button
              key={name}
              type="button"
              aria-label={name}
              aria-pressed={chosen.includes(i + 1)}
              onClick={() => p.onChange(toggleDay(p.value, i + 1))}
            >
              {name[0]}
            </button>
          ))}
        </div>
      )}
      {kind === 'every' && (
        <label class="every">
          Every
          <input
            type="number"
            inputMode="numeric"
            min={2}
            max={365}
            aria-label="Every how many days"
            value={n}
            onChange={(e) => {
              const s = everyN(Number(e.currentTarget.value))
              if (s) p.onChange(s)
              else e.currentTarget.value = String(n)
            }}
          />
          days
        </label>
      )}
    </div>
  )
}
