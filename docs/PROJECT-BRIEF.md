# Music Console: project brief

Last updated Dec 26, 2026. Context for an AI collaborator joining the project. The full, detailed plan is `MUSIC-CONSOLE-PLAN.md` in the repo root; this brief summarizes it.

## What it is

Music Console is a private, single-user web app for managing the albums I want to listen to. Think of it as a virtual vinyl shelf, or Letterboxd for albums, that sits next to my Last.fm listening history.

It started as the **Music Context App**, which pulled my top Last.fm albums and had Claude write context about them. The lesson from that version was that the model writes good prose but also states album facts and recommendations from memory, and nothing checked them. The rebuild (v3, "Music Console") keeps the plumbing (Express, Last.fm, Claude API, Railway) and turns the app into a shelf where facts come from real sources.

## Purpose

**The key idea:** what I mostly listen to (Last.fm history) isn't what I'm trying to listen to. The console holds my *intent*; Last.fm holds my *behavior*. Showing the two side by side is something Last.fm alone can't do.

**The flow:** Find → Vet → Save → Listen → Nudge.

- **Find:** recommendations reach me from friends, blogs (Pitchfork, Fantano), forum image charts, Instagram, TikTok, YouTube, NTS Radio, Shazam in the car, and Claude.
- **Vet:** every album is matched against Deezer and MusicBrainz; anything that doesn't match is marked unverified.
- **Save:** one tap into the Collection, either queued (to listen to) or collected (heard it, keep it).
- **Listen:** listening happens in Spotify; the console decides what to listen to. It complements Spotify's algorithm rather than replacing it.
- **Nudge:** the console notices what I played and reminds me of what's waiting.

The feature I want most is a **playlist builder**: one click turns my Queue (or any shelf, filter or tag) into a Spotify playlist I can play in the car.

## Principles

- **Code supplies the facts, the model supplies the judgment.** Album metadata, year, country, genres and context come from Deezer, MusicBrainz, Wikipedia and Discogs, never from Claude's memory.
- **AI only where judgment is the product.** Today that's recommendations. Claude never writes album context, genres or facts.
- **Missing beats wrong.** If a source match is uncertain, show nothing rather than a wrong link.
- Saving an album takes two fields at most (source, optional note).
- Every phase ends with something usable on its own.
- Single user and private: one password on the whole app, no public demo, no multi-user features.
- Plays and the log stay separate: plays are passive Last.fm scrobbles; the log is intentional listening I write myself.

## Core concepts (vocabulary)

- **Album:** one row per release group (the work, not the edition). Deluxe and remaster editions map onto it. Classical recordings by different performers are separate rows.
- **Verified / unverified:** whether the album matched Deezer or MusicBrainz confidently. Unverified albums carry candidates I can pick from on the album page.
- **Collection:** every album I've triaged, heard or not. An album is in it when it has a shelf entry that isn't archived.
- **Add → Queue or Collect:** the one triage step. Queue = in the Collection and tagged to listen to. Collect = in the Collection, with an optional rating, note, date and personal tags.
- **Queue:** a tag on Collection albums (`queued_at`), not a separate list. Logging a listen clears it, unless "keep in queue" is checked.
- **Listening log:** a timeline of entries per album, each with an optional date, rating (0.5–10 in half steps) and note. An undated entry means "heard before". A review is an entry with a note. The album's rating is its latest rated entry.
- **Plays:** Last.fm scrobbles, synced daily. Shown as plays, ≈full listens (plays ÷ track count) and plays per track in the tracklist.
- **Listened pile:** an inbox of albums Last.fm says I've played 50+ times that aren't in the Collection. Each row can be Added or Dismissed.
- **Shelves:** rows on the Collection's home view. Built-in shelves are computed from data: Top shelf (hand-picked, up to 20), Queue, Recently added, Rated, Reviewed, Haven't played in a while, Only heard part of, and my top styles.
- **Personal tags:** my own free-text labels on albums ("car", "sadder"). Spellings are unified by a match key ("Lo-Fi" = "lo fi" = "lofi"), near-duplicates get "Did you mean…?", and tags show as tickets with a punched hole (mustard in dark, cobalt in light) so they never read as genres.
- **Saved shelves:** any combination of Browse all filters saved as a shelf row. Pinning a tag is a shortcut for a shelf whose only rule is that tag.
- **Browse all:** search, filters (tags, energy, feel, style, decade, label, artist, country, and more), grouping and sorting over the whole Collection, all in the browser. One "Find a filter" box finds any filter by name; the list sorts and filters from its column headers.
- **Mood scores:** Energy (Calm, Steady, Loud) and Feel (Dark, Mixed, Bright), averaged from an album's tracks on ReccoBeats. About 83% of the Collection has them; the rest show a dash.
- **Mood map:** the Collection's covers laid out by those scores, louder up and brighter right. Picking an area lists its albums, ready to save as a shelf.
- **Archive:** soft delete ("Remove from collection"). Restorable; permanent delete only from the Archive page.
- **Recommendations:** Claude suggests artist + title with a concrete reason; every rec is resolved against the catalog and filtered (nothing already on the shelf, nothing I've heard a lot, nothing dismissed). There's a Recommendations tab per album and a weekly inbox. Each rec card has **Add** (Queue or Collect), **Rate recommendation** (👍/👎 on the pick, not the album, plus an optional note) and **×** to clear it; a card stays until cleared. Ratings are stored only for now, to feed the rec engine in a later phase.

## Screens

- **Collection** (home): Shelves, Browse all and Mood map views, plus a link to the Listened pile.
- **Album page:** cover, facts, genre chips, personal tags, shelf actions (Add / Queue / Log), and tabs: Album (plays, tracklist with per-track plays), Listening log, Reviews (critic scores and reception from Wikipedia, Discogs rating), Context (Wikipedia summary, people, Discogs styles, links), Recommendations.
- **Reviews:** every dated log entry, newest first.
- **History:** Last.fm charts.
- **Add album:** search Deezer/MusicBrainz and save.
- **Inbox:** the weekly batch of recommendations.
- **Archive** and **Listened pile.**

## Stack and data

- **Client:** React 19 + Vite, react-router, Fuse.js for search. Hand-written CSS in a Riso × Japandi look with two themes, light "Paper and ink" and dark "Record sleeve" (Auto / Light / Dark), Archivo + Source Serif 4. Phone-first layouts.
- **Server:** Express 5 (Node 20), `server/lib/` modules for each concern, `node-pg-migrate` SQL migrations, `node --test` unit tests.
- **Database:** Postgres on Railway, with a nightly `pg_dump` backup. Main tables: `albums`, `shelf_entries`, `log_entries`, `lastfm_library`, `scrobbles`, `album_writeups`, `artists`, `album_lastfm`, `album_moods`, `recommendations`, `pile_dismissals`, `tags`, `album_tags`, `saved_shelves`, `claude_usage`.
- **Sources:** Last.fm (library, scrobbles, similar artists), Deezer (search, tracklists), MusicBrainz (release groups, country, original year, label), Wikidata and Wikipedia (summaries, reception, ratings, genres), Discogs (live only, per its terms), ReccoBeats (energy and valence, by Spotify album id), Claude (recommendations only, logged in `claude_usage`).
- **Hosting:** Railway. Migrations run on `npm start`.

## Where it stands

**Done**

- **Phase 0, Foundation:** Postgres, backups, password lock, server refactor, client router.
- **Phase 1, The Shelf:** search and save, the listening log, Last.fm plays sync, the resolver (Deezer → MusicBrainz → unverified).
- **Phase 2, Context and recs:** tabbed album page, the rec pipeline with feedback and Undo, the weekly inbox, the Context and Reviews tabs from sources, the Collection redesign (Shelves + Browse all), one Collection with the Queue as a tag, the Listened pile, per-track plays, **personal tags (R6d)**, **saved shelves (R6e)** and the **rec card consolidation (R6f: Add · Rate · ×)**.

- **Design pass, part 1 (Dec 25):** light ("Paper and ink") and dark ("Record sleeve") themes with an Auto/Light/Dark choice, the Riso × Japandi look, record shelves in an oak cabinet, the album page rebuilt (stat cards, a tracklist with your plays and everyone's Last.fm plays, liner notes with the record's facts, listening charts, diary cards, your plays under the artist's other names), and one style for links and buttons across the app (account menu, icon row tools, red confirms with Keep). Rule: each fact appears once per page.

- **Design pass, part 2 (Dec 25):** fact boxes, status pills and tag tickets everywhere; whole-row clicks in History, the pile and search; bigger rec covers; a one-line phone top bar, with Collection, Reviews and History in the account menu; shorter History rows; the Zine extras (duotone covers on hover, a "New" sticker on new batches, halftone bands between sections, an ink stamp on Add and Log).

Also done: album pages for every album, the liner notes as a sleeve strip on phones, and the installable phone app (PWA).

- **Phase 3, Spotify, shelves as playlists (Dec 25–26):** S1 exact Spotify albums with match fixing, S2 shelf rules on the server, S3 login, shelf playlists that follow their shelf, and Collect saving to your Spotify library; plus a note in the account menu while Spotify has the app paused. Built and merged, but not yet run against Spotify itself: it paused the app until Dec 27.
- **Browse all redesign and mood map (Dec 26):** the searchable filter rail, column headers, mood scores (ReccoBeats; the AcousticBrainz backup was checked and dropped) and the mood map as a third Collection view.
- **D2, Rate your Collection (Dec 26):** a pass through unrated, unqueued Collection albums, most played first.
- **D3, Years (Dec 26):** an album shows a year only once Wikipedia's infobox (else MusicBrainz) confirms it (Wikidata's date is the last resort); Deezer's reissue years are kept but never shown; rec albums are looked up too, and a daily check retries the rest.
- **Wikidata and Wikipedia lead (Dec 30):** an album's context no longer waits for MusicBrainz, which is often overloaded. Wikidata finds the album, Wikipedia has the article, Discogs and Deezer fill gaps, and MusicBrainz only adds extras in the background (the artist's other names, more links).
- **Reviews redesign (Dec 26, R1–R3):** diary entries in columns like Browse all's list, a stats band (rating histogram, listens by month, you vs critics), and filters by column.

Everything above is merged into `main` (GitHub: `jassi-singh02/Music-Context-App`).

**Next**

- **Spotify live check:** once the pause lifts, connect, switch on the Queue, Collect an album and run Save my Collection; check the Spotify panel at phone width.
- **Small leftovers from the design pass:** rec cards repeat the "Claude" source box on every card; the liner notes' Discogs styles still wear tag tickets, which now mean your own tags.

**Later phases**

- **Phase 4, Capture everywhere:** a two-tap quick add from the phone's home screen, artists and scenes, importing chart images (Claude reads the image, the resolver checks each album), importing Shazam finds.
- **Phase 5, Dashboard and nudges:** suggestions to log albums I've played through, time listened, a listening-by-country map, a source scoreboard, a weekly email.

**The rec engine** comes last: rec ratings and tags as input, a bigger design job.

**Parking lot (not scheduled):** syncing the style shelves to Spotify, an NTS Radio parser as a separate app, reading my existing Spotify playlists, long-form reviews and a review-blog export, bulk tagging, tags and rec ratings as input to recs, a view of past rec ratings, hiding or reordering built-in shelves, a year-in-review, an artist discography mode, new-release alerts, a native phone app.

**Open questions:** whether scenes are free text or picked from MusicBrainz/Last.fm tags (Phase 4); whether to lower the Listened pile threshold below 50 plays.

## How the work is done

- The plan lives in `MUSIC-CONSOLE-PLAN.md`. Decisions are made in "grilling" rounds (numbered questions with a recommended answer each) before building, then recorded in the plan with build notes.
- Work ships in small **slices** (1a, 2e, R6d…), each on its own branch, merged into `main` with a merge commit.
- Each slice is checked with unit tests, a local server against a local copy of the data, and a pass through the real UI in a browser.
- Writing style in the app and docs: plain, specific, no marketing language. Album facts are never invented.
