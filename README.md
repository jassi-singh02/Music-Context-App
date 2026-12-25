# Music Console (formerly Music Context App)

A personal music console: a shelf of albums to listen through, sitting beside my Last.fm history. The console holds what I *intend* to listen to; Last.fm holds what I actually play.

This is a private, single-user app. It's being rebuilt in phases; the plan lives in [MUSIC-CONSOLE-PLAN.md](MUSIC-CONSOLE-PLAN.md).

## History

### v1–v2: Music Context App

The first version pulled my top albums from Last.fm and used Claude to explain them: genre placement, historical context, one specific musical detail per album, plus a listening report that found the through-line across my top five for a chosen period.

Anyone could enter a public Last.fm username. The prompts asked for concrete detail over generic praise and banned speculating about the listener's mood or restating play counts.

| Pick a user | Top albums by period | Context for an album |
| --- | --- | --- |
| ![Username form](docs/screenshots/01-username.png) | ![Top albums, last 7 days](docs/screenshots/02-top-albums.png) | ![Expanded context for Selected Ambient Works 85-92](docs/screenshots/03-context.png) |

What it taught me: the model writes good prose, but it also writes album facts and recommendations from memory, and nothing checked them.

### v3: Music Console (in progress)

The rebuild turns the app into a shelf, a bit like Letterboxd for albums:

- **Find → Vet → Save → Listen → Nudge.** Recs come from Claude, Last.fm, charts, friends and blogs.
- **Code supplies the facts, the model supplies the judgment.** Every album is resolved against Deezer and MusicBrainz; anything that doesn't resolve is marked unverified.
- **Last.fm supplies the behavior.** Scrobbles show what I actually played, with no manual logging.
- **A playlist builder** turns the to-listen list into a Spotify playlist for the car.

## Stack

React 19 + Vite · Express 5 · Last.fm API · Anthropic Claude · Railway. Postgres (Railway) arrives in Phase 0.

All API keys live server-side; the client never sees them.

## Running locally

Needs Node 20.11+, a local Postgres (e.g. Postgres.app), a [Last.fm API key](https://www.last.fm/api/account/create) and an [Anthropic API key](https://console.anthropic.com/).

1. Copy `server/.env.example` to `server/.env` and fill it in.
2. `createdb music_console`, then `npm run migrate` in `server/`.
3. `npm install && npm run dev` in `server/` (:3001) and `client/` (:5173). Vite proxies `/api` to the server.

`npm test` in `server/` runs the unit tests. `npm run check-resolver` and `npm run check-writeups` check album matching and the Context tab's sources against real albums without touching the database.

## On your phone

The deployed app installs to the home screen. On an iPhone: open it in Safari, then Share → Add to Home Screen. It opens full screen with its own icon, and keeps its own login, so expect to log in once more there. Without a connection it shows an offline page; nothing else is stored on the phone.

Install from the deployed address: the offline page only works over HTTPS.

## Data sources

Album facts come from Deezer and MusicBrainz. The Context tab shows text from Wikipedia (CC BY-SA 4.0, credited and linked next to each excerpt) and live data from Discogs. Claude writes the recommendations only.

This application uses Discogs’ API but is not affiliated with, sponsored or endorsed by Discogs. ‘Discogs’ is a trademark of Zink Media, LLC.
