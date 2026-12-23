import { useEffect, useRef, useState } from 'preact/hooks'

/**
 * Which screen is showing, kept in the browser history so the phone's back gesture moves
 * through the app. The history only ever looks like:
 *   Tracking  →  another tab, or a habit's details  →  (from Explore) details or New habit
 * so Back from anywhere reaches Tracking within two steps, and Back on Tracking leaves the app.
 */
export type Tab = 'tracking' | 'explore' | 'settings'
export type Screen = { tab: Tab; openId: string | null; adding: boolean; depth: number }

const TABS: readonly unknown[] = ['tracking', 'explore', 'settings']
const ROOT: Screen = { tab: 'tracking', openId: null, adding: false, depth: 0 }

function current(): Screen {
  const s = history.state as Partial<Screen> | null
  return s && TABS.includes(s.tab) && typeof s.depth === 'number'
    ? { tab: s.tab!, openId: s.openId ?? null, adding: !!s.adding, depth: s.depth }
    : ROOT
}

export function useScreen() {
  const pending = useRef<Screen | null>(null) // a screen to show once a history.back() has landed
  // After a reload the history still holds the screen, so it is picked up again.
  const [screen, setScreen] = useState(() => {
    const s = current()
    history.replaceState(s, '')
    return s
  })

  useEffect(() => {
    const onPop = () => {
      if (pending.current) {
        history.replaceState(pending.current, '')
        pending.current = null
      }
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
  const deeper = (s: Partial<Screen>) => go({ ...screen, openId: null, adding: false, ...s, depth: screen.depth + 1 })

  return {
    screen,
    openDetails: (id: string) => deeper({ openId: id }),
    openNew: () => deeper({ adding: true }),
    /** The app's Back button does exactly what the back gesture does. */
    back: () => history.back(),
    showTab(tab: Tab) {
      const { depth } = screen
      const top: Screen = { ...ROOT, tab, depth: 1 }
      if (tab === 'tracking') {
        if (depth > 0) history.go(-depth) // back to the start, so tabs never pile up
      } else if (screen.tab === tab) {
        if (depth > 1) history.back() // from a tab's inner screen back to the tab
      } else if (depth <= 1) {
        go(top, depth === 1) // replace the other tab (or Tracking's details) rather than stack on it
      } else {
        pending.current = top // two deep in another tab: step back one, then swap that tab for this one
        history.back()
      }
    },
  }
}
