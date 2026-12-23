import type { Category } from './model'

/**
 * Status colours, given out in order: the built-in statuses take the first four, each status
 * added in Settings the next one, starting over after 32. None is red, amber or green, so a
 * status never looks like a missed, partial or done mark. All are mid-tones that read in light and dark.
 */
export const PALETTE = [
  '#2f6fd6', '#8a4fd1', '#0e8f95', '#6b7280', '#d14fa8', '#4c51bf', '#0891c9', '#9d2f7a',
  '#5b7fe0', '#9b7be0', '#13a3b5', '#46637f', '#b65fcf', '#2a3f9e', '#c026a8', '#1aa5a0',
  '#6d6fd8', '#a0628c', '#1e6fa0', '#6a3fb0', '#c45a8f', '#3b5e9b', '#2ab0c8', '#5a3fd6',
  '#4b5563', '#8e3c8f', '#3f8fe6', '#7b52ab', '#26748a', '#d946ef', '#1d4ed8', '#8a7fa8',
] as const

export function colorOf(categories: Category[], id: string): string {
  const i = categories.findIndex((c) => c.id === id)
  return PALETTE[Math.max(i, 0) % PALETTE.length]!
}

/** For a style attribute: the element and its children draw with var(--c). */
export const colorStyle = (categories: Category[], id: string) => `--c: ${colorOf(categories, id)}`
