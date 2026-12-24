# Habit tracker

A small personal PWA: Preact + TypeScript + Vite, hosted on GitHub Pages. Currently a tech stack demo.

- `pnpm dev` runs it, `pnpm test` builds and runs the Playwright tests, `pnpm check` type-checks.
- Keep it minimal: no router, state library, CSS framework or component library. Runtime dependency is Preact only.

## Rules that protect saved data
- The database is an append-only list of `Entry` (see `src/model.ts`). Never edit or delete entries; add a new one. The latest entry wins.
- Format changes are additive. New fields must be optional, because old entries stay forever.
- Ids are random UUIDs. Days are local calendar text (`2026-12-23`), separate from timestamps.
- Unmarked is not the same as missed.
- An entry this version doesn't understand (new kind or status) is skipped on screen but kept, so it still syncs and backs up.
- Never rename the IndexedDB database or change the site's address without exporting first: data belongs to the address.

## Deploying
- When a requested change is finished and all tests pass, commit and push to `main` straight away; that deploys to GitHub Pages. Give the user the link: https://mikivanousek.github.io/habit-tracker/
- Don't push while unsure what the user wants, or while the work isn't done.

## Testing
- Test first: before building a feature, write a failing test from the user's description, then make it pass. The user doesn't read test code: don't stop to show it; ask in plain words only when the description is unclear.
- UI tests find elements by role and label, the way a person would. They check behaviour, not looks; visual changes are reviewed in the browser.
- Pure logic (streaks, schedules, anything computed) lives in `model.ts` or `actions.ts` and gets data tests.

## Structure
- `src/model.ts`: pure logic. The entry format, `merge`, `project` (history → what screens show), days, stats, calendar months, the check-in split. No storage, DOM or clock.
- `src/actions.ts`: pure. Every change the user can make, as the entries it adds. Clock, ids and today's day are passed in.
- `src/store.ts`: the only file that touches storage. The local database is always used; entries from sync are saved there before anything shows them. Every local change also goes in an outbox until the Sheet confirms it.
- `src/sync.ts`: pure sync with a Google Sheet: sends the outbox in batches, reads what other devices added. `src/useSync.ts`: the network and when to sync. `src/SyncSettings.tsx`: its part of Settings and the join prompt.
- `apps-script/Code.gs`: the script the user pastes into their own Sheet. Plain old JavaScript (Apps Script); its logic is in `handle()`, which the tests run. Changes must keep working with copies already deployed: users don't redeploy.
- `src/App.tsx`: the app shell, Tracking and Explore. `src/Detail.tsx`, `src/NewHabit.tsx`, `src/Settings.tsx`: the other screens. UI only renders and calls actions. Save first, then show.
- `src/nav.ts`: screens kept in the browser history, so the back gesture works.
- `src/colors.ts`: the 32 status colours. `src/style.css`: by component; layout comes from classes, never from plain elements.
- `src/pwa.ts`: service worker updates and phone checks.

## Tests
- `tests/data/`: pure logic, no browser (`pnpm test:data`, under a second). Anything that isn't drawing goes in `model.ts` or `actions.ts` and is tested here.
- `tests/ui/`: the built app in a phone-sized Chromium (`pnpm test:ui`). `pnpm test` runs both.
- `tests/sheet.ts`: the real `Code.gs` on a pretend spreadsheet. Data tests sync simulated devices through it; UI tests answer the browser's requests to Google with it.
- `tests/sample.ts`: the default database, six habits with varied history. Each test starts from an explicit database and a fixed time.
- Backup buttons are hidden unless the address ends in `?backup`; their tests open it that way.
