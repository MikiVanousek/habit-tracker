import { expect } from '@playwright/test'
import type { Page } from '@playwright/test'
import type { Entry } from '../src/model'
import { DB, TABLE } from '../src/store'
import { SAMPLE } from './sample'

/** Every test begins from an explicit database and a fixed time. */
export async function start(page: Page, db: Entry[] = SAMPLE, now = '2026-12-23T12:00:00+09:00') {
  await page.clock.install({ time: new Date(now) })
  await page.goto('/')
  await page.evaluate(seed, { db, name: DB, table: TABLE })
  await page.reload()
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
}
/** Writes the entries straight into the app's IndexedDB, as if saved earlier. */
function seed({ db, name, table }: { db: Entry[]; name: string; table: string }) {
  return new Promise<void>((resolve, reject) => {
    const req = indexedDB.open(name, 1)
    req.onsuccess = () => {
      const tx = req.result.transaction(table, 'readwrite')
      for (const e of db) tx.objectStore(table).put(e)
      tx.oncomplete = () => (req.result.close(), resolve())
      tx.onabort = () => reject(tx.error)
    }
    req.onerror = () => reject(req.error)
  })
}
/** Imports a backup through the Explore tab, then returns to Tracking. */
export async function importDb(page: Page, text: string) {
  await page.getByRole('tab', { name: 'Explore' }).tap()
  await page.locator('input[type=file]').setInputFiles({ name: 'db.json', mimeType: 'application/json', buffer: Buffer.from(text) })
  await page.getByRole('tab', { name: 'Tracking' }).tap()
}

export const button = (page: Page, habit: string, label: string) =>
  page.getByRole('group', { name: habit }).getByRole('button', { name: label })
export const selected = (page: Page, habit: string) =>
  page.getByRole('group', { name: habit }).locator('button[aria-pressed=true]')
