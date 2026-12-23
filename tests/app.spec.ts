import { readFile } from 'node:fs/promises'
import { expect, test } from '@playwright/test'
import { SAMPLE } from './sample'
import { button, importDb, selected, start } from './helpers'

// Export and import are hidden in the UI (SHOW_BACKUP in src/App.tsx); their tests come back with them.
const backupHidden = true

test('marks survive a reload, and unmarked stays different from missed', async ({ page }) => {
  await start(page)
  await button(page, 'Read', 'Partial').tap() // was done
  await expect(selected(page, 'Read')).toHaveAccessibleName('Partial')
  await page.reload()
  await expect(selected(page, 'Read')).toHaveAccessibleName('Partial')
  await expect(selected(page, 'Journal')).toHaveCount(0)
  await expect(page.getByText('2 left to mark')).toBeVisible()
})

test('the latest tap wins, and tapping again clears', async ({ page }) => {
  await start(page)
  await button(page, 'Run', 'Missed').tap()
  await button(page, 'Run', 'Done').tap()
  await expect(selected(page, 'Run')).toHaveAccessibleName('Done')
  await button(page, 'Run', 'Done').tap()
  await expect(selected(page, 'Run')).toHaveCount(0)
})

test('an app left open overnight moves to the new day', async ({ page }) => {
  await start(page, SAMPLE, '2026-12-23T23:58:00+09:00')
  await expect(selected(page, 'Read')).toHaveAccessibleName('Done')
  await page.clock.runFor('05:00')
  await expect(page.getByRole('heading', { name: 'Thursday 24 December' })).toBeVisible()
  await expect(selected(page, 'Read')).toHaveCount(0)
})

test('a new habit is still there after an immediate reload', async ({ page }) => {
  await start(page, [])
  await page.getByRole('tab', { name: 'Explore' }).tap()
  await page.getByLabel('New habit').fill('Stretch')
  await page.getByRole('button', { name: 'Add' }).tap()
  await expect(page.getByRole('listitem', { name: 'Stretch' })).toBeVisible()
  await page.reload()
  await page.getByRole('tab', { name: 'Explore' }).tap()
  await expect(page.getByRole('listitem', { name: 'Stretch' })).toContainText('Queue')
})

test('export then import restores everything, and importing twice is harmless', async ({ page, browser }) => {
  test.skip(backupHidden, 'backup is hidden in the UI')
  await start(page)
  await button(page, 'Run', 'Done').tap()
  // Force the download path; the phone share sheet cannot be automated.
  await page.evaluate(() => Object.defineProperty(navigator, 'canShare', { value: () => false }))
  const download = page.waitForEvent('download')
  await page.getByRole('tab', { name: 'Explore' }).tap()
  await page.getByRole('button', { name: 'Export' }).tap()
  const text = await readFile(await (await download).path(), 'utf8')

  const other = await (await browser.newContext()).newPage()
  await start(other, JSON.parse(text))
  await importDb(other, text)
  await expect(selected(other, 'Run')).toHaveAccessibleName('Done')
  await other.getByRole('tab', { name: 'Explore' }).tap()
  await expect(other.locator('dt:text("Entries stored") + dd')).toHaveText(String(SAMPLE.length + 1))
})

test('a broken import is refused and changes nothing', async ({ page }) => {
  test.skip(backupHidden, 'backup is hidden in the UI')
  await start(page)
  await importDb(page, '[{"v":99}]')
  await expect(page.getByRole('alert')).toContainText('nothing was changed')
  await expect(page.getByRole('group')).toHaveCount(3)
})

test('opens and saves with no network', async ({ page, context }) => {
  await start(page)
  await page.evaluate(() => navigator.serviceWorker.ready)
  await context.setOffline(true)
  await page.reload()
  await button(page, 'Run', 'Done').tap()
  await expect(selected(page, 'Run')).toHaveAccessibleName('Done')
  await page.reload()
  await expect(selected(page, 'Run')).toHaveAccessibleName('Done')
})

test('export through the phone share sheet, then import into an empty app', async ({ page, browser }) => {
  test.skip(backupHidden, 'backup is hidden in the UI')
  await start(page)
  await button(page, 'Run', 'Done').tap()
  // Stand in for the share sheet ("Save to Files"): keep the file it was handed.
  await page.evaluate(() => {
    const w = window as unknown as { shared: Promise<string> }
    w.shared = new Promise((resolve) => {
      Object.defineProperty(navigator, 'canShare', { value: () => true })
      Object.defineProperty(navigator, 'share', { value: async (d: ShareData) => resolve(await d.files![0]!.text()) })
    })
  })
  await page.getByRole('tab', { name: 'Explore' }).tap()
  await page.getByRole('button', { name: 'Export' }).tap()
  const text = await page.evaluate(() => (window as unknown as { shared: Promise<string> }).shared)

  const other = await (await browser.newContext()).newPage()
  await start(other, [])
  await importDb(other, text)
  await expect(selected(other, 'Run')).toHaveAccessibleName('Done')
  await other.getByRole('tab', { name: 'Explore' }).tap()
  await expect(other.locator('dt:text("Entries stored") + dd')).toHaveText(String(SAMPLE.length + 1))
})
