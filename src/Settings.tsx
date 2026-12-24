import { useEffect, useState } from 'preact/hooks'
import { dayOf, parseBackup } from './model'
import type { Category, Entry } from './model'
import { colorStyle } from './colors'
import { phoneCheck } from './pwa'
import type { PhoneCheck } from './pwa'
import { SyncSettings } from './SyncSettings'
import type { Sync } from './useSync'

declare const __BUILD__: string

/**
 * Export and import work and are tested, but stay hidden until they give proper feedback.
 * Opening the app with ?backup at the end of its address shows them.
 */
const SHOW_BACKUP = new URLSearchParams(location.search).has('backup')

type Props = {
  categories: Category[]
  entries: Entry[]
  onAddCategory(name: string): void
  onImport(e: Entry[]): void
  onError(e: string): void
  sync: Sync
}

export function Settings(p: Props) {
  return (
    <>
      <h1>Settings</h1>

      <h2>Statuses</h2>
      <p class="muted">Only Tracking habits are in the daily check-in. New statuses get the next colour.</p>
      <ul class="list statuses" aria-label="Statuses">
        {p.categories.map((c) => (
          <li key={c.id} style={colorStyle(p.categories, c.id)}>
            <span class="dot" />
            {c.name}
          </li>
        ))}
      </ul>
      <form
        class="inline"
        onSubmit={(e) => {
          e.preventDefault()
          const input = e.currentTarget.elements.namedItem('status') as HTMLInputElement
          const name = input.value.trim()
          if (name) p.onAddCategory(name) // empty or taken names are refused there
          input.value = ''
        }}
      >
        <input name="status" aria-label="New status" placeholder="New status" autocomplete="off" />
        <button type="submit">Add status</button>
      </form>

      <SyncSettings sync={p.sync} onError={p.onError} />

      <Data entries={p.entries} onImport={p.onImport} onError={p.onError} />
    </>
  )
}

function Data(p: { entries: Entry[]; onImport(e: Entry[]): void; onError(e: string): void }) {
  const [check, setCheck] = useState<PhoneCheck | null>(null)

  useEffect(() => {
    const refresh = () => phoneCheck().then(setCheck)
    refresh()
    navigator.serviceWorker?.ready.then(refresh)
  }, [])

  const exportFile = async () => {
    const name = `habits-${dayOf(new Date())}.json`
    const file = new File([JSON.stringify(p.entries, null, 1)], name, { type: 'application/json' })
    // Phones get the share sheet ("Save to Files"); everything else gets a normal download.
    if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [file] })) {
      try {
        return await navigator.share({ files: [file] })
      } catch (err) {
        if ((err as Error).name === 'AbortError') return // the user closed the share sheet
      }
    }
    const a = document.createElement('a')
    a.href = URL.createObjectURL(file)
    a.download = name
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 60_000)
  }

  const importFile = async (input: HTMLInputElement) => {
    const file = input.files?.[0]
    if (!file) return
    try {
      p.onImport(parseBackup(await file.text()))
    } catch (err) {
      p.onError(`Import failed, nothing was changed: ${(err as Error).message}`)
    }
    input.value = ''
  }

  const yes = (b: boolean) => (b ? '✓ yes' : '✗ no')
  return (
    <section>
      <h2>{SHOW_BACKUP ? 'Backup and phone check' : 'Phone check'}</h2>
      {SHOW_BACKUP && (
        <div class="buttons">
          <button type="button" onClick={exportFile}>Export</button>
          <label class="button">Import
            <input type="file" accept="application/json,.json" onChange={(e) => importFile(e.currentTarget)} />
          </label>
        </div>
      )}
      <dl>
        <dt>Running as installed app</dt><dd>{check && yes(check.installed)}</dd>
        <dt>Storage protected from cleanup</dt><dd>{check && yes(check.persistent)}</dd>
        <dt>Works offline</dt><dd>{check && yes(check.offline)}</dd>
        <dt>Entries stored</dt><dd>{p.entries.length}</dd>
        <dt>Version</dt><dd>{__BUILD__}</dd>
      </dl>
    </section>
  )
}
