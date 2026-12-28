# Music Console

A personal shelf for the albums I own and want to hear, built on my listening history from Last.fm, a service that records what I play.

![The Music Console collection page: a grid of album covers with titles, artists and years, and filters for mood and style on the left](docs/screenshots/collection.png)

## The problem

I have a few hundred albums and never know what to play next. Recommendations from friends and from blogs I've read get lost.

I also want to be more intentional about the art I take in. Big tech algorithms funnel us into passive listening, until music starts to feel like Muzak: background sound that nobody chose. I want to avoid that.

## What you can do with it

- **See your albums on shelves**, including ones you haven't played in a while and ones you never finished.
- **Save an album in a few taps** and note where it came from, such as a friend, a blog or the radio.
- **Find something that fits the moment** by mood, style, decade or your own tags.
- **Rate albums and keep a diary** of what you thought of them.
- **Get a few recommendations each week**, each with a reason, based on what you played.

## Screenshots

The app is private and I'm the only user, so there is no public demo. These screenshots show my real collection.

**The shelves.** Albums I haven't played in a while, and albums I only heard part of.

![Two wooden shelves of album covers. The top one is labeled "Haven't played in a while" and the bottom one "Only heard part of"](docs/screenshots/shelves.png)

**An album page.** My rating, how often I've played it, and the facts about the record.

![The album page for Madvillainy by Madvillain, showing the cover, release date, genres, a rating of 9 out of 10, 30 plays and 14 of 22 tracks heard](docs/screenshots/album-page.png)

**Recommendations.** A new batch each week. Albums the app can't confirm are marked "Unverified".

![The weekly recommendations page, listing Unity by Larry Young and Poinciana by Ahmad Jamal with a reason for each, and Drumming by Steve Reich marked Unverified](docs/screenshots/weekly-recommendations.png)

**On a phone.** The same shelves and album pages, sized for a small screen.

<p>
  <img src="docs/screenshots/phone-shelves.png" width="300" alt="The phone view of two shelves, Recently added and Rated, with records peeking out of their sleeves">
  <img src="docs/screenshots/phone-album-page.png" width="300" alt="The phone view of the Madvillainy album page, with the cover, genres, rating and play count">
</p>

## Why I rebuilt it

The first version had AI write about each album. It read well, but nothing checked whether it was right.

Now the facts come from music databases and Wikipedia, and AI handles the recommendations. The app looks up every album it recommends in a music database, and marks the ones it can't find.

One small piece of AI writing is left from the first version. On the History page I can ask for a short report on my recent listening. It isn't fact-checked.

## How it was built

I made the product and design decisions: what the app does, how it works and how it looks. Claude Code, an AI coding tool, did most of the building.

We worked in small pieces. The decisions, and the ideas I dropped, are written down in the [project plan](MUSIC-CONSOLE-PLAN.md).

## What's next

- **Better recommendations.** I want to build my own way of choosing music that isn't simply asking AI. It would learn from my ratings, tags and listening history.
- **Shelves as Spotify playlists.** This is built, but I haven't tested it with a live Spotify account yet.
- **Faster saving.** I want to save something I heard in the car or saw online in under 10 seconds.
- **Gentle reminders.** The app should notice what I've played and remind me what's still waiting.

## Technical details

### Stack

- **Client:** React 19 and Vite
- **Server:** Node and Express 5
- **Database:** Postgres
- **AI:** Anthropic Claude
- **Hosting:** Railway

All API keys stay on the server. The browser never sees them. The whole app sits behind one password.

### Running locally

You need Node 22.22 or newer, a local Postgres (such as Postgres.app), a [Last.fm API key](https://www.last.fm/api/account/create) and an [Anthropic API key](https://console.anthropic.com/). Discogs and Spotify keys are optional.

1. Copy `server/.env.example` to `server/.env` and fill it in.
2. Run `npm install` in both `server/` and `client/`.
3. Run `createdb music_console`, then `npm run migrate` in `server/`. Run the migrate step again whenever you pull new changes.
4. Run `npm run dev` in `server/` (port 3001) and in `client/` (port 5173). Vite passes `/api` requests to the server.

`npm test` in `server/` runs the unit tests. `npm run check-resolver` and `npm run check-writeups` check album matching and the Wikipedia and Discogs lookups against real albums, without touching the database.

### Installing it on a phone

The deployed app installs to the home screen. On an iPhone, open it in Safari, then choose Share and Add to Home Screen. It opens full screen with its own icon and keeps its own login, so expect to log in once more there.

Without a connection it shows an offline page. Nothing else is stored on the phone. Install it from the deployed address, because the offline page only works over HTTPS.

### Data sources

- **Listening history:** Last.fm.
- **Album facts:** Deezer, MusicBrainz, Wikidata and Wikipedia.
- **Mood scores:** ReccoBeats.
- **Album links:** Spotify.
- **Recommendations:** Claude and Last.fm's similar artists.

Album pages show text from Wikipedia (CC BY-SA 4.0, credited and linked next to each excerpt) and live data from Discogs.

This application uses Discogs’ API but is not affiliated with, sponsored or endorsed by Discogs. ‘Discogs’ is a trademark of Zink Media, LLC.

## Before this: Music Context App

> A platform that takes your recent music history from LastFM and provides historical/musical context to each track

That was the original description. Music Context App pulled my top albums from Last.fm and used Claude to explain them: where each one sat in its genre, some history, and one specific musical detail. It also suggested a related album and wrote a report on what my top five had in common.

Anyone could type in a public Last.fm username and try it. There was no database and nothing to save. I told the AI to be concrete, to skip generic praise and not to guess at the listener's mood.

It taught me that AI writes good prose but states facts from memory, and I had no way to know which ones were wrong. I also wanted somewhere to keep albums, not only read about them. So it became Music Console.

| Pick a user | Top albums by period | AI text for an album |
| --- | --- | --- |
| ![The first version's start page, asking for a Last.fm username](docs/screenshots/01-username.png) | ![The first version's list of top albums from the last 7 days](docs/screenshots/02-top-albums.png) | ![The first version's AI-written text about Selected Ambient Works 85-92 by Aphex Twin, with a suggested album below](docs/screenshots/03-context.png) |
