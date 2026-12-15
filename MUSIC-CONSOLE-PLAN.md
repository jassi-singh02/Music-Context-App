# Music Console planning doc

Dec 14, 2026 · @Jaskaran · last updated Dec 14, 2026 (grilling round 1 decisions merged)

## Vision and guiding principles

The Music Console is a shelf of music to listen through, like a virtual vinyl collection: favorite albums, a to-listen list, and scene deep cuts. It replaces the Music Context App but keeps its plumbing (Express server, Last.fm, Claude API, Railway).

**The key idea:** what you mostly listen to (Last.fm history) isn't what you're trying to listen to. The console holds your intent; Last.fm holds your behavior. Showing the two side by side is what Last.fm alone can't do.

**Flow:** Find → Vet → Save → Listen → Nudge

("Connect" was dropped: for one user, the Last.fm username is config, and Spotify is a one-time setup screen in Phase 3.)

**Principles**

- Code supplies the facts, the model supplies the judgment. Album metadata, country and year come from Deezer and MusicBrainz, never from Claude's memory.
- A complement to Spotify's algorithm, not a replacement. Listening happens in Spotify; the console decides what to listen to.
- Saving an album should take two fields at most (source, optional note).
- Every phase ends with something usable on its own.
- Single user, private. No public demo, no multi-user features.

## Decisions so far

These come from the whiteboard, the notebook answers to the 15 guiding questions, and grilling round 1 (Dec 14).

| Topic | Decision |
| --- | --- |
| Purpose | A shelf for all music recommendations; a complement to Spotify's algorithm |
| Users | Just me. The whole app is private behind one password. The public demo is retired; the README tells the project's history with screenshots instead |
| Last.fm user | Username comes from config (env var). The username form is deleted |
| Where it's used | Desk and phone. Phone is for capturing recs from people or things seen online |
| Database | Postgres on Railway (Hobby), with a nightly `pg_dump` backup job. Hobby has no volume backups or PITR (Pro only) |
| Album identity | One row per release group (the work, not the edition). Deluxe and remaster editions map onto it; Deezer/Spotify IDs point at the best edition. **Classical:** different recordings (performers/conductor) are separate rows |
| Album context | Phase 1: today's context, with the rec line removed. Phase 2: structured and scannable (genre, scene, country, era, key tracks, short "why it matters") laid out as chips/cards, not paragraphs |
| Recs and vetting | Every rec is checked against Deezer/MusicBrainz. Unmatched recs show as unverified; matched ones get Spotify links |
| Rec sources | Claude (picks names from memory, never metadata) plus Last.fm similar-artist data |
| Rec grounding | Optional "check reviews" step: a Claude web search over critical reviews/blogs, run only on demand (button) or when a rec is saved. Never on every rec. Estimated cost below |
| Rec feedback | Saved, dismissed, already heard it, not my taste |
| Shelf fields | `source_type` (fixed list) + optional `source_detail` + optional note |
| Rating | 10-point scale, optional |
| Saving context | Starring context sets the album's deep-dive flag |
| Discovery sources | Blogs (Pitchfork, Fantano), forums (4chan/Reddit image charts), Instagram, TikTok, YouTube (Fantano, Deep Cuts), NTS Radio, car radio via Shazam, friends. All should fit in the app somehow |
| Most-wanted feature | A playlist builder: something to play, or a way to go through the to-listen list |

**Source types (fixed):** friend, publication, chart, forum, radio, video, social, shazam, ai_rec, lastfm, manual. `source_detail` holds the specifics ("Maya", "Pitchfork BNM", "NTS – Hessle Audio show").

**Shelf model**

- **Status** is a two-step pipeline: `to_listen` → `done`.
- **Favorite** and **deep dive** are independent flags. An album can be both.
- Favoriting an album sets status = `done` automatically.
- There is no separate "listened" field; status = `done` means listened.
- **Favorites are unlimited.** You hand-order them, and the first 20 show as the grid on the Collection tab. The rest sit behind a "See all favorites" view.
- **Rating is optional.** You can favorite or save an album without rating it.
- **The Done view** = status `done` and not a favorite. Albums you've heard but didn't love keep their notes and rating there.

## Screens

The Shelf is the home screen and the core of the app. The other screens feed it or act on it.

### 1. The Shelf (home)

Two tabs. **Collection** is the default.

- **Collection:** favorites grid (first 20, hand-ordered; click a cover for notes, rating, context), To Listen, Deep Dive, Done. Later: artists and scenes on the To Listen side (Phase 4).
- **Listening:** Last.fm top-album charts (7 days … all time), each album with a Save button. Later: on-shelf / off-shelf markers (Phase 5).

### 2. Album page

- See: cover, year, country, genre/scene chips, tracklist, Spotify link, verified badge, your rating and note, source, status, flags, context.
- Do: rate (1–10), write a note, mark done, favorite, star context (sets deep dive), open in Spotify.

### 3. Add album (quick capture, phone-first)

- See: a search box that resolves as you type, plus a source picker.
- Do: save to To Listen in two taps, with an optional note ("Maya said track 3").

### 4. Recommendations

- See: recs from Claude and Last.fm, each with a reason, a verified or unverified badge and a Spotify link.
- Do: save, dismiss, mark "already heard it" or "not my taste," or "check reviews" (on-demand web search).

### 5. Playlist builder

- See: your To Listen and Deep Dive lists as playlist sources.
- Do: build a Spotify playlist (first track of each album, or full albums) and refresh it as the list changes.

## Data model

Four tables in Phase 1–2, with more added only when a feature needs them. Listening history is never copied in: Last.fm stays the source of truth for plays.

| Table | Holds | Key fields | Phase |
| --- | --- | --- | --- |
| albums | Every real album (release group) the app knows about, checked once | artist, title, year, cover, country, musicbrainz\_release\_group\_id, deezer\_id, spotify\_id, upc, performers (classical only), verified | 1 |
| shelf\_entries | Your relationship to an album (one per album) | album, status (to\_listen / done), favorite, favorite\_position, deep\_dive, rating (1–10, nullable), source\_type, source\_detail, note, added\_at, done\_at | 1 |
| album\_context | Claude's structured context for an album, stored so it loads instantly the second time | album, genres, scene, country, era, key\_tracks, why\_it\_matters, model, starred, created\_at | 2 |
| recommendations | A rec linking one album (or a listening report) to another | from\_album or report period, to\_album, reason, rec\_source (claude / lastfm), feedback (pending / saved / dismissed / heard / not\_my\_taste), review\_check (nullable JSON: summary + cited sources) | 2 |
| follows | Artists and scenes on the To Listen side | type (artist / scene), name, musicbrainz\_id, note | 4 |
| playlists | Spotify playlists the console builds and refreshes | spotify\_playlist\_id, source list, mode (first track / full album), last\_refreshed | 3 |

A recommended album goes through the resolver and lives in `albums` like any other, so saving a rec is one click. Country comes from MusicBrainz (the artist's area), not from Claude.

## Phases

Six phases, each ending with something usable. The playlist builder, your most-wanted feature, is Phase 3: it needs a shelf to build from and Spotify IDs to build with.

### Phase 0: Foundation

- Before restructuring: README rewritten as the project history (Music Context App → Music Console) with screenshots in `docs/screenshots/`; the live-demo link removed. ✅
- Postgres on Railway, migrations (`node-pg-migrate`, SQL files, run as Railway pre-deploy), nightly `pg_dump` backup to a Railway Bucket. ✅ code / ⏳ Railway setup
- One-password lock on the whole app (90-day rolling signed cookie, login attempt limit); CORS removed (same-origin). ✅
- Last.fm username moves to config; delete the username form. ✅
- Server refactored into `server/lib/` (config, http, lastfm, claude, parse-json, db, auth); Claude calls use structured outputs; parse failures return a clean 502; timeouts and `ok` checks on every outside call; model in one config value (default `claude-sonnet-5-5`). ✅
- Client router (react-router) with `/` and `/login`. ✅

**Done when:** the current app runs on the new structure, behind a password, connected to an empty database that gets backed up.

### Phase 1: The Shelf

- Resolver: Deezer → MusicBrainz → unverified. Matches at the release-group level.
- `albums` and `shelf_entries` tables.
- Collection tab: favorites grid, To Listen, Deep Dive, Done. Listening tab: Last.fm charts with Save buttons.
- Album page with rating, note, source, status, favorite and deep-dive flags. Context is today's context with the rec line removed.
- Add-album search box; Spotify search links (no API).

**Done when:** you can search an album, save it to To Listen or Favorites, and open it on Spotify.

### Phase 2: Context and recs, rebuilt

- Structured context as chips/cards: genre, scene, country (from MusicBrainz), era, key tracks (checked against the resolved tracklist), short "why it matters."
- Claude returns only album names for recs; the resolver checks every rec.
- Context and recs are stored, so they load instantly the second time.
- Last.fm similar-artist recs alongside Claude's.
- Rec feedback buttons; starring context sets deep dive.
- "Check reviews": on demand or on save, a Claude call with the web search tool (capped at 3 searches) that returns a short critical-consensus summary with cited sources. Stored on the rec so it never runs twice.

**Cost estimate per "check reviews"** (Dec 2026 prices: web search $10 per 1,000 searches; Sonnet 5.5 $2 / $10 per 1M input/output tokens; Haiku 5.5 $0.10 / $0.50):

| Model | Searches (≤3) | Tokens (~25K in, ~800 out) | Total |
| --- | --- | --- | --- |
| Sonnet 5.5 | $0.01–0.03 | ~$0.06 | **~$0.07–0.09** |
| Haiku 5.5 | $0.01–0.03 | ~$0.003 | **~$0.015–0.035** |

At 20 checks a month that is under $2 on Sonnet. The search fee, not tokens, dominates on Haiku. To be measured against real usage once built.

**Done when:** every rec you see is verified or clearly marked unverified, and context loads in under a second for albums you've opened before.

### Phase 3: Spotify and the playlist builder

- One-time Spotify setup screen (OAuth, Personal tier, needs Premium).
- Exact Spotify album IDs via UPC, looked up once and cached.
- Build a playlist from To Listen or Deep Dive: first track per album, or full albums.
- A rotation playlist that refreshes as you finish albums.

**Done when:** one click turns your To Listen list into a Spotify playlist you can play in the car.

### Phase 4: Capture everywhere

- Installable phone app (PWA) with a two-tap quick add.
- Artists and scenes on the To Listen side.
- Import chart images (Claude reads the image, the resolver checks each album).
- Import Shazam finds from the Spotify playlist Shazam syncs to.

**Done when:** you can save something you heard in the car or saw on Instagram in under 10 seconds from your phone.

### Phase 5: Dashboard and nudges

- Match Last.fm scrobbles to the shelf (via release-group matching); suggest marking albums done.
- History-vs-collection view, a listening-by-country map, a source scoreboard (by `source_type`).
- Weekly email: picks from To Listen, albums sitting too long, last week's highlights.

**Done when:** the console notices what you played without you logging it and reminds you of what's waiting.

## Parking lot

Good ideas that aren't in any phase yet.

- NTS Radio parser: build it as a separate app that feeds the console later.
- Reading your existing 500 Spotify playlists (the old Spotify Web App's export could be reused).
- Instagram and TikTok: these stay manual capture with a source tag. No integrations.
- Web-search grounding for *every* AI rec (only on-demand checks are planned, in Phase 2).
- Comparing recordings of the same classical piece.
- Year in review, Letterboxd-style.
- Export notes and ratings as drafts for the album review blog.
- Artist deep-dive mode: work through a discography in order.
- New-release alerts for artists you rate highly.
- Native phone app.

## Open questions

Settled: password session (90-day rolling), model (`claude-sonnet-5-5`), Connect (dropped), shelf model, album identity, sources, Shelf tabs, context, rec grounding.

Still open (grilling round 2):

- [ ] Does the Listening tab keep the listening report, and does the report's rec list get removed in Phase 1 like the context rec line?
- [ ] What does deep dive mean in practice beyond a flag: flagged tracks, a separate view, a playlist source?
- [ ] Can a `done` album move back to `to_listen` (re-listen)? Does un-favoriting change status?
- [ ] Scenes: free-text names you type, or picked from MusicBrainz/Last.fm tags? (Phase 4)
- [ ] Playlist builder: first track per album or full albums by default? (Phase 3)
