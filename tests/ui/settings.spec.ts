import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'
import { addHabit, start } from './helpers'

const settings = async (page: Page) => {
  await start(page)
  await page.getByRole('tab', { name: 'Settings' }).tap()
}
const statuses = (page: Page) => page.getByRole('list', { name: 'Statuses' }).getByRole('listitem')
/** The colour a status is drawn in, read from the element's --c custom property. */
const colour = (page: Page, selector: ReturnType<Page['locator']>) =>
  selector.evaluate((el) => getComputedStyle(el).getPropertyValue('--c').trim())

test('Settings holds the phone check and version', async ({ page }) => {
  await settings(page)
  await expect(page.getByText('Storage protected from cleanup')).toBeVisible()
  await expect(page.getByText('Version')).toBeVisible()
  await page.getByRole('tab', { name: 'Explore' }).tap()
  await expect(page.getByText('Storage protected from cleanup')).toHaveCount(0)
})

test('a status added in Settings can be used everywhere', async ({ page }) => {
  await settings(page)
  await expect(statuses(page)).toHaveText(['Tracking', 'Queue', 'Acquired', 'Dropped'])
  await page.getByRole('textbox', { name: 'New status' }).fill('Someday')
  await page.getByRole('button', { name: 'Add status' }).tap()
  await expect(statuses(page)).toHaveText(['Tracking', 'Queue', 'Acquired', 'Dropped', 'Someday'])

  await addHabit(page, 'Learn piano', { status: 'Someday' })
  await expect(page.getByRole('listitem', { name: 'Learn piano' })).toContainText('Someday')
  await page.getByRole('group', { name: 'Show' }).getByRole('button', { name: 'Someday' }).tap()
  await expect(page.getByRole('list', { name: 'Habits' }).getByRole('listitem')).toHaveText(['Learn piano'])
  await page.reload()
  await page.getByRole('tab', { name: 'Settings' }).tap()
  await expect(statuses(page)).toHaveCount(5)
})

test('an empty or repeated status name is not added', async ({ page }) => {
  await settings(page)
  for (const name of ['  ', 'queue']) {
    await page.getByRole('textbox', { name: 'New status' }).fill(name)
    await page.getByRole('button', { name: 'Add status' }).tap()
  }
  await expect(statuses(page)).toHaveCount(4)
})

test('colours come from a list of 32, in order, then repeat', async ({ page }) => {
  await settings(page)
  for (let i = 5; i <= 33; i++) {
    await page.getByRole('textbox', { name: 'New status' }).fill(`Status ${i}`)
    await page.getByRole('button', { name: 'Add status' }).tap()
  }
  await expect(statuses(page)).toHaveCount(33)
  const all = await statuses(page).evaluateAll((els) => els.map((e) => getComputedStyle(e).getPropertyValue('--c').trim()))
  expect(new Set(all.slice(0, 32)).size).toBe(32) // all different
  expect(all[32]).toBe(all[0]) // the 33rd starts over
})

test('status colours differ from the done, partial and missed colours', async ({ page }) => {
  await start(page)
  const marks = await page.evaluate(() =>
    ['--done', '--partial', '--missed'].map((v) => getComputedStyle(document.documentElement).getPropertyValue(v).trim()),
  )
  await page.getByRole('tab', { name: 'Settings' }).tap()
  const used = await statuses(page).evaluateAll((els) => els.map((e) => getComputedStyle(e).getPropertyValue('--c').trim()))
  for (const c of used) expect(marks).not.toContain(c)
})

test('each habit tag, filter chip and status share one colour', async ({ page }) => {
  await start(page)
  await page.getByRole('tab', { name: 'Explore' }).tap()
  const tag = page.getByRole('listitem', { name: 'No sugar' }).locator('.tag')
  const chip = page.getByRole('group', { name: 'Show' }).getByRole('button', { name: 'Acquired' })
  const tagColour = await colour(page, tag)
  expect(tagColour).not.toBe('')
  expect(await colour(page, chip)).toBe(tagColour)
  expect(await colour(page, page.getByRole('listitem', { name: 'Read' }).locator('.tag'))).not.toBe(tagColour)
})
