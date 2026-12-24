import { useLayoutEffect, useRef, useState } from 'preact/hooks'
import { joinLink } from './sync'
import type { Sync, SyncStatus } from './useSync'

const SCRIPT_ON_GITHUB = 'https://github.com/MikiVanousek/habit-tracker/blob/main/apps-script/Code.gs'

function describe(s: SyncStatus): string {
  const waiting = s.waiting ? ` ${s.waiting} ${s.waiting === 1 ? 'change' : 'changes'} waiting.` : ''
  switch (s.state) {
    case 'syncing': return 'Syncing…'
    case 'synced': return `Synced at ${s.syncedAt?.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}.${waiting}`
    case 'offline': return `Offline.${waiting}`
    case 'failed': return `Sync failed: ${s.error}.${waiting}`
    default: return 'Connecting…'
  }
}

/** Settings › Sync: set up a Google Sheet, or show how syncing is going. */
export function SyncSettings({ sync, onError }: { sync: Sync; onError(e: string): void }) {
  const [link, setLink] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)
  const { status } = sync

  const copy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      onError('Could not copy. Select the text and copy it by hand.')
    }
  }

  if (!status.remote) {
    return (
      <section class="sync">
        <h2>Sync</h2>
        <p class="muted">Keep a copy in a Google Sheet you own, and use the app on more than one device. Set it up once, in about two minutes:</p>
        <ol class="steps">
          <li>Make a new Google Sheet: <a href="https://sheets.new" target="_blank" rel="noopener">sheets.new</a>.</li>
          <li>
            In the Sheet, open <b>Extensions › Apps Script</b>. Replace the code there with{' '}
            <button type="button" class="link" onClick={async () => copy((await import('../apps-script/Code.gs?raw')).default)}>
              {copied ? 'copied ✓' : 'this script'}
            </button>{' '}
            (<a href={SCRIPT_ON_GITHUB} target="_blank" rel="noopener">view it</a>) and save.
          </li>
          <li><b>Deploy › New deployment</b>, type <b>Web app</b>. Execute as <b>Me</b>, who has access <b>Anyone</b>. Deploy, allow access, and copy the web app URL.</li>
          <li>Paste it here.</li>
        </ol>
        <form
          class="inline"
          onSubmit={(e) => {
            e.preventDefault()
            const input = e.currentTarget.elements.namedItem('url') as HTMLInputElement
            sync.start(input.value).catch((err) => onError((err as Error).message))
          }}
        >
          <input name="url" aria-label="Web app address" placeholder="https://script.google.com/macros/s/…/exec" autocomplete="off" inputMode="url" />
          <button type="submit">Connect</button>
        </form>
        <p class="muted">Already syncing on another device? Open Settings there and use “Link for another device”.</p>
      </section>
    )
  }

  return (
    <section class="sync">
      <h2>Sync</h2>
      <p class={status.state === 'failed' ? 'sync-state failed' : 'sync-state muted'} role="status">{describe(status)}</p>
      <div class="buttons">
        <button type="button" onClick={() => sync.run()} disabled={status.state === 'syncing'}>Sync now</button>
        <button type="button" onClick={() => setLink(link ? null : joinLink(location.origin + location.pathname, status.remote!))}>
          Link for another device
        </button>
      </div>
      {link && (
        <div class="join-link">
          <p class="muted">Open this link on your other device. It holds the key to your Sheet: keep it private.</p>
          <div class="inline">
            <input readOnly aria-label="Join link" value={link} onFocus={(e) => e.currentTarget.select()} />
            <button type="button" onClick={() => copy(link)}>{copied ? 'Copied ✓' : 'Copy'}</button>
          </div>
        </div>
      )}
      <button type="button" class="link quiet" onClick={() => (setLink(null), sync.stop())}>Stop syncing</button>
    </section>
  )
}

/** Asked when the app is opened from a join link. */
export function JoinSync({ onAnswer }: { onAnswer(yes: boolean): void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const answer = useRef(false)
  useLayoutEffect(() => dialog.current?.showModal(), [])
  return (
    <dialog ref={dialog} class="confirm" aria-labelledby="join-title" onClose={() => onAnswer(answer.current)}>
      <form method="dialog" onSubmit={() => (answer.current = true)}>
        <h2 id="join-title">Sync with your other device?</h2>
        <p class="muted">This device will use the same Google Sheet. Everything on it is added to the Sheet, and everything in the Sheet comes here.</p>
        <div class="buttons">
          <button type="button" onClick={() => dialog.current?.close()}>Not now</button>
          <button type="submit" class="primary">Connect</button>
        </div>
      </form>
    </dialog>
  )
}
