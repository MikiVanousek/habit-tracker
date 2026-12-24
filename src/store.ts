import type { Entry } from './model'
import type { Remote, SyncIO } from './sync'

/**
 * The only file that touches storage. The local database is always used and always comes first:
 * nothing shows on screen before it is saved here. Sync only swaps entries with this database.
 */
export interface LocalStore {
  load(): Promise<Entry[]>
  /** Saves the user's own changes, and queues them for the Sheet. Known ids are left unchanged. */
  append(entries: Entry[]): Promise<void>
  /** Calls back when another tab or a sync has saved entries. Returns a stop function. */
  onChange(callback: () => void): () => void
  /** The Sheet this device syncs with, if any. */
  remote(): Promise<Remote | null>
  /** Starts syncing with a Sheet: everything here is queued for it, and it is read from the start. */
  connect(remote: Remote): Promise<void>
  /** Stops syncing. Nothing is deleted, here or in the Sheet. */
  disconnect(): Promise<void>
  /** How many entries are waiting to reach the Sheet. */
  waiting(): Promise<number>
  /** What sync needs from storage (all but the network). */
  syncIO: Omit<SyncIO, 'post'>
}

export const DB = 'miki-habit-tracker' // every project on <user>.github.io shares one origin, so keep this unique
export const VERSION = 2
export const TABLE = 'entries'
export const OUTBOX = 'outbox' // ids of entries made here that the Sheet hasn't confirmed
export const META = 'meta' // small settings: the Sheet's address and key, how far it has been read
/** Every save is announced here, so other open tabs of the app pick it up. */
export const CHANNEL = 'miki-habit-tracker-saved'
const announce = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel(CHANNEL)

/** Creates or upgrades the database. Version 2 added the outbox and settings; entries are untouched. */
export function upgrade(db: IDBDatabase, from: number) {
  if (from < 1) db.createObjectStore(TABLE, { keyPath: 'id' })
  if (from < 2) {
    db.createObjectStore(OUTBOX, { keyPath: 'id' }) // older history is queued when sync is turned on
    db.createObjectStore(META)
  }
}

let connection: Promise<IDBDatabase> | undefined

/** One connection for the app's lifetime, so a tap is saved within milliseconds. */
function open(): Promise<IDBDatabase> {
  return (connection ??= new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open(DB, VERSION)
    req.onupgradeneeded = (e) => upgrade(req.result, e.oldVersion)
    req.onsuccess = () => {
      const db = req.result
      db.onclose = () => (connection = undefined) // the phone may drop it in the background
      db.onversionchange = () => (db.close(), (connection = undefined)) // a newer version of the app wants to upgrade
      resolve(db)
    }
    req.onerror = () => {
      connection = undefined
      reject(req.error)
    }
  }))
}

/** Runs one transaction over the given tables; resolves with `body`'s result once it is committed. */
async function transact<T>(tables: string[], mode: IDBTransactionMode, body: (tx: IDBTransaction) => () => T): Promise<T> {
  const db = await open()
  return new Promise((resolve, reject) => {
    const tx = db.transaction(tables, mode)
    const result = body(tx)
    tx.oncomplete = () => resolve(result())
    tx.onabort = () => reject(tx.error)
  })
}

/** Adds entries whose ids aren't stored yet. Calls `added` with each one that was new. */
function addNew(tx: IDBTransaction, entries: Entry[], added?: (e: Entry) => void) {
  const table = tx.objectStore(TABLE)
  for (const e of new Map(entries.map((e) => [e.id, e])).values()) {
    const known = table.getKey(e.id)
    known.onsuccess = () => {
      if (known.result === undefined) (table.add(e), added?.(e))
    }
  }
}

function get<T>(tx: IDBTransaction, table: string, key: IDBValidKey) {
  const req = tx.objectStore(table).get(key)
  return () => req.result as T | undefined
}

export const localStore: LocalStore = {
  load: () => transact([TABLE], 'readonly', (tx) => {
    const req = tx.objectStore(TABLE).getAll()
    return () => req.result as Entry[]
  }),
  async append(entries) {
    await transact([TABLE, OUTBOX], 'readwrite', (tx) => {
      const outbox = tx.objectStore(OUTBOX)
      addNew(tx, entries, (e) => outbox.put({ id: e.id }))
      return () => {}
    })
    announce?.postMessage('saved')
  },
  onChange(callback) {
    if (typeof BroadcastChannel === 'undefined') return () => {}
    const channel = new BroadcastChannel(CHANNEL) // hears other tabs, not its own posts
    channel.onmessage = callback
    return () => channel.close()
  },
  remote: () => transact([META], 'readonly', (tx) => get<Remote>(tx, META, 'remote')).then((r) => r ?? null),
  connect: (remote) => transact([TABLE, OUTBOX, META], 'readwrite', (tx) => {
    const meta = tx.objectStore(META)
    meta.put(remote, 'remote')
    meta.put(0, 'cursor')
    const outbox = tx.objectStore(OUTBOX)
    const keys = tx.objectStore(TABLE).getAllKeys() // a new Sheet may have none of it
    keys.onsuccess = () => keys.result.forEach((id) => outbox.put({ id }))
    return () => {}
  }),
  disconnect: () => transact([META], 'readwrite', (tx) => {
    tx.objectStore(META).delete('remote')
    tx.objectStore(META).delete('cursor')
    return () => {}
  }),
  waiting: () => transact([OUTBOX], 'readonly', (tx) => {
    const req = tx.objectStore(OUTBOX).count()
    return () => req.result
  }),
  syncIO: {
    outbox: () => transact([TABLE, OUTBOX], 'readonly', (tx) => {
      const entries: Entry[] = []
      const ids = tx.objectStore(OUTBOX).getAllKeys()
      ids.onsuccess = () => {
        for (const id of ids.result) {
          const req = tx.objectStore(TABLE).get(id)
          req.onsuccess = () => req.result && entries.push(req.result)
        }
      }
      return () => entries.sort((a, b) => (Date.parse(a.at) || 0) - (Date.parse(b.at) || 0))
    }),
    cursor: () => transact([META], 'readonly', (tx) => get<number>(tx, META, 'cursor')).then((c) => c ?? 0),
    async save({ received, confirmed, cursor }) {
      const added = await transact([TABLE, OUTBOX, META], 'readwrite', (tx) => {
        let n = 0
        addNew(tx, received, () => n++) // from the Sheet, so not queued to go back
        const outbox = tx.objectStore(OUTBOX)
        for (const id of confirmed) outbox.delete(id)
        tx.objectStore(META).put(cursor, 'cursor')
        tx.objectStore(META).put(new Date().toISOString(), 'synced')
        return () => n
      })
      if (added) announce?.postMessage('saved')
    },
  },
}
