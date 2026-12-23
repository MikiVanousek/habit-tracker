import { useEffect, useState } from 'preact/hooks'

/**
 * Which screen is showing, kept in the browser history so the phone's back gesture moves
 * through the app. The history only ever looks like:
 *   Tracking  →  Explore or a habit's details  →  (from Explore) a habit's details
 * so Back from anywhere reaches Tracking within two steps, and Back on Tracking leaves the app.
 */
export type Tab = 'tracking' | 'explore'
export type Screen = { tab: Tab; openId: string | null; depth: number }

const ROOT: Screen = { tab: 'tracking', openId: null, depth: 0 }

function current(): Screen {
  const s = history.state as Partial<Screen> | null
  return s && (s.tab === 'tracking' || s.tab === 'explore') && typeof s.depth === 'number'
    ? { tab: s.tab, openId: s.openId ?? null, depth: s.depth }
    : ROOT
}

export function useScreen() {
  // After a reload the history still holds the screen, so it is picked up again.
  const [screen, setScreen] = useState(() => {
    const s = current()
    history.replaceState(s, '')
    return s
  })

  useEffect(() => {
    const onPop = () => {
      setScreen(current())
      scrollTo(0, 0)
    }
    addEventListener('popstate', onPop)
    return () => removeEventListener('popstate', onPop)
  }, [])

  const go = (s: Screen, replace = false) => {
    if (replace) history.replaceState(s, '')
    else history.pushState(s, '')
    setScreen(s)
    scrollTo(0, 0)
  }

  return {
    screen,
    openDetails: (id: string) => go({ tab: screen.tab, openId: id, depth: screen.depth + 1 }),
    /** The app's Back button does exactly what the back gesture does. */
    back: () => history.back(),
    showTab(tab: Tab) {
      const { depth } = screen
      if (tab === 'tracking') {
        if (depth > 0) history.go(-depth) // back to the start, so tabs never pile up
      } else if (screen.tab === 'explore') {
        if (depth > 1) history.back() // from Explore's details back to Explore
      } else {
        go({ tab: 'explore', openId: null, depth: 1 }, depth > 0) // from Tracking's details: replace them
      }
    },
  }
}
