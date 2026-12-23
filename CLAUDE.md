# Habit tracker

A small personal PWA: Preact + TypeScript + Vite, hosted on GitHub Pages. Currently a tech stack demo.

- `pnpm dev` runs it, `pnpm test` builds and runs the Playwright tests, `pnpm check` type-checks.
- Keep it minimal: no router, state library, CSS framework or component library. Runtime dependency is Preact only.

## Rules that protect saved data
- The database is an append-only list of `Entry` (see `src/model.ts`). Never edit or delete entries; add a new one. The latest entry wins.
- Format changes are additive. New fields must be optional, because old entries stay forever.
- Ids are random UUIDs. Days are local calendar text (`2026-12-23`), separate from timestamps.
- Unmarked is not the same as missed.
- Never rename the IndexedDB database or change the site's address without exporting first: data belongs to the address.

## Structure
- `src/model.ts`: pure logic (`update`, `project`, `merge`). No storage, DOM or clock.
- `src/store.ts`: the only file that touches storage. The local database is always used. Cloud sync will be an optional extra beside it, pulling and pushing entries through `merge`.
- `src/App.tsx`: UI. Save first, then show.
- `src/pwa.ts`: service worker updates and phone checks.
- Each test starts from an explicit database and a fixed time.
