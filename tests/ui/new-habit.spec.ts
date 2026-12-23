import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'
import { addHabit, start } from './helpers'

const plus = (page: Page) => page.getByRole('button', { name: 'New habit' })
const field = (page: Page, label: string) => page.getByRole('button', { name: new RegExp(`^${label}:`) })

test('a + button floats at the bottom of Explore, above the tabs', async ({ page }) => {
  await start(page)
  await expect(plus(page)).toHaveCount(0) // only on Explore
  await page.getByRole('tab', { name: 'Explore' }).tap()
  const button = (await plus(page).boundingBox())!
  const tabs = (await page.getByRole('tablist').boundingBox())!
  expect(button.y + button.height).toBeLessThanOrEqual(tabs.y)
  expect(button.y).toBeGreaterThan(page.viewportSize()!.height / 2)
})

test('the New habit screen takes every detail, and saving adds the habit', async ({ page }) => {
  await start(page)
  await addHabit(page, 'Floss', { status: 'Tracking', done: 'Every tooth', partial: 'Front teeth', notes: 'After brushing.' })
  await expect(page.getByRole('heading', { name: 'Explore' })).toBeVisible()
  await page.getByRole('listitem', { name: 'Floss' }).getByRole('button').tap()
  await expect(field(page, 'Done means')).toContainText('Every tooth')
  await expect(field(page, 'Partial means')).toContainText('Front teeth')
  await expect(field(page, 'Notes')).toContainText('After brushing.')
  await page.getByRole('tab', { name: 'Tracking' }).tap()
  await expect(page.getByRole('group', { name: 'Floss' }).getByRole('button', { name: 'Partial' })).toBeVisible()
})

test('a new habit starts in the status being shown, or Tracking when showing all', async ({ page }) => {
  await start(page)
  await page.getByRole('tab', { name: 'Explore' }).tap()
  await plus(page).tap()
  await expect(page.getByRole('combobox', { name: 'Status' })).toHaveValue('tracking')
  await page.getByRole('button', { name: 'Back' }).tap()
  await page.getByRole('group', { name: 'Show' }).getByRole('button', { name: 'Acquired' }).tap()
  await plus(page).tap()
  await expect(page.getByRole('combobox', { name: 'Status' })).toHaveValue('acquired')
})

test('Save needs a name; Back adds nothing', async ({ page }) => {
  await start(page)
  await page.getByRole('tab', { name: 'Explore' }).tap()
  await plus(page).tap()
  await expect(page.getByRole('heading', { level: 1, name: 'New habit' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Save' })).toBeDisabled()
  await page.getByRole('textbox', { name: 'Name' }).fill('Nap')
  await page.getByRole('button', { name: 'Back' }).tap()
  await expect(page.getByRole('listitem', { name: 'Nap' })).toHaveCount(0)
  await expect(page.getByRole('list', { name: 'Habits' }).getByRole('listitem')).toHaveCount(6)
})

test('the back gesture leaves the New habit screen too', async ({ page }) => {
  await start(page)
  await page.getByRole('tab', { name: 'Explore' }).tap()
  await plus(page).tap()
  await page.goBack()
  await expect(page.getByRole('heading', { name: 'Explore' })).toBeVisible()
})
