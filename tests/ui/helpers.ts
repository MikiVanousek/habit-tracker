import { expect } from '@playwright/test'
import type { Page } from '@playwright/test'
import type { Entry } from '../../src/model'
import { DB, META, OUTBOX, TABLE, VERSION } from '../../src/store'
import { SAMPLE } from '../sample'

/** Every test begins from an explicit database and a fixed time. */
export async function start(page: Page, db: Entry[] = SAMPLE, now = '2026-12-23T12:00:00+09:00', path = '/') {
  await page.clock.install({ time: new Date(now) })
  await page.goto(path)
  await page.evaluate(seed, { db, name: DB, version: VERSION, tables: [TABLE, OUTBOX, META] })
  await page.reload()
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
}
/** Writes the entries straight into the app's IndexedDB, as if saved earlier. */
function seed({ db, name, version, tables }: { db: Entry[]; name: string; version: number; tables: string[] }) {
  const [table, outbox, meta] = tables as [string, string, string]
  return new Promise<void>((resolve, reject) => {
    const req = indexedDB.open(name, version)
    req.onupgradeneeded = () => { // in case the app hasn't opened it yet: the same tables it makes
      req.result.createObjectStore(table, { keyPath: 'id' })
      req.result.createObjectStore(outbox, { keyPath: 'id' })
      req.result.createObjectStore(meta)
    }
    req.onsuccess = () => {
      const tx = req.result.transaction(table, 'readwrite')
      for (const e of db) tx.objectStore(table).put(e)
      tx.oncomplete = () => (req.result.close(), resolve())
      tx.onabort = () => reject(tx.error)
    }
    req.onerror = () => reject(req.error)
  })
}
/** Imports a backup through the Settings tab, then returns to Tracking. */
export async function importDb(page: Page, text: string) {
  await page.getByRole('tab', { name: 'Settings' }).tap()
  await page.locator('input[type=file]').setInputFiles({ name: 'db.json', mimeType: 'application/json', buffer: Buffer.from(text) })
  await page.getByRole('tab', { name: 'Tracking' }).tap()
}

export const button = (page: Page, habit: string, label: string) =>
  page.getByRole('group', { name: habit }).getByRole('button', { name: label })
export const selected = (page: Page, habit: string) =>
  page.getByRole('group', { name: habit }).locator('button[aria-pressed=true]')

/** Adds a habit through Explore's + button and the New habit screen. */
export async function addHabit(page: Page, name: string, fields: { status?: string; done?: string; partial?: string; notes?: string } = {}) {
  await page.getByRole('tab', { name: 'Explore' }).tap()
  await page.getByRole('button', { name: 'New habit' }).tap()
  await page.getByRole('textbox', { name: 'Name' }).fill(name)
  if (fields.status) await page.getByRole('combobox', { name: 'Status' }).selectOption({ label: fields.status })
  if (fields.done) await page.getByRole('textbox', { name: 'Done means' }).fill(fields.done)
  if (fields.partial) await page.getByRole('textbox', { name: 'Partial means' }).fill(fields.partial)
  if (fields.notes) await page.getByRole('textbox', { name: 'Notes' }).fill(fields.notes)
  await page.getByRole('button', { name: 'Save' }).tap()
}
