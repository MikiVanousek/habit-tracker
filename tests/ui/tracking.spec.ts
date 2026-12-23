import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'
import { button, start } from './helpers'

// Sample today: Read, Run and Journal are Tracking. Read is already marked done; Run and Journal are not.

const rows = (page: Page, list: string) => page.getByRole('list', { name: list }).getByRole('group')
/** The habit names in a list, top to bottom. */
const names = (page: Page, list: string) =>
  expect.poll(() => rows(page, list).evaluateAll((els) => els.map((e) => e.getAttribute('aria-label'))))

test('the app opens on the Tracking tab, at the bottom of the screen', async ({ page }) => {
  await start(page)
  const tabs = page.getByRole('tablist')
  // Three tabs, shown as icons, each still named for screen readers and tests.
  await expect(tabs.getByRole('tab')).toHaveCount(3)
  for (const name of ['Tracking', 'Explore', 'Settings']) await expect(tabs.getByRole('tab', { name })).toBeVisible()
  await expect(tabs.locator('svg')).toHaveCount(3)
  await expect(tabs.getByRole('tab', { name: 'Tracking' })).toHaveAttribute('aria-selected', 'true')
  const box = (await tabs.boundingBox())!
  expect(box.y + box.height).toBeCloseTo(page.viewportSize()!.height, 0)
})

test('only Tracking habits are listed: unmarked on top, marked below', async ({ page }) => {
  await start(page)
  await names(page, 'To mark').toEqual(['Run', 'Journal'])
  await names(page, 'Marked today').toEqual(['Read'])
  await expect(page.getByRole('group', { name: 'Stretch' })).toHaveCount(0) // Queue
  await expect(page.getByRole('group', { name: 'No sugar' })).toHaveCount(0) // Acquired
  await expect(page.getByRole('group', { name: 'Meditate' })).toHaveCount(0) // Dropped
})

test('marking a habit moves it down, in the same order as above', async ({ page }) => {
  await start(page)
  await button(page, 'Journal', 'Done').tap()
  await names(page, 'To mark').toEqual(['Run'])
  await names(page, 'Marked today').toEqual(['Read', 'Journal'])
  await button(page, 'Run', 'Missed').tap()
  await expect(rows(page, 'To mark')).toHaveCount(0)
  await names(page, 'Marked today').toEqual(['Read', 'Run', 'Journal'])
  await expect(page.getByText('Done for today')).toBeVisible()
})

test('clearing a mark moves the habit back up', async ({ page }) => {
  await start(page)
  await button(page, 'Read', 'Done').tap() // tapping the selected button clears it
  await names(page, 'To mark').toEqual(['Read', 'Run', 'Journal'])
})

test('the partial button only shows when the habit says what partial means', async ({ page }) => {
  await start(page)
  await expect(button(page, 'Read', 'Partial')).toBeVisible() // "A few pages"
  await expect(button(page, 'Run', 'Partial')).toHaveCount(0) // no partial criteria
  await expect(button(page, 'Run', 'Done')).toBeVisible()
  await expect(button(page, 'Run', 'Missed')).toBeVisible()
})

test('a habit colours in with its mark once it is finished', async ({ page }) => {
  await start(page)
  await expect(page.getByRole('group', { name: 'Read' })).toHaveClass(/\bdone\b/)
  await expect(page.getByRole('group', { name: 'Run' })).not.toHaveClass(/\b(done|partial|missed)\b/)
  await button(page, 'Run', 'Missed').tap()
  await expect(page.getByRole('group', { name: 'Run' })).toHaveClass(/\bmissed\b/)
})

test('a finished day gets its title: done for today, nothing missed, perfect day', async ({ page }) => {
  await start(page)
  const line = page.getByRole('status')
  await expect(line).toHaveText('2 left to mark')
  await button(page, 'Run', 'Missed').tap()
  await button(page, 'Journal', 'Done').tap()
  await expect(line).toHaveText('Done for today')
  await button(page, 'Run', 'Done').tap()
  await expect(line).toHaveText('Perfect day')
  await button(page, 'Read', 'Partial').tap()
  await expect(line).toHaveText('Nothing missed')
  await button(page, 'Read', 'Partial').tap() // cleared: not finished any more
  await expect(line).toHaveText('1 left to mark')
})

test('a fanfare plays when the day becomes perfect, and not again on reopening', async ({ page }) => {
  // Count sounds started, instead of listening.
  await page.addInitScript(() => {
    const w = window as unknown as { played: number; AudioContext: typeof AudioContext }
    w.played = 0
    const Real = w.AudioContext
    w.AudioContext = class extends Real {
      createOscillator() {
        const o = super.createOscillator()
        const start = o.start.bind(o)
        o.start = (...a: [number?]) => (w.played++, start(...a))
        return o
      }
    }
  })
  const played = () => page.evaluate(() => (window as unknown as { played: number }).played)
  await start(page)
  await button(page, 'Run', 'Missed').tap()
  await button(page, 'Journal', 'Done').tap()
  expect(await played()).toBe(0) // done for today, but not perfect
  await button(page, 'Run', 'Done').tap()
  await expect.poll(played).toBeGreaterThan(0)
  await page.reload()
  await expect(page.getByRole('status')).toHaveText('Perfect day')
  await page.waitForTimeout(300)
  expect(await played()).toBe(0)
})
