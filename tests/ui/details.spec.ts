import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'
import { button, start } from './helpers'

// Sample (today is Wednesday 23 December 2026). Read: success "20 pages", partial "A few pages",
// in December done on the 23rd, missed on the 10th, partial on the 16th, unmarked on the 4th.
// Run has no partial criteria. Stretch was created on the 22nd.

const open = (page: Page, name: string) => page.getByRole('button', { name, exact: true }).tap()
const day = (page: Page, label: string) => page.getByRole('listitem', { name: label, exact: true })
const field = (page: Page, label: string) => page.getByRole('button', { name: new RegExp(`^${label}:`) })

async function details(page: Page, name: string) {
  await start(page)
  await open(page, name)
  await expect(page.getByRole('heading', { level: 1, name })).toBeVisible()
}

test('tapping a habit on the Tracking tab opens it, and Back returns', async ({ page }) => {
  await details(page, 'Read')
  await page.getByRole('button', { name: 'Back' }).tap()
  await expect(page.getByRole('heading', { name: 'Wednesday 23 December' })).toBeVisible()
})

test('tapping a habit in Explore opens it too', async ({ page }) => {
  await start(page)
  await page.getByRole('tab', { name: 'Explore' }).tap()
  await page.getByRole('listitem', { name: 'Stretch' }).getByRole('button').tap()
  await expect(page.getByRole('heading', { level: 1, name: 'Stretch' })).toBeVisible()
  await page.getByRole('button', { name: 'Back' }).tap()
  await expect(page.getByRole('heading', { name: 'Explore' })).toBeVisible()
})

test('the calendar shows this month, each day colour-coded by its mark', async ({ page }) => {
  await details(page, 'Read')
  await expect(page.getByRole('heading', { name: 'December 2026' })).toBeVisible()
  await expect(day(page, '23 December: done')).toHaveClass(/done/)
  await expect(day(page, '16 December: partial')).toHaveClass(/partial/)
  await expect(day(page, '10 December: missed')).toHaveClass(/missed/)
  await expect(day(page, '4 December: not marked')).toHaveClass(/unmarked/) // not the same as missed
  await expect(day(page, '24 December: upcoming')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Next month' })).toBeDisabled()
  await page.getByRole('button', { name: 'Previous month' }).tap()
  await expect(page.getByRole('heading', { name: 'November 2026' })).toBeVisible()
  await expect(day(page, '5 November: missed')).toBeVisible()
})

test('days before a habit existed are not counted as unmarked', async ({ page }) => {
  await start(page)
  await page.getByRole('tab', { name: 'Explore' }).tap()
  await page.getByRole('listitem', { name: 'Stretch' }).getByRole('button').tap()
  await expect(day(page, '21 December: before this habit')).toBeVisible()
  await expect(day(page, '22 December: Queue')).toBeVisible() // in the Queue: not counted as unmarked
})

test('stats cover every day since the habit started', async ({ page }) => {
  await details(page, 'Read')
  const stats = page.getByRole('list', { name: 'Stats' })
  await expect(stats.getByRole('listitem', { name: 'Done' })).toContainText('47')
  await expect(stats.getByRole('listitem', { name: 'Partial' })).toContainText('5')
  await expect(stats.getByRole('listitem', { name: 'Missed' })).toContainText('4')
  await expect(stats.getByRole('listitem', { name: 'Not marked' })).toContainText('3')
  await expect(page.getByText('Done on 80% of 59 days')).toBeVisible()
})

test('tap a field to change it; Enter saves, and it survives a reload', async ({ page }) => {
  await details(page, 'Read')
  await expect(field(page, 'Done means')).toContainText('20 pages')
  await field(page, 'Name').tap()
  await page.getByRole('textbox', { name: 'Name' }).fill('Read books')
  await page.keyboard.press('Enter')
  await expect(page.getByRole('heading', { level: 1, name: 'Read books' })).toBeVisible()
  await page.reload() // details stay open
  await expect(page.getByRole('heading', { level: 1, name: 'Read books' })).toBeVisible()
  await page.getByRole('button', { name: 'Back' }).tap()
  await expect(page.getByRole('group', { name: 'Read books' })).toBeVisible()
})

test('Escape cancels an edit, and an empty name is not saved', async ({ page }) => {
  await details(page, 'Read')
  await field(page, 'Done means').tap()
  await page.getByRole('textbox', { name: 'Done means' }).fill('Something else')
  await page.keyboard.press('Escape')
  await expect(field(page, 'Done means')).toContainText('20 pages')
  await field(page, 'Name').tap()
  await page.getByRole('textbox', { name: 'Name' }).fill('  ')
  await page.keyboard.press('Enter')
  await expect(page.getByRole('heading', { level: 1, name: 'Read' })).toBeVisible()
})

test('notes can span lines and are saved when leaving the field', async ({ page }) => {
  await details(page, 'Run')
  await field(page, 'Notes').tap()
  await page.getByRole('textbox', { name: 'Notes' }).fill('Morning only.\nNot in the rain.')
  await page.getByRole('heading', { level: 1 }).tap() // tap elsewhere
  await expect(field(page, 'Notes')).toContainText('Not in the rain.')
})

test('adding partial criteria adds the partial button; clearing them removes it', async ({ page }) => {
  await details(page, 'Run')
  await expect(field(page, 'Partial means')).toContainText('None')
  await field(page, 'Partial means').tap()
  await page.getByRole('textbox', { name: 'Partial means' }).fill('2 km')
  await page.keyboard.press('Enter')
  await page.getByRole('button', { name: 'Back' }).tap()
  await expect(button(page, 'Run', 'Partial')).toBeVisible()

  await open(page, 'Read')
  await field(page, 'Partial means').tap()
  await page.getByRole('textbox', { name: 'Partial means' }).fill('')
  await page.keyboard.press('Enter')
  await page.getByRole('button', { name: 'Back' }).tap()
  await expect(button(page, 'Read', 'Partial')).toHaveCount(0)
})

test('changing the state moves the habit between tabs', async ({ page }) => {
  await details(page, 'Read')
  await expect(page.getByRole('combobox', { name: 'Status' })).toHaveValue('tracking')
  await page.getByRole('combobox', { name: 'Status' }).selectOption({ label: 'Acquired' })
  await page.getByRole('button', { name: 'Back' }).tap()
  await expect(page.getByRole('group', { name: 'Read' })).toHaveCount(0)
  await page.getByRole('tab', { name: 'Explore' }).tap()
  await expect(page.getByRole('listitem', { name: 'Read' })).toContainText('Acquired')
})

test('switching tabs closes the details', async ({ page }) => {
  await details(page, 'Read')
  await page.getByRole('tab', { name: 'Explore' }).tap()
  await expect(page.getByRole('heading', { name: 'Explore' })).toBeVisible()
})

test('days when a habit was not tracked show its status instead', async ({ page }) => {
  await start(page)
  await page.getByRole('tab', { name: 'Explore' }).tap()
  await page.getByRole('listitem', { name: 'No sugar' }).getByRole('button').tap()
  await expect(day(page, '20 December: done')).toBeVisible() // still tracked
  await expect(day(page, '22 December: done')).toBeVisible() // marked, so the mark shows
  await expect(day(page, '23 December: Acquired')).toHaveClass(/status/)
})

test('deleting a habit needs its name typed out', async ({ page }) => {
  await details(page, 'Run')
  await page.getByRole('button', { name: 'Delete habit' }).tap()
  const dialog = page.getByRole('dialog', { name: 'Delete “Run”?' })
  const confirm = dialog.getByRole('button', { name: 'Delete', exact: true })
  await expect(confirm).toBeDisabled()
  await dialog.getByRole('button', { name: 'Cancel' }).tap()
  await expect(dialog).toBeHidden()
  await expect(page.getByRole('heading', { level: 1, name: 'Run' })).toBeVisible()

  await page.getByRole('button', { name: 'Delete habit' }).tap()
  const typed = dialog.getByRole('textbox', { name: 'Type the name to confirm' })
  await typed.fill('run') // not quite
  await expect(confirm).toBeDisabled()
  await typed.fill('Run')
  await confirm.tap()
  await expect(page.getByRole('heading', { name: 'Wednesday 23 December' })).toBeVisible()
  await expect(page.getByRole('group', { name: 'Run' })).toHaveCount(0)
  await page.reload()
  await page.getByRole('tab', { name: 'Explore' }).tap()
  await expect(page.getByRole('listitem', { name: 'Read' })).toBeVisible()
  await expect(page.getByRole('listitem', { name: 'Run' })).toHaveCount(0)
})
