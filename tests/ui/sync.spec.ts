import { devices, expect, test } from '@playwright/test'
import type { Browser, Page } from '@playwright/test'
import { DB, TABLE } from '../../src/store'
import { SAMPLE } from '../sample'
import { fakeSheet } from '../sheet'
import type { FakeSheet } from '../sheet'
import { button, start } from './helpers'

// The browser's requests to Google are answered by the real script (apps-script/Code.gs) on a pretend sheet.
const URL_ = 'https://script.google.com/macros/s/AKfycb-test_123/exec'

const offline = new WeakSet<Page>() // routed requests ignore setOffline, so the pretend Google checks this
async function useSheet(page: Page, sheet: FakeSheet) {
  await page.route('https://script.google.com/**', (route) =>
    offline.has(page)
      ? route.abort('internetdisconnected')
      : route.fulfill({ contentType: 'application/json', body: sheet.request(route.request().postData() ?? '') }),
  )
}
async function connect(page: Page) {
  await page.getByRole('tab', { name: 'Settings' }).tap()
  await page.getByLabel('Web app address').fill(URL_)
  await page.getByRole('button', { name: 'Connect' }).tap()
  await expect(page.getByRole('status')).toContainText('Synced')
}
/** A second phone: its own browser, its own empty database. */
async function otherDevice(browser: Browser) {
  const context = await browser.newContext({ ...devices['Pixel 7'], timezoneId: 'Asia/Tokyo', baseURL: 'http://localhost:4173' })
  return context.newPage()
}
const ids = (sheet: FakeSheet) => sheet.rows.map((r) => r[0])

test('connecting a Sheet sends the whole history, and later taps follow by themselves', async ({ page }) => {
  const sheet = fakeSheet()
  await useSheet(page, sheet)
  await start(page)
  await connect(page)
  expect(new Set(ids(sheet))).toEqual(new Set(SAMPLE.map((e) => e.id)))

  await page.getByRole('tab', { name: 'Tracking' }).tap()
  await button(page, 'Read', 'Done').tap()
  await expect.poll(() => sheet.rows.length, { timeout: 8000 }).toBe(SAMPLE.length + 1)
  await page.getByRole('tab', { name: 'Settings' }).tap()
  await expect(page.getByRole('status')).toContainText('Synced')
  await expect(page.getByRole('status')).not.toContainText('waiting')
})

test('another device joins with the link, gets everything, and its taps reach the first', async ({ page, browser }) => {
  const sheet = fakeSheet()
  await useSheet(page, sheet)
  await start(page)
  await connect(page)
  await page.getByRole('button', { name: 'Link for another device' }).tap()
  const link = await page.getByLabel('Join link').inputValue()
  expect(link).toContain('#sync=')

  const phone = await otherDevice(browser)
  await useSheet(phone, sheet)
  await start(phone, [], undefined, new URL(link).pathname + new URL(link).hash)
  const dialog = phone.getByRole('dialog', { name: 'Sync with your other device?' })
  await dialog.getByRole('button', { name: 'Connect' }).tap()
  await expect(dialog).toBeHidden()
  await expect(phone.getByRole('group', { name: 'Read' })).toBeVisible()
  await expect(phone).not.toHaveURL(/sync=/) // the key doesn't stay in the address bar

  await button(phone, 'Read', 'Missed').tap()
  await expect.poll(() => sheet.rows.length, { timeout: 8000 }).toBe(SAMPLE.length + 1)
  await page.getByRole('button', { name: 'Sync now' }).tap()
  await page.getByRole('tab', { name: 'Tracking' }).tap()
  await expect(button(page, 'Read', 'Missed')).toHaveAttribute('aria-pressed', 'true')
})

test('a join link can be turned down, and nothing is connected', async ({ page }) => {
  const sheet = fakeSheet()
  await useSheet(page, sheet)
  const link = `/#sync=${btoa(JSON.stringify({ url: URL_, key: 'k'.repeat(32) }))}`
  await start(page, SAMPLE, undefined, link)
  await page.getByRole('dialog').getByRole('button', { name: 'Not now' }).tap()
  await page.getByRole('tab', { name: 'Settings' }).tap()
  await expect(page.getByLabel('Web app address')).toBeVisible()
  expect(sheet.rows).toEqual([])
})

test('a Sheet already used by another device is refused, and nothing is connected', async ({ page }) => {
  const sheet = fakeSheet()
  sheet.request(JSON.stringify({ key: 'someone-else-0123456789', after: 0, entries: [] }))
  await useSheet(page, sheet)
  await start(page)
  await page.getByRole('tab', { name: 'Settings' }).tap()
  await page.getByLabel('Web app address').fill(URL_)
  await page.getByRole('button', { name: 'Connect' }).tap()
  await expect(page.getByRole('alert')).toContainText('already used by another device')
  await expect(page.getByLabel('Web app address')).toBeVisible()
  expect(sheet.rows).toEqual([])
})

test('an address that isn’t a script is refused', async ({ page }) => {
  await start(page)
  await page.getByRole('tab', { name: 'Settings' }).tap()
  await page.getByLabel('Web app address').fill('https://docs.google.com/spreadsheets/d/abc/edit')
  await page.getByRole('button', { name: 'Connect' }).tap()
  await expect(page.getByRole('alert')).toContainText('isn’t a web app address')
})

test('offline: taps are kept and wait, and go when the connection is back', async ({ page, context }) => {
  const sheet = fakeSheet()
  await useSheet(page, sheet)
  await start(page)
  await connect(page)
  await context.setOffline(true)
  offline.add(page)
  await page.getByRole('tab', { name: 'Tracking' }).tap()
  await button(page, 'Read', 'Partial').tap()
  await button(page, 'Read', 'Missed').tap()
  await expect(button(page, 'Read', 'Missed')).toHaveAttribute('aria-pressed', 'true')
  await page.getByRole('tab', { name: 'Settings' }).tap()
  await expect(page.getByRole('status')).toContainText('Offline. 2 changes waiting', { timeout: 8000 })
  offline.delete(page)
  await context.setOffline(false)
  await expect(page.getByRole('status')).toContainText('Synced')
  expect(sheet.rows).toHaveLength(SAMPLE.length + 2)
})

test('stopping sync keeps everything on this device', async ({ page }) => {
  const sheet = fakeSheet()
  await useSheet(page, sheet)
  await start(page)
  await connect(page)
  await page.getByRole('button', { name: 'Stop syncing' }).tap()
  await expect(page.getByLabel('Web app address')).toBeVisible()
  await page.getByRole('tab', { name: 'Tracking' }).tap()
  await button(page, 'Read', 'Missed').tap()
  await page.waitForTimeout(2500)
  expect(sheet.rows).toHaveLength(SAMPLE.length)
  await page.reload()
  await expect(button(page, 'Read', 'Missed')).toHaveAttribute('aria-pressed', 'true')
})

test('a database saved by the version before sync opens with all its history', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-12-23T12:00:00+09:00') })
  await page.goto('/icon-192.png') // the same site, without the app opening the database first
  await page.evaluate(({ db, name, table }) => new Promise<void>((resolve, reject) => {
    const req = indexedDB.open(name, 1)
    req.onupgradeneeded = () => req.result.createObjectStore(table, { keyPath: 'id' })
    req.onsuccess = () => {
      const tx = req.result.transaction(table, 'readwrite')
      for (const e of db) tx.objectStore(table).put(e)
      tx.oncomplete = () => (req.result.close(), resolve())
      tx.onabort = () => reject(tx.error)
    }
  }), { db: SAMPLE, name: DB, table: TABLE })
  const sheet = fakeSheet()
  await useSheet(page, sheet)
  await page.goto('/')
  await expect(page.getByRole('group', { name: 'Read' })).toBeVisible()
  await connect(page)
  expect(sheet.rows).toHaveLength(SAMPLE.length)
})
