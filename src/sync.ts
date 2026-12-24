// Sync with a Google Sheet (see apps-script/Code.gs). Pure: the network and storage are passed in,
// so the tests run this against the real script with a pretend sheet.
import { isEntry } from './model'
import type { Entry } from './model'

/** Where the copy lives: the script's web app address, and the secret that lets this device in. */
export type Remote = { url: string; key: string }

export type SyncIO = {
  /** Sends one request to the script and returns its reply. Throws when the network fails. */
  post(url: string, body: string): Promise<unknown>
  /** This device's entries not yet confirmed by the sheet, oldest first. */
  outbox(): Promise<Entry[]>
  /** How far into the sheet this device has read. */
  cursor(): Promise<number>
  /** Keeps one round's result, all at once: what came in, what the sheet now has, how far it read. */
  save(round: { received: Entry[]; confirmed: string[]; cursor: number }): Promise<void>
}

export const BATCH = 500 // entries sent per request

/** The address a script gives when deployed as a web app. */
export const isScriptUrl = (url: string) => /^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(url.trim())

/** Joining another device: the address and key, carried after # so they never reach any server. */
export const joinLink = (base: string, remote: Remote) => `${base}#sync=${btoa(JSON.stringify(remote))}`
export function readJoinLink(hash: string): Remote | null {
  const m = /[#&]sync=([^&]+)/.exec(hash)
  if (!m) return null
  try {
    const r = JSON.parse(atob(decodeURIComponent(m[1]!)))
    return typeof r?.url === 'string' && isScriptUrl(r.url) && typeof r.key === 'string' && r.key.length >= 16 ? r : null
  } catch {
    return null
  }
}

export class SyncError extends Error {}

/**
 * Swaps entries with the sheet until both have everything: sends the outbox a batch at a time and
 * reads what other devices added. Each round is saved before the next, so a dropped connection
 * loses nothing and the next sync carries on. Returns how many entries came in.
 */
export async function sync(remote: Remote, io: SyncIO): Promise<number> {
  const outbox = await io.outbox()
  let cursor = await io.cursor()
  let sent = 0
  let received = 0
  for (;;) {
    const batch = outbox.slice(sent, sent + BATCH)
    const reply = (await io.post(remote.url, JSON.stringify({ key: remote.key, after: cursor, entries: batch }))) as {
      ok?: boolean; error?: string; entries?: unknown[]; next?: number; more?: boolean
    } | null
    if (!reply || reply.ok !== true) throw new SyncError(reply?.error ?? 'unexpected reply')
    if (!Array.isArray(reply.entries) || typeof reply.next !== 'number') throw new SyncError('unexpected reply')
    const valid = reply.entries.filter(isEntry) // anything broken stays in the sheet, not here
    cursor = reply.next
    sent += batch.length
    received += valid.length
    await io.save({ received: valid, confirmed: batch.map((e) => e.id), cursor })
    if (sent >= outbox.length && !reply.more) return received
  }
}
