import type { Entry } from './model'

/** The only file that touches storage. Cloud sync, if added, sits beside this, not instead of it. */
export interface LocalStore {
  load(): Promise<Entry[]>
  append(entries: Entry[]): Promise<void> // entries with a known id are left unchanged
  /** Calls back when another tab (or, later, sync) has saved entries. Returns a stop function. */
  onChange(callback: () => void): () => void
}

export const DB = 'miki-habit-tracker' // every project on <user>.github.io shares one origin, so keep this unique
export const TABLE = 'entries'
/** Every save is announced here, so other open tabs of the app pick it up. */
export const CHANNEL = 'miki-habit-tracker-saved'
const announce = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel(CHANNEL)

let connection: Promise<IDBDatabase> | undefined

/** One connection for the app's lifetime, so a tap is saved within milliseconds. */
function open(): Promise<IDBDatabase> {
  return (connection ??= new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open(DB, 1)
    req.onupgradeneeded = () => req.result.createObjectStore(TABLE, { keyPath: 'id' })
    req.onsuccess = () => {
      req.result.onclose = () => (connection = undefined) // the phone may drop it in the background
      resolve(req.result)
    }
    req.onerror = () => {
      connection = undefined
      reject(req.error)
    }
  }))
}

export const localStore: LocalStore = {
  async load() {
    const db = await open()
    return new Promise((resolve, reject) => {
      const req = db.transaction(TABLE).objectStore(TABLE).getAll()
      req.onsuccess = () => resolve(req.result)
      req.onerror = () => reject(req.error)
    })
  },
  async append(entries) {
    const db = await open()
    return new Promise((resolve, reject) => {
      const tx = db.transaction(TABLE, 'readwrite')
      const table = tx.objectStore(TABLE)
      // Never overwrite: skip ids that are already stored, or that appear twice in this batch.
      for (const e of new Map(entries.map((e) => [e.id, e])).values()) {
        const known = table.getKey(e.id)
        known.onsuccess = () => {
          if (known.result === undefined) table.add(e)
        }
      }
      tx.oncomplete = () => {
        announce?.postMessage('saved')
        resolve()
      }
      tx.onabort = () => reject(tx.error)
    })
  },
  onChange(callback) {
    if (typeof BroadcastChannel === 'undefined') return () => {}
    const channel = new BroadcastChannel(CHANNEL) // hears other tabs, not its own posts
    channel.onmessage = callback
    return () => channel.close()
  },
}
