import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'
import { start } from './helpers'

// Sample "today" is Wednesday 23 December 2026. Every sample habit is daily.

const day = (page: Page, label: string) => page.getByRole('listitem', { name: label, exact: true })
const repeats = (page: Page) => page.getByRole('combobox', { name: 'Repeats' })
const dayToggle = (page: Page, name: string) => page.getByRole('group', { name: 'Days' }).getByRole('button', { name })

test('a new habit on certain days is not in today’s check-in when today is not one of them', async ({ page }) => {
  await start(page)
  await page.getByRole('tab', { name: 'Explore' }).tap()
  await page.getByRole('button', { name: 'New habit' }).tap()
  await page.getByRole('textbox', { name: 'Name' }).fill('Swim')
  await expect(repeats(page)).toHaveValue('daily')
  await repeats(page).selectOption({ label: 'On certain days' })
  await expect(dayToggle(page, 'Wednesday')).toHaveAttribute('aria-pressed', 'true') // starts with today
  await dayToggle(page, 'Monday').tap()
  await dayToggle(page, 'Friday').tap()
  await dayToggle(page, 'Wednesday').tap()
  await page.getByRole('button', { name: 'Save' }).tap()

  await page.getByRole('tab', { name: 'Tracking' }).tap()
  await expect(page.getByRole('group', { name: 'Read' })).toBeVisible()
  await expect(page.getByRole('group', { name: 'Swim' })).toHaveCount(0)

  await page.getByRole('tab', { name: 'Explore' }).tap()
  await page.getByRole('listitem', { name: 'Swim' }).getByRole('button').tap()
  await expect(repeats(page)).toHaveValue('days')
  await expect(dayToggle(page, 'Monday')).toHaveAttribute('aria-pressed', 'true')
  await expect(dayToggle(page, 'Wednesday')).toHaveAttribute('aria-pressed', 'false')
  await expect(day(page, '23 December: rest day')).toBeVisible()
})

test('changing a habit’s schedule takes it out of today, and back', async ({ page }) => {
  await start(page)
  await page.getByRole('button', { name: 'Run', exact: true }).tap()
  await repeats(page).selectOption({ label: 'On certain days' }) // Wednesday only
  await dayToggle(page, 'Thursday').tap()
  await dayToggle(page, 'Wednesday').tap()
  await expect(day(page, '23 December: rest day')).toBeVisible()
  await expect(day(page, '22 December: not marked')).toBeVisible() // the past keeps the old schedule
  await page.getByRole('button', { name: 'Back' }).tap()
  await expect(page.getByRole('group', { name: 'Run' })).toHaveCount(0)
  await page.reload()
  await expect(page.getByRole('group', { name: 'Run' })).toHaveCount(0)

  await page.getByRole('tab', { name: 'Explore' }).tap()
  await page.getByRole('listitem', { name: 'Run' }).getByRole('button').tap()
  await repeats(page).selectOption({ label: 'Every few days' })
  await expect(page.getByRole('spinbutton', { name: 'Every how many days' })).toHaveValue('2')
  await page.getByRole('tab', { name: 'Tracking' }).tap()
  await expect(page.getByRole('group', { name: 'Run' })).toBeVisible() // counts from today
})

test('with nothing due, the check-in says so', async ({ page }) => {
  await start(page, [
    { v: 1, id: 'a', at: '2026-12-01T00:00:00.000Z', kind: 'habit', habitId: 'swim', name: 'Swim', day: '2026-12-01' },
    { v: 1, id: 'b', at: '2026-12-01T00:00:01.000Z', kind: 'set', habitId: 'swim', schedule: 'days:1', day: '2026-12-01' },
  ])
  await expect(page.getByRole('status')).toHaveText('Nothing due today')
})
