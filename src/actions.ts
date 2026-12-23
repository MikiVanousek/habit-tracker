// Every change the user can make, as the entries it adds to the history. Pure: the clock, the
// id generator and today's date are passed in, so tests can control them.
import { markKey, PALETTE_SIZE } from './model'
import type { Category, Details, Entry, Status } from './model'

export type Clock = { now(): number; uuid(): string }
type Stamp = { v: 1; id: string; at: string }

/**
 * Gives each new entry an id and a time. The time always moves past the newest entry, even if
 * the device clock is behind or two taps land in the same millisecond, so the latest tap wins.
 */
export function stamper(clock: Clock) {
  let last = 0
  return (entries: readonly Entry[]): Stamp => {
    const newest = entries.at(-1)
    last = Math.max(clock.now(), last + 1, newest ? (Date.parse(newest.at) || 0) + 1 : 0) // an unreadable time counts as none
    return { v: 1, id: clock.uuid(), at: new Date(last).toISOString() }
  }
}

/** What actions need: a fresh stamp, a fresh id, and the user's calendar day. */
export type Context = { stamp(): Stamp; newId(): string; day: string }

/** Marks a habit for a day. Tapping the status it already has clears it. */
export function mark(marks: Map<string, Status>, habitId: string, day: string, tapped: Status, ctx: Context): Entry {
  const status = marks.get(markKey(habitId, day)) === tapped ? null : tapped
  return { ...ctx.stamp(), habitId, kind: 'mark', day, status }
}

/** A new habit with its details. Empty text fields are left unset. Null when there's no name. */
export function newHabit(name: string, details: Details, ctx: Context): Entry[] | null {
  const n = name.trim()
  if (!n) return null
  const habitId = ctx.newId()
  const fields: Details = {}
  for (const [k, v] of Object.entries(details) as [keyof Details, string | undefined][]) {
    if (v?.trim()) fields[k] = v.trim()
  }
  return [
    { ...ctx.stamp(), habitId, kind: 'habit', name: n, day: ctx.day },
    { ...ctx.stamp(), habitId, kind: 'set', ...fields, day: ctx.day },
  ]
}

/** Changes some of a habit's details. A status or schedule change records the day it happened. */
export function editHabit(habitId: string, fields: Details, ctx: Context): Entry {
  const dated = fields.state !== undefined || fields.schedule !== undefined
  return { ...ctx.stamp(), habitId, kind: 'set', ...fields, ...(dated ? { day: ctx.day } : {}) }
}

/** Deletes a habit: it disappears from every screen. Its history stays, as everything does. */
export function deleteHabit(habitId: string, ctx: Context): Entry {
  return { ...ctx.stamp(), habitId, kind: 'delete' }
}

/** A new status. It takes the next colour, for good. Null when empty or the name is taken. */
export function newStatus(name: string, categories: Category[], ctx: Context): Entry | null {
  const n = name.trim()
  if (!n || categories.some((c) => c.name.toLowerCase() === n.toLowerCase())) return null
  const { v, id, at } = ctx.stamp()
  return { v, id, at, kind: 'category', categoryId: ctx.newId(), name: n, color: categories.length % PALETTE_SIZE }
}
