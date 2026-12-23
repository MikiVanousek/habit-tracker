import type { Entry } from './model'

/** The only file that touches storage. Cloud sync, if added, sits beside this, not instead of it. */
export interface LocalStore {
  load(): Promise<Entry[]>
  append(entries: Entry[]): Promise<void> // entries with a known id are left unchanged
}

export const DB = 'miki-habit-tracker' // every project on <user>.github.io shares one origin, so keep this unique
export const TABLE = 'entries'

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
      for (const e of entries) {
        // Never overwrite: skip ids that are already stored.
        const known = table.getKey(e.id)
        known.onsuccess = () => {
          if (known.result === undefined) table.add(e)
        }
      }
      tx.oncomplete = () => resolve()
      tx.onabort = () => reject(tx.error)
    })
  },
}
