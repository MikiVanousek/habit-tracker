import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'
import { start } from './helpers'

// Sample: Read, Run, Journal are Tracking; No sugar is Acquired; Meditate is Dropped; Stretch is in the Queue.

async function explore(page: Page) {
  await start(page)
  await page.getByRole('tab', { name: 'Explore' }).tap()
}
const chip = (page: Page, name: string) => page.getByRole('group', { name: 'Show' }).getByRole('button', { name })
/** The habit names listed, top to bottom. */
const listed = (page: Page) =>
  expect.poll(() =>
    page.getByRole('list', { name: 'Habits' }).getByRole('listitem').evaluateAll((els) => els.map((e) => e.getAttribute('aria-label'))),
  )

test('Explore lists every habit, with All selected', async ({ page }) => {
  await explore(page)
  await expect(page.getByRole('group', { name: 'Show' }).getByRole('button')).toHaveText(['All', 'Tracking', 'Queue', 'Acquired', 'Dropped'])
  await expect(chip(page, 'All')).toHaveAttribute('aria-pressed', 'true')
  await listed(page).toEqual(['Read', 'Run', 'No sugar', 'Meditate', 'Journal', 'Stretch'])
  // With everything mixed together, each row says which state it is in.
  await expect(page.getByRole('listitem', { name: 'No sugar' })).toContainText('Acquired')
})

test('the chips filter by state', async ({ page }) => {
  await explore(page)
  await chip(page, 'Tracking').tap()
  await expect(chip(page, 'Tracking')).toHaveAttribute('aria-pressed', 'true')
  await expect(chip(page, 'All')).toHaveAttribute('aria-pressed', 'false')
  await listed(page).toEqual(['Read', 'Run', 'Journal'])
  await chip(page, 'Queue').tap()
  await listed(page).toEqual(['Stretch'])
  await chip(page, 'Acquired').tap()
  await listed(page).toEqual(['No sugar'])
  await chip(page, 'Dropped').tap()
  await listed(page).toEqual(['Meditate'])
  await chip(page, 'All').tap()
  await listed(page).toEqual(['Read', 'Run', 'No sugar', 'Meditate', 'Journal', 'Stretch'])
})

test('the chosen filter is kept when switching tabs', async ({ page }) => {
  await explore(page)
  await chip(page, 'Queue').tap()
  await page.getByRole('tab', { name: 'Tracking' }).tap()
  await page.getByRole('tab', { name: 'Explore' }).tap()
  await listed(page).toEqual(['Stretch'])
})

test('a new habit goes into the Queue, or into the state being shown', async ({ page }) => {
  await explore(page)
  await page.getByLabel('New habit').fill('Floss')
  await page.getByRole('button', { name: 'Add' }).tap()
  await expect(page.getByRole('listitem', { name: 'Floss' })).toContainText('Queue')

  await chip(page, 'Tracking').tap()
  await page.getByLabel('New habit').fill('Walk')
  await page.getByRole('button', { name: 'Add' }).tap()
  await listed(page).toEqual(['Read', 'Run', 'Journal', 'Walk'])
  await page.getByRole('tab', { name: 'Tracking' }).tap()
  await expect(page.getByRole('group', { name: 'Walk' })).toBeVisible()
  await expect(page.getByRole('group', { name: 'Floss' })).toHaveCount(0)
})

test('an empty filter says so', async ({ page }) => {
  await start(page, [])
  await page.getByRole('tab', { name: 'Explore' }).tap()
  await expect(page.getByText('No habits yet. Add one below.')).toBeVisible()
  await chip(page, 'Dropped').tap()
  await expect(page.getByText('No dropped habits.')).toBeVisible()
})
