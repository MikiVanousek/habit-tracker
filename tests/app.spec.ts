import { readFile } from 'node:fs/promises'
import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'
import type { Entry } from '../src/model'

const habit = (habitId: string, name: string): Entry => ({
  v: 1, id: `h-${habitId}`, at: '2026-12-01T00:00:00.000Z', kind: 'habit', habitId, name,
})
const START = [habit('read', 'Read'), habit('run', 'Run')]

/** Every test begins from an explicit database and a fixed time. */
async function start(page: Page, db: Entry[] = START, now = '2026-12-23T12:00:00+09:00') {
  await page.clock.install({ time: new Date(now) })
  await page.goto('/')
  await importDb(page, JSON.stringify(db))
  await expect(page.getByRole('group')).toHaveCount(db.filter((e) => e.kind === 'habit').length)
}
const importDb = (page: Page, text: string) =>
  page.locator('input[type=file]').setInputFiles({ name: 'db.json', mimeType: 'application/json', buffer: Buffer.from(text) })

const button = (page: Page, habit: string, label: string) =>
  page.getByRole('group', { name: habit }).getByRole('button', { name: label })
const selected = (page: Page, habit: string) =>
  page.getByRole('group', { name: habit }).locator('button[aria-pressed=true]')

test('marks survive a reload, and unmarked stays different from missed', async ({ page }) => {
  await start(page)
  await button(page, 'Read', 'Partial').tap()
  await expect(selected(page, 'Read')).toHaveAccessibleName('Partial')
  await page.reload()
  await expect(selected(page, 'Read')).toHaveAccessibleName('Partial')
  await expect(selected(page, 'Run')).toHaveCount(0)
  await expect(page.getByText('1 left to mark')).toBeVisible()
})

test('the latest tap wins, and tapping again clears', async ({ page }) => {
  await start(page)
  await button(page, 'Read', 'Missed').tap()
  await button(page, 'Read', 'Done').tap()
  await expect(selected(page, 'Read')).toHaveAccessibleName('Done')
  await button(page, 'Read', 'Done').tap()
  await expect(selected(page, 'Read')).toHaveCount(0)
})

test('an app left open overnight moves to the new day', async ({ page }) => {
  await start(page, START, '2026-12-23T23:58:00+09:00')
  await button(page, 'Read', 'Done').tap()
  await page.clock.runFor('05:00')
  await expect(page.getByRole('heading', { name: 'Thursday 24 December' })).toBeVisible()
  await expect(selected(page, 'Read')).toHaveCount(0)
})

test('a new habit is still there after an immediate reload', async ({ page }) => {
  await start(page, [])
  await page.getByLabel('New habit').fill('Stretch')
  await page.getByRole('button', { name: 'Add' }).tap()
  await expect(page.getByRole('group', { name: 'Stretch' })).toBeVisible()
  await page.reload()
  await expect(page.getByRole('group', { name: 'Stretch' })).toBeVisible()
})

test('export then import restores everything, and importing twice is harmless', async ({ page, browser }) => {
  await start(page)
  await button(page, 'Read', 'Done').tap()
  // Force the download path; the phone share sheet cannot be automated.
  await page.evaluate(() => Object.defineProperty(navigator, 'canShare', { value: () => false }))
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Export' }).tap()
  const text = await readFile(await (await download).path(), 'utf8')

  const other = await (await browser.newContext()).newPage()
  await start(other, JSON.parse(text))
  await importDb(other, text)
  await expect(selected(other, 'Read')).toHaveAccessibleName('Done')
  await expect(other.locator('dt:text("Entries stored") + dd')).toHaveText('3')
})

test('a broken import is refused and changes nothing', async ({ page }) => {
  await start(page)
  await importDb(page, '[{"v":99}]')
  await expect(page.getByRole('alert')).toContainText('nothing was changed')
  await expect(page.getByRole('group')).toHaveCount(2)
})

test('opens and saves with no network', async ({ page, context }) => {
  await start(page)
  await page.evaluate(() => navigator.serviceWorker.ready)
  await context.setOffline(true)
  await page.reload()
  await button(page, 'Read', 'Done').tap()
  await expect(selected(page, 'Read')).toHaveAccessibleName('Done')
  await page.reload()
  await expect(selected(page, 'Read')).toHaveAccessibleName('Done')
})
