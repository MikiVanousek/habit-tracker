import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'
import type { Entry } from '../../src/model'
import { SAMPLE } from '../sample'
import { addHabit, button, selected, start } from './helpers'

// The app in other time zones, around local midnight. In the sample, on the 22nd Journal is
// marked (done) and on the 23rd it isn't; Read is marked done on both.

const title = (page: Page, text: string) => expect(page.getByRole('heading', { level: 1, name: text })).toBeVisible()
const inList = (page: Page, list: string, habit: string) =>
  expect(page.getByRole('list', { name: list }).getByRole('group', { name: habit })).toBeVisible()
const open = (page: Page, name: string) => page.getByRole('button', { name, exact: true }).tap()
const day = (page: Page, label: string) => page.getByRole('listitem', { name: label, exact: true })

/** One Tracking habit, created on 1 December with its day recorded. */
const RUN: Entry[] = [
  { v: 1, id: 'run-created', at: '2026-12-01T00:00:00.000Z', kind: 'habit', habitId: 'run', name: 'Run', day: '2026-12-01' },
  { v: 1, id: 'run-set', at: '2026-12-01T00:00:00.001Z', kind: 'set', habitId: 'run', state: 'tracking', day: '2026-12-01' },
]

test.describe('UTC-12, the last zone to reach a new day', () => {
  test.use({ timezoneId: 'Etc/GMT+12' })

  test('at 23:59 on the 23rd (already the 24th in UTC) it is still Wednesday, then rolls over', async ({ page }) => {
    await start(page, SAMPLE, '2026-12-23T23:59:00-12:00')
    await title(page, 'Wednesday 23 December')
    await expect(selected(page, 'Read')).toHaveAccessibleName('Done')
    await page.clock.runFor('01:00')
    await title(page, 'Thursday 24 December')
    await inList(page, 'To mark', 'Read')
  })

  test('a legacy habit created at 01:00 UTC starts a day earlier here: one more unmarked day for Read', async ({ page }) => {
    await start(page, SAMPLE, '2026-12-23T12:00:00-12:00')
    await open(page, 'Read')
    const stats = page.getByRole('list', { name: 'Stats' })
    await expect(stats.getByRole('listitem', { name: 'Done' })).toContainText('47') // marks keep their days
    await expect(stats.getByRole('listitem', { name: 'Not marked' })).toContainText('4') // 3 in Tokyo
    await expect(page.getByText('Done on 78% of 60 days')).toBeVisible()
  })
})

test.describe('UTC+14, the first zone to reach a new day', () => {
  test.use({ timezoneId: 'Pacific/Kiritimati' })

  test('at 00:00 on the 23rd (still the 22nd in UTC) it is Wednesday, with Wednesday\'s marks', async ({ page }) => {
    await start(page, SAMPLE, '2026-12-23T00:00:00+14:00')
    await title(page, 'Wednesday 23 December')
    await expect(selected(page, 'Read')).toHaveAccessibleName('Done')
    await inList(page, 'To mark', 'Journal')
  })

  test('just before midnight Journal is marked; one minute later it is a new day to mark', async ({ page }) => {
    await start(page, SAMPLE, '2026-12-22T23:59:30+14:00')
    await title(page, 'Tuesday 22 December')
    await inList(page, 'Marked today', 'Journal')
    await page.clock.runFor('01:00')
    await title(page, 'Wednesday 23 December')
    await inList(page, 'To mark', 'Journal')
  })

  test('a habit added just after local midnight starts on the local day, not the UTC one', async ({ page }) => {
    await start(page, RUN, '2026-12-24T00:00:30+14:00') // 10:00 UTC on the 23rd
    await addHabit(page, 'Stretch', { status: 'Tracking' })
    await page.getByRole('tab', { name: 'Tracking' }).tap()
    await open(page, 'Stretch')
    await expect(day(page, '23 December: before this habit')).toBeVisible()
    await expect(day(page, '24 December: not marked')).toBeVisible()
    await expect(page.getByText('Done on 0% of 1 day')).toBeVisible()
  })
})

test.describe('Asia/Kolkata, UTC+5:30', () => {
  test.use({ timezoneId: 'Asia/Kolkata' })

  test('rolls over at local midnight, which is 18:30 UTC', async ({ page }) => {
    await start(page, SAMPLE, '2026-12-22T23:59:30+05:30')
    await title(page, 'Tuesday 22 December')
    await page.clock.runFor('01:00')
    await title(page, 'Wednesday 23 December')
    await expect(selected(page, 'Read')).toHaveAccessibleName('Done')
  })
})

test.describe('Australia/Lord_Howe, UTC+11 in summer', () => {
  test.use({ timezoneId: 'Australia/Lord_Howe' })

  test('a mark before midnight and one after land on their own days', async ({ page }) => {
    await start(page, RUN, '2026-12-23T23:59:00+11:00')
    await button(page, 'Run', 'Done').tap()
    await inList(page, 'Marked today', 'Run')
    await page.clock.runFor('01:00')
    await title(page, 'Thursday 24 December')
    await button(page, 'Run', 'Missed').tap()
    await expect(selected(page, 'Run')).toHaveAccessibleName('Missed') // saved before it shows
    await page.reload()
    await expect(selected(page, 'Run')).toHaveAccessibleName('Missed')
    await open(page, 'Run')
    await expect(day(page, '23 December: done')).toBeVisible()
    await expect(day(page, '24 December: missed')).toBeVisible()
  })

  test('a tap in the first seconds after midnight, before the screen rolls over, marks the day shown', async ({ page }) => {
    await start(page, RUN, '2026-12-23T23:59:50+11:00') // the minute check runs at about 00:00:50
    await page.clock.runFor('00:20')
    await title(page, 'Wednesday 23 December')
    await button(page, 'Run', 'Done').tap()
    await page.clock.runFor('01:00')
    await title(page, 'Thursday 24 December')
    await inList(page, 'To mark', 'Run')
    await open(page, 'Run')
    await expect(day(page, '23 December: done')).toBeVisible()
  })
})

test.describe('Pacific/Chatham, UTC+13:45 in summer', () => {
  test.use({ timezoneId: 'Pacific/Chatham' })

  test('coming back to the app after midnight shows the new day straight away', async ({ page }) => {
    await start(page, SAMPLE, '2026-12-22T23:50:00+13:45')
    await title(page, 'Tuesday 22 December')
    await page.clock.setSystemTime(new Date('2026-12-23T07:00:00+13:45')) // no timers run
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
    await title(page, 'Wednesday 23 December')
    await inList(page, 'To mark', 'Journal')
  })
})

test.describe('America/St_Johns, UTC-3:30', () => {
  test.use({ timezoneId: 'America/St_Johns' })

  test('at 20:30 on the 22nd (00:00 UTC on the 23rd) it is still Tuesday', async ({ page }) => {
    await start(page, SAMPLE, '2026-12-23T00:00:00Z')
    await title(page, 'Tuesday 22 December')
    await inList(page, 'Marked today', 'Journal')
  })
})

test.describe('Europe/Prague, spring forward', () => {
  test.use({ timezoneId: 'Europe/Prague' })

  test('rolls over into the 23-hour day, and out of it', async ({ page }) => {
    await start(page, RUN, '2026-03-28T23:59:30+01:00')
    await title(page, 'Saturday 28 March')
    await page.clock.runFor('01:00')
    await title(page, 'Sunday 29 March')
    await page.clock.runFor('22:59:00') // 23:59:30 CEST
    await title(page, 'Sunday 29 March')
    await page.clock.runFor('01:00')
    await title(page, 'Monday 30 March')
  })

  test('rolls over through the 25-hour day in autumn', async ({ page }) => {
    await start(page, RUN, '2026-10-24T23:59:30+02:00')
    await page.clock.runFor('01:00')
    await title(page, 'Sunday 25 October')
    await page.clock.runFor('24:59:00') // 23:59:30 CET: the clocks went back an hour
    await title(page, 'Sunday 25 October')
    await page.clock.runFor('01:00')
    await title(page, 'Monday 26 October')
  })
})

test.describe('America/New_York, fall back', () => {
  test.use({ timezoneId: 'America/New_York' })

  test('the repeated hour stays on the same day; midnight still rolls over', async ({ page }) => {
    await start(page, RUN, '2026-11-01T01:30:00-04:00')
    await title(page, 'Sunday 1 November')
    await button(page, 'Run', 'Done').tap()
    await page.clock.runFor('01:00:00') // 01:30 again, now EST
    await title(page, 'Sunday 1 November')
    await expect(selected(page, 'Run')).toHaveAccessibleName('Done')
    await page.clock.runFor('22:29:30') // 23:59:30 EST
    await title(page, 'Sunday 1 November')
    await page.clock.runFor('01:00')
    await title(page, 'Monday 2 November')
    await inList(page, 'To mark', 'Run')
  })
})
