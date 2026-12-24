import { expect, test } from '@playwright/test'
import type { BrowserContext, Page } from '@playwright/test'
import type { Entry } from '../../src/model'
import { DB, TABLE, CHANNEL, VERSION } from '../../src/store'
import { SAMPLE } from '../sample'
import { button, importDb, selected, start } from './helpers'

// Two tabs of the app open at once in one browser: they share one IndexedDB.
// Sample today: Read is marked done; Run and Journal are not marked.

const NOW = '2026-12-23T12:00:00+09:00'

async function twoTabs(context: BrowserContext, page: Page, path = '/') {
  await start(page, SAMPLE, NOW, path)
  const other = await context.newPage()
  await start(other, SAMPLE, NOW, path)
  return [page, other] as const
}
/** Sets a tab's clock, so which tap came later is up to the test, not to when each tab was opened. */
const at = (page: Page, time: string) => page.clock.setSystemTime(new Date(time))
async function entriesStored(page: Page) {
  await page.getByRole('tab', { name: 'Settings' }).tap()
  const n = Number(await page.locator('dt:text-is("Entries stored") + dd').textContent())
  await page.getByRole('tab', { name: 'Tracking' }).tap()
  return n
}
/** Writes entries straight into the shared database, as a sync arriving from another device would. */
const arrive = (page: Page, entries: unknown[]) =>
  page.evaluate(
    ({ entries, name, version, table, channel }) =>
      new Promise<void>((resolve, reject) => {
        const req = indexedDB.open(name, version)
        req.onsuccess = () => {
          const tx = req.result.transaction(table, 'readwrite')
          for (const e of entries) tx.objectStore(table).add(e)
          // Like the store does after a save, so open tabs read it in (sync will save through the store).
          tx.oncomplete = () => (req.result.close(), new BroadcastChannel(channel).postMessage('saved'), resolve())
          tx.onabort = () => reject(tx.error)
        }
        req.onerror = () => reject(req.error)
      }),
    { entries, name: DB, version: VERSION, table: TABLE, channel: CHANNEL },
  )

test('marks made in two open tabs are all saved, and both tabs show them all after a reload', async ({ context, page }) => {
  const [a, b] = await twoTabs(context, page)
  await button(a, 'Run', 'Done').tap()
  await button(b, 'Journal', 'Missed').tap()
  await expect(selected(a, 'Run')).toHaveAccessibleName('Done')
  await expect(selected(b, 'Journal')).toHaveAccessibleName('Missed')
  for (const p of [a, b]) {
    await p.reload()
    await expect(selected(p, 'Run')).toHaveAccessibleName('Done')
    await expect(selected(p, 'Journal')).toHaveAccessibleName('Missed')
    await expect(selected(p, 'Read')).toHaveAccessibleName('Done')
  }
})

test('rapid taps in both tabs at the same time: no entry is lost', async ({ context, page }) => {
  const [a, b] = await twoTabs(context, page)
  const before = await entriesStored(a)
  const taps = (p: Page, habit: string) => async () => {
    for (let i = 0; i < 8; i++) await button(p, habit, i % 2 ? 'Missed' : 'Done').tap()
  }
  await Promise.all([taps(a, 'Run')(), taps(b, 'Journal')()])
  // Shown means saved: wait for the last tap in each tab to show before reloading.
  await expect(selected(a, 'Run')).toHaveAccessibleName('Missed')
  await expect(selected(b, 'Journal')).toHaveAccessibleName('Missed')
  await a.reload()
  expect(await entriesStored(a)).toBe(before + 16)
  await expect(selected(a, 'Run')).toHaveAccessibleName('Missed')
  await expect(selected(a, 'Journal')).toHaveAccessibleName('Missed')
})

test('the same habit tapped in both tabs: the later tap wins in both after a reload', async ({ context, page }) => {
  const [a, b] = await twoTabs(context, page)
  await at(a, '2026-12-23T12:01:00+09:00')
  await button(a, 'Run', 'Done').tap()
  await expect(selected(a, 'Run')).toHaveAccessibleName('Done')
  await at(b, '2026-12-23T12:02:00+09:00')
  await button(b, 'Run', 'Missed').tap() // b still shows Run unmarked
  await expect(selected(b, 'Run')).toHaveAccessibleName('Missed')
  for (const p of [a, b]) {
    await p.reload()
    await expect(selected(p, 'Run')).toHaveAccessibleName('Missed')
  }
})

test('different details of one habit edited in two tabs: both edits are kept', async ({ context, page }) => {
  const [a, b] = await twoTabs(context, page)
  const field = (p: Page, label: string) => p.getByRole('button', { name: new RegExp(`^${label}:`) })
  for (const p of [a, b]) await p.getByRole('button', { name: 'Run', exact: true }).tap()
  await field(a, 'Name').tap()
  await a.getByRole('textbox', { name: 'Name' }).fill('Run far')
  await a.keyboard.press('Enter')
  await expect(a.getByRole('heading', { level: 1, name: 'Run far' })).toBeVisible()
  await field(b, 'Done means').tap()
  await b.getByRole('textbox', { name: 'Done means' }).fill('10 km')
  await b.keyboard.press('Enter')
  await expect(field(b, 'Done means')).toContainText('10 km')
  for (const p of [a, b]) {
    await p.reload()
    await expect(p.getByRole('heading', { level: 1, name: 'Run far' })).toBeVisible()
    await expect(field(p, 'Done means')).toContainText('10 km')
  }
})

test('entries arriving in the database from elsewhere are shown after a reload, unknown ones kept', async ({ context, page }) => {
  const [a, b] = await twoTabs(context, page)
  const before = await entriesStored(a)
  await arrive(a, [
    { v: 1, id: 'synced-1', at: '2026-12-23T03:30:00.000Z', kind: 'mark', habitId: 'journal', day: '2026-12-23', status: 'done' },
    { v: 1, id: 'synced-2', at: '2026-12-23T03:31:00.000Z', kind: 'note', habitId: 'journal', text: 'from a newer version' },
  ])
  for (const p of [a, b]) {
    await p.reload()
    await expect(selected(p, 'Journal')).toHaveAccessibleName('Done')
    expect(await entriesStored(p)).toBe(before + 2)
  }
})

test('an open tab shows what another tab, or a sync, saved without being reloaded', async ({ context, page }) => {
  const [a, b] = await twoTabs(context, page)
  await button(a, 'Run', 'Done').tap()
  await arrive(a, [{ v: 1, id: 'synced', at: '2026-12-23T03:30:00.000Z', kind: 'mark', habitId: 'journal', day: '2026-12-23', status: 'missed' }])
  await b.getByRole('tab', { name: 'Explore' }).tap() // move around a little, no reload
  await b.getByRole('tab', { name: 'Tracking' }).tap()
  await expect(selected(b, 'Run')).toHaveAccessibleName('Done', { timeout: 2000 })
  await expect(selected(b, 'Journal')).toHaveAccessibleName('Missed', { timeout: 2000 })
})

test('an import holding the same entry twice is saved', async ({ page }) => {
  await start(page, SAMPLE, NOW, '/?backup')
  const e: Entry = { v: 1, id: 'twice', at: '2026-12-23T03:30:00.000Z', kind: 'mark', habitId: 'run', day: '2026-12-23', status: 'done' }
  await importDb(page, JSON.stringify([e, e]))
  await expect(page.getByRole('alert')).toHaveCount(0, { timeout: 2000 })
  await page.reload()
  await expect(selected(page, 'Run')).toHaveAccessibleName('Done', { timeout: 2000 })
})
