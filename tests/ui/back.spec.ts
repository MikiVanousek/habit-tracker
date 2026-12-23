import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'
import { start } from './helpers'

// The phone's back gesture is the browser's Back. It should move through the app like the
// app's own Back button, and only leave the app from the Tracking tab.

const tracking = (page: Page) => expect(page.getByRole('heading', { name: 'Wednesday 23 December' })).toBeVisible()
const explore = (page: Page) => expect(page.getByRole('heading', { name: 'Explore' })).toBeVisible()
const details = (page: Page, name: string) => expect(page.getByRole('heading', { level: 1, name })).toBeVisible()
const left = (page: Page) => expect(page).toHaveURL('about:blank') // before the app, in a test

test('back from details on Tracking returns to Tracking, then leaves the app', async ({ page }) => {
  await start(page)
  await page.getByRole('button', { name: 'Read', exact: true }).tap()
  await details(page, 'Read')
  await page.goBack()
  await tracking(page)
  await page.goBack()
  await left(page)
})

test('back from Explore details returns to Explore, then to Tracking', async ({ page }) => {
  await start(page)
  await page.getByRole('tab', { name: 'Explore' }).tap()
  await page.getByRole('group', { name: 'Show' }).getByRole('button', { name: 'Queue' }).tap()
  await page.getByRole('listitem', { name: 'Stretch' }).getByRole('button').tap()
  await details(page, 'Stretch')
  await page.goBack()
  await explore(page)
  await expect(page.getByRole('listitem')).toHaveCount(1) // the Queue filter is still on
  await page.goBack()
  await tracking(page)
  await page.goBack()
  await left(page)
})

test("the app's own Back button leaves no extra steps behind", async ({ page }) => {
  await start(page)
  for (let i = 0; i < 3; i++) {
    await page.getByRole('button', { name: 'Read', exact: true }).tap()
    await page.getByRole('button', { name: 'Back' }).tap()
    await tracking(page)
  }
  await page.goBack()
  await left(page)
})

test('tabs never pile up: Back from any tab goes to Tracking, then leaves', async ({ page }) => {
  await start(page)
  for (let i = 0; i < 3; i++) {
    await page.getByRole('tab', { name: 'Explore' }).tap()
    await page.getByRole('tab', { name: 'Tracking' }).tap()
  }
  await page.getByRole('tab', { name: 'Explore' }).tap()
  await page.getByRole('listitem', { name: 'Run' }).getByRole('button').tap()
  await page.getByRole('tab', { name: 'Tracking' }).tap() // straight out of details
  await tracking(page)
  await page.goBack()
  await left(page)
})

test('switching to Explore from Tracking details, Back goes to Tracking', async ({ page }) => {
  await start(page)
  await page.getByRole('button', { name: 'Read', exact: true }).tap()
  await page.getByRole('tab', { name: 'Explore' }).tap()
  await explore(page)
  await page.goBack()
  await tracking(page)
})

test('a reload keeps the open details, and Back still works after it', async ({ page }) => {
  await start(page)
  await page.getByRole('button', { name: 'Read', exact: true }).tap()
  await page.reload()
  await details(page, 'Read')
  await page.goBack()
  await tracking(page)
})

test('Back from Settings goes to Tracking', async ({ page }) => {
  await start(page)
  await page.getByRole('tab', { name: 'Explore' }).tap()
  await page.getByRole('listitem', { name: 'Run' }).getByRole('button').tap()
  await page.getByRole('tab', { name: 'Settings' }).tap()
  await expect(page.getByRole('heading', { name: 'Settings' })).toBeVisible()
  await page.goBack()
  await tracking(page)
})
