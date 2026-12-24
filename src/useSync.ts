import { useEffect, useRef, useState } from 'preact/hooks'
import type { LocalStore } from './store'
import { isScriptUrl, sync, SyncError } from './sync'
import type { Remote } from './sync'

export type SyncStatus = {
  remote: Remote | null
  state: 'off' | 'syncing' | 'synced' | 'offline' | 'failed'
  error?: string
  syncedAt?: Date
  waiting: number
}

/** One request to the Sheet's script. Plain text avoids the extra CORS request Apps Script can't answer. */
async function post(url: string, body: string): Promise<unknown> {
  const res = await fetch(url, { method: 'POST', body, headers: { 'Content-Type': 'text/plain;charset=utf-8' } })
  try {
    return await res.json()
  } catch {
    throw new SyncError('the address didn’t answer like the script. Is it deployed as a web app with access for Anyone?')
  }
}

const AFTER_CHANGE = 2000 // ms: taps in quick succession go in one sync

/**
 * Keeps this device and the Sheet in step: syncs on start, a moment after each change, when the
 * app comes back on screen and when the network returns. `onReceived` reloads from the database.
 */
export function useSync(store: LocalStore, onReceived: () => void) {
  const [status, setStatus] = useState<SyncStatus>({ remote: null, state: 'off', waiting: 0 })
  const running = useRef<Promise<string | undefined> | null>(null)
  const again = useRef(false)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const received = useRef(onReceived)
  received.current = onReceived

  const refresh = async (patch: Partial<SyncStatus>) => {
    const waiting = await store.waiting()
    setStatus((s) => ({ ...s, ...patch, waiting }))
  }

  /** Runs a sync now; if one is running, runs another right after it. Never throws: returns the error, if any. */
  const run = (): Promise<string | undefined> => {
    if (running.current) {
      again.current = true
      return running.current
    }
    const go = async () => {
      const remote = await store.remote()
      if (!remote) return void (await refresh({ remote: null, state: 'off', error: undefined }))
      setStatus((s) => ({ ...s, remote, state: 'syncing' }))
      try {
        const n = await sync(remote, { ...store.syncIO, post })
        if (n) received.current()
        await refresh({ state: 'synced', error: undefined, syncedAt: new Date() })
      } catch (err) {
        const offline = !(err instanceof SyncError) && !navigator.onLine
        await refresh(offline ? { state: 'offline' } : { state: 'failed', error: (err as Error).message })
        return offline ? undefined : (err as Error).message
      }
    }
    running.current = go().finally(() => {
      running.current = null
      if (again.current) (again.current = false), run()
    })
    return running.current
  }

  /** After a change: waits a moment so a burst of taps goes together. */
  const soon = () => {
    refresh({}) // shows the new change as waiting until it's sent
    clearTimeout(timer.current)
    timer.current = setTimeout(run, AFTER_CHANGE)
  }

  useEffect(() => {
    run()
    const onVisible = () => document.visibilityState === 'visible' && run()
    document.addEventListener('visibilitychange', onVisible)
    addEventListener('online', run)
    return () => {
      document.removeEventListener('visibilitychange', onVisible)
      removeEventListener('online', run)
      clearTimeout(timer.current)
    }
  }, [store])

  /** Connects to a Sheet. A new Sheet takes this device's key; a Sheet set up elsewhere needs its join link. */
  const connect = async (remote: Remote) => {
    await store.connect(remote)
    await running.current // a sync already under way finishes first
    if ((await run()) === 'wrong key') {
      await store.disconnect()
      await refresh({ remote: null, state: 'off', error: undefined })
      throw new Error('This Sheet is already used by another device. On that device, open Settings and use “Link for another device”.')
    }
  }

  return {
    status,
    soon,
    run,
    /** First device: a new key, made here. */
    start: (url: string) => {
      if (!isScriptUrl(url)) return Promise.reject(new Error('That isn’t a web app address. It looks like https://script.google.com/macros/s/…/exec'))
      return connect({ url: url.trim(), key: crypto.randomUUID() + crypto.randomUUID() })
    },
    /** Another device: the address and key from a join link. */
    join: connect,
    stop: async () => {
      await store.disconnect()
      await refresh({ remote: null, state: 'off', error: undefined })
    },
  }
}
export type Sync = ReturnType<typeof useSync>
