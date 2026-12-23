import { useEffect, useState } from 'preact/hooks'
import { registerSW } from 'virtual:pwa-register'

/** Returns a function that installs the waiting update, or null when the app is current. */
export function useUpdate(): (() => void) | null {
  const [apply, setApply] = useState<(() => void) | null>(null)
  useEffect(() => {
    const updateSW = registerSW({
      onNeedRefresh: () => setApply(() => () => void updateSW(true)),
      onRegisteredSW(_url, reg) {
        // An installed app is usually resumed, not reopened, so ask for updates on every return.
        document.addEventListener('visibilitychange', () => {
          if (document.visibilityState === 'visible') reg?.update().catch(() => {}) // offline is fine
        })
      },
    })
  }, [])
  return apply
}

export type PhoneCheck = { installed: boolean; persistent: boolean; offline: boolean }

export async function phoneCheck(): Promise<PhoneCheck> {
  return {
    installed: matchMedia('(display-mode: standalone)').matches,
    persistent: (await navigator.storage?.persist?.()) ?? false,
    offline: !!(await navigator.serviceWorker?.getRegistration())?.active,
  }
}
