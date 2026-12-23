<div align="center">

# Habit tracker

**A calm daily check-in for your habits. Three taps a day, everything stays on your phone.**

[**Open the app →**](https://mikivanousek.github.io/habit-tracker/)

[![Test and deploy](https://github.com/MikiVanousek/habit-tracker/actions/workflows/deploy.yml/badge.svg)](https://github.com/MikiVanousek/habit-tracker/actions/workflows/deploy.yml)
![Runtime dependencies: 1](https://img.shields.io/badge/runtime_deps-1_(Preact)-673ab8)
![Tests: 154](https://img.shields.io/badge/tests-154-2f6fd6)
![Works offline](https://img.shields.io/badge/works-offline-0e8f95)

<br>

<table>
<tr>
<td align="center"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/tracking-dark.png"><img src="docs/tracking-light.png" width="240" alt="Today's check-in"></picture><br><sub><b>Check in</b></sub></td>
<td align="center"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/explore-dark.png"><img src="docs/explore-light.png" width="240" alt="All habits by status"></picture><br><sub><b>Explore</b></sub></td>
<td align="center"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/details-dark.png"><img src="docs/details-light.png" width="240" alt="A habit's calendar and stats"></picture><br><sub><b>Look back</b></sub></td>
</tr>
</table>

</div>

## Features

| | |
|---|---|
| ✅ **Daily check-in** | Each habit you're tracking gets **done**, **partial** or **missed**. Marked ones colour in and slide down, so what's left is always on top. |
| ◐ **Partial counts** | Say what "partial" means for a habit, or leave it out and that habit gets no partial button. |
| 🗂️ **Statuses** | Tracking, Queue, Acquired, Dropped, plus any you add. Each gets its own colour, never one that looks like a mark. |
| 📅 **Calendar & stats** | A month calendar per habit, colour-coded by mark and status, with totals and a success rate. |
| ✏️ **Tap to edit** | Name, what done and partial mean, notes and status. Tap a field, type, tap away. |
| 📱 **A real phone app** | Install it to the home screen. It works offline, and the back gesture moves through the app. |
| 🌍 **Time-zone proof** | A day is the day you saw, wherever you are. Fly across the date line and nothing moves. |
| 🔒 **Yours** | No account, no server, no tracking. The data lives in your browser. |

## How your data is kept

Nothing is ever edited or deleted. Every tap **adds** an entry to a history, and the screen is worked out from it, with the latest entry winning.

```mermaid
flowchart LR
  tap(["Tap"]) --> actions["actions.ts<br/>builds the entry"]
  actions --> store[("IndexedDB<br/>append-only")]
  store --> merge["merge()<br/>union by id"]
  cloud[("Cloud copy<br/><i>planned</i>")] -.-> merge
  merge --> project["project()<br/>history → screens"]
  project --> ui(["What you see"])
```

This is what makes sync safe. Two devices can be apart for days and edit the same habit, and joining their histories always gives the same result on both, with nothing lost. A rename on one phone and a week of marks on another end up as one habit with the new name and every mark. Tests check this by simulating many devices with skewed clocks.

## Roadmap

- [x] Daily check-in with done, partial and missed
- [x] Statuses with colours, and custom statuses
- [x] Calendar, stats and editable details
- [x] Installable and offline, with the back gesture working
- [x] Time-zone-safe days, and multi-device merging proven by tests
- [ ] **Streaks.** Partial neither breaks nor extends one.
- [ ] **Schedules.** Some days only, such as Mon, Wed and Fri, so rest days don't count as missed.
- [ ] **Cloud sync, optional.** A small Apps Script in your own Google Sheet, so your data stays yours. Google sign-in is the alternative.
- [ ] **Reminders.** A notification at the time you choose, sent by a scheduled job.
- [ ] **Backup.** Export and import are built and tested, and hidden until they give clear feedback (add `?backup` to the address).
- [ ] **Sharing** progress with a friend
- [ ] **Firefox on Android:** fix a blank screen on the first back gesture in the installed app

## Development

```bash
pnpm install
pnpm exec playwright install chromium   # once, for the tests
pnpm dev
```

| Command | What it does |
|---|---|
| `pnpm test:data` | 86 logic tests, no browser, about 3 s: models, actions, time zones, devices apart for days |
| `pnpm test:ui` | 68 tests that drive the built app in a phone-sized Chromium, the way a person would |
| `pnpm test` | Both. Every push to `main` runs them, then deploys to GitHub Pages. |

**Stack:** Preact, TypeScript and Vite, with no router, state library or CSS framework. `src/model.ts` and `src/actions.ts` are pure logic, `src/store.ts` is the only file that touches storage, and the screens only draw. [CLAUDE.md](CLAUDE.md) has the rules that keep saved data safe.
