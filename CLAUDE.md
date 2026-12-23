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
- Pure logic in `model.ts` (streaks, schedules) gets direct tests without a page.

## Structure
- `src/model.ts`: pure logic (`update`, `project`, `merge`). No storage, DOM or clock.
- `src/store.ts`: the only file that touches storage. The local database is always used. Cloud sync will be an optional extra beside it, pulling and pushing entries through `merge`.
- `src/App.tsx`: UI. Save first, then show.
- `src/pwa.ts`: service worker updates and phone checks.
- Each test starts from an explicit database and a fixed time.
