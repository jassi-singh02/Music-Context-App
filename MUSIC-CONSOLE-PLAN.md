# Music Console planning doc

Dec 14, 2026 · @Jaskaran · last updated Dec 14, 2026 (grilling rounds 1–4 merged; Phase 0 shipped)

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

These come from the whiteboard, the notebook answers to the 15 guiding questions, and grilling rounds 1–4 (Dec 14).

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
| Shelf fields | `source_type` (fixed list) + optional `source_detail` + optional capture note (why you saved it) |
| Rating | 0.5–10 in half steps, optional, lives on log entries. Slider on desktop; decimal-keypad text input on phone |
| Listening log | A timeline of dated entries per album (date, optional rating, optional note). New thoughts go in a new entry; old entries stay. Entries can be edited or deleted to fix mistakes. The album shows its most recent rating. No automatic entries: the goal is intentional listening |
| Archive | Soft delete. Archiving hides an album from every list but keeps everything; restore brings it back as it was. Permanent delete only from the plain Archive page, with a confirmation |
| Matching ambiguity | On search, you pick from the candidates and that counts as verification. Automatic paths match only when clearly confident; otherwise unverified with candidates attached, fixable from the album page. "Add anyway" for albums that resolve nowhere. Classical is a manual pick in Phase 1 |
| Unchecked recs | None on screen anywhere. Context's rec line and the report's recs are removed until Phase 2 |
| Style | Extend the dark editorial look, lighter: charcoal or lighter green background, body text ≥ 4.5:1 contrast (WCAG AA), slightly larger body text. Palette picked from 2–3 screenshot options before restyling |
| Saving context | Starring context sets the album's deep-dive flag |
| Discovery sources | Blogs (Pitchfork, Fantano), forums (4chan/Reddit image charts), Instagram, TikTok, YouTube (Fantano, Deep Cuts), NTS Radio, car radio via Shazam, friends. All should fit in the app somehow |
| Most-wanted feature | A playlist builder: something to play, or a way to go through the to-listen list |

**Source types (fixed):** friend, publication, chart, forum, radio, video, social, shazam, ai_rec, lastfm, manual. `source_detail` holds the specifics ("Maya", "Pitchfork BNM", "NTS – Hessle Audio show").

**Shelf model**

- **Status** is a two-step pipeline: `to_listen` → `done`.
- **Favorite** and **deep dive** are independent flags. An album can be both.
- Favoriting an album sets status = `done` automatically.
- There is no separate "listened" field; status = `done` means listened.
- Status can go backwards: `done` → `to_listen` for re-listens. Un-favoriting leaves status = `done`.
- **Favorites are unlimited.** You hand-order them (drag-and-drop on desktop; phone in Phase 4: drag if it works on touch, else up/down arrows). The first 20 show as the grid on the Collection tab. The rest sit behind a "See all favorites" view.
- **Rating is optional.** You can favorite or save an album without rating it.
- **The Done view** = status `done` and not a favorite. Albums you've heard but didn't love keep their log there.

**The action row.** Every album card everywhere has the same row: **[To Listen] [Done] [★ Favorite] [Deep dive]**.

- ★ also sets status = `done`; deep dive is a flag on top of either status.
- The highlighted default depends on the screen: **Done** on the Listening tab (source `lastfm`), **To Listen** on search and recs.
- Tapping saves immediately. On search, a skippable source picker follows (last-used source preselected, optional capture note); skipping records `manual`. Recs fill their source automatically.
- Deep dive on an unsaved album saves it with the screen's default status, plus the flag.
- Removal isn't in the row: **Archive** lives on the album page.

**Log entries.**

- Moving To Listen → Done (or ★ from To Listen) opens a quick, skippable "log this listen" form dated today.
- "Log a listen" on the album page adds re-listens; status stays Done.
- Moving back to To Listen creates nothing. Saves from the Listening tab create nothing (Phase 5 may suggest entries from scrobbles).

## Screens

The Shelf is the home screen and the core of the app. The other screens feed it or act on it.

### 1. The Shelf (home)

Two tabs. **Collection** is the default.

- **Collection:** favorites grid (first 20, hand-ordered; click a cover for notes, rating, context), To Listen, Deep Dive, Done. Later: artists and scenes on the To Listen side (Phase 4).
- **Listening:** Last.fm top-album charts (7 days … all time), each album with the action row (default Done). The listening report stays, without recs until Phase 2. Later: on-shelf / off-shelf markers (Phase 5).

### 2. Album page

- See: cover, year, country, genre/scene chips, tracklist, Spotify link, verified badge, current rating, the log timeline, source and capture note, status, flags, context. Unverified albums show their candidates to pick from.
- Do: the action row, log a listen (date, rating 0.5–10, note), edit or delete an entry, star context (sets deep dive), open in Spotify, archive.

### 3. Add album (quick capture, phone-first)

- See: a search box that resolves as you type (candidates with cover, year, artist), plus a source picker after saving.
- Do: pick a candidate and save to To Listen in two taps, with an optional capture note ("Maya said track 3"). "Add anyway" if nothing resolves.

### 4. Recommendations

- See: recs from Claude and Last.fm, each with a reason, a verified or unverified badge and a Spotify link.
- Do: save, dismiss, mark "already heard it" or "not my taste," or "check reviews" (on-demand web search).

### 5. Diary

- See: every log entry, newest first, Letterboxd-style.

### 6. Archive

- A plain utility list of archived albums. Do: restore, or delete permanently (with confirmation).

### 7. Playlist builder

- See: your To Listen and Deep Dive lists as playlist sources.
- Do: build a Spotify playlist (first track of each album, or full albums) and refresh it as the list changes.

## Data model

Five tables in Phase 1–2, with more added only when a feature needs them. Listening history is never copied in: Last.fm stays the source of truth for plays.

| Table | Holds | Key fields | Phase |
| --- | --- | --- | --- |
| albums | Every real album (release group) the app knows about, checked once | artist, title, year, cover, country, musicbrainz\_release\_group\_id, deezer\_id, spotify\_id, upc, performers (classical only), verified | 1 |
| shelf\_entries | Your relationship to an album (one per album) | album, status (to\_listen / done), favorite, favorite\_position, deep\_dive, source\_type, source\_detail, capture\_note, added\_at, done\_at, archived\_at (nullable: soft delete), match\_candidates (JSON, for unverified automatic saves) | 1 |
| log\_entries | The listening timeline: one row per listen or new thought | shelf\_entry, listened\_on (date), rating (0.5–10 in half steps, nullable), note (nullable), created\_at, updated\_at | 1 |
| album\_context | Claude's structured context for an album, stored so it loads instantly the second time | album, genres, scene, country, era, key\_tracks, why\_it\_matters, model, starred, created\_at | 2 |
| recommendations | A rec linking one album (or a listening report) to another | from\_album or report period, to\_album, reason, rec\_source (claude / lastfm), feedback (pending / saved / dismissed / heard / not\_my\_taste), review\_check (nullable JSON: summary + cited sources) | 2 |
| follows | Artists and scenes on the To Listen side | type (artist / scene), name, musicbrainz\_id, note | 4 |
| playlists | Spotify playlists the console builds and refreshes | spotify\_playlist\_id, source list, mode (first track / full album), last\_refreshed | 3 |

A recommended album goes through the resolver and lives in `albums` like any other, so saving a rec is one click. Country comes from MusicBrainz (the artist's area), not from Claude.

## Phases

Six phases, each ending with something usable. The playlist builder, your most-wanted feature, is Phase 3: it needs a shelf to build from and Spotify IDs to build with.

### Phase 0: Foundation

- Before restructuring: README rewritten as the project history (Music Context App → Music Console) with screenshots in `docs/screenshots/`; the live-demo link removed. ✅
- Postgres on Railway, migrations (`node-pg-migrate`, SQL files, run as Railway pre-deploy), nightly `pg_dump` backup to a Railway Bucket (Postgres 18; first restore verified on an empty DB). ✅
- One-password lock on the whole app (90-day rolling signed cookie, login attempt limit); CORS removed (same-origin). ✅
- Last.fm username moves to config; delete the username form. ✅
- Server refactored into `server/lib/` (config, http, lastfm, claude, parse-json, db, auth); Claude calls use structured outputs; parse failures return a clean 502; timeouts and `ok` checks on every outside call; model in one config value (default `claude-sonnet-5-5`). ✅
- Client router (react-router) with `/` and `/login`. ✅

**Done when:** the current app runs on the new structure, behind a password, connected to an empty database that gets backed up.

### Phase 1: The Shelf

Shipped in three slices so each can be seen and steered.

**1a: find, save, log** (built Dec 14, on branch `slice-1a`)

Notes from building it:

- Palette A chosen (`docs/design/palettes/collection-A.png`); body text 17px; error text gets its own color, since the coral accent is 3.7:1 and only used for marks.
- Deezer's release date belongs to the edition (a 2009 remaster), so a stripped edition suffix means no year until MusicBrainz supplies the original.
- MusicBrainz enrichment (release-group link, country, original year) runs in the background and retries on the next album-page visit; MusicBrainz was shedding ~40% of requests with 503s on Dec 14. It matches strictly by name, so an album whose canonical MusicBrainz title differs (Trans-Europe Express is "Trans Europa Express" there) stays without country rather than risk a wrong link.
- A favorite moved back to To Listen keeps its ★ (a re-listen of a favorite).
- Picking from candidates on unverified automatic saves lands with the Listening-tab action row in 1b, the first automatic path.


- Palette pick (2–3 screenshot options of the Collection tab), then restyle to the chosen palette.
- Resolver: Deezer → MusicBrainz → unverified, at the release-group level. Test lookups (Dec 14): Deezer found Afrique Victime, A Hermitage, Obaa Sima, SAW 85-92 and Junior Mesa, but lists editions separately and its top hit can be wrong (Jambinai returned a soundtrack first). MusicBrainz is patchy as a search but is the source for country; filter to primary type Album. Deezer lists classical under the orchestra.
- `albums`, `shelf_entries` and `log_entries` tables.
- Search/add page with candidate picking, "Add anyway," the post-save source picker.
- Album page: action row, log timeline (add, edit, delete), archive, Spotify search link. Context is today's context with the rec line removed.

**1b: the Collection** (built Dec 14, on branch `slice-1b`)

- Collection tab: favorites grid with drag-and-drop, To Listen, Deep Dive, Done.
- The action row on every card, including the Listening tab (default Done, source `lastfm`).

Notes from building it:

- The Collection is now `/` and Listening moved to `/listening`. Each list shows its first 30 (favorites 20), with "See all" pages at `/collection/<list>` loading 100 at a time.
- Favorites reorder with the ⠿ handle: drag with a mouse, or focus the handle and press Space, an arrow key, then Space. The server takes the full order at once and rejects a stale one (another tab changed favorites), so the grid reloads. Reordering only works when every favorite is on screen; past 20, use See all. The handle is hidden on touch screens until Phase 4.
- An album flagged Deep dive shows in both its status list and Deep Dive. A favorite queued for a re-listen shows in both Favorites and To Listen.
- Marking a To Listen album Done, in any list or on the Listening tab, opens the log form in place before the album moves lists.
- Listening-tab saves match the Last.fm name against Deezer: artist + album first, then a looser search, then the title alone (catches transliterated artist names: Last.fm "Bravo" vs Deezer "Браво"). An exact name match saves verified. Otherwise the album saves unverified, and its page offers the top 5 candidates plus a search. Picking one repoints the entry and keeps its log, rating and source. If the picked album is already a separate entry, the page links to it rather than merging.
- Chart rows already on the shelf link to their album page, matched by normalized artist + title.

**1c: finish** (built Dec 14, on branch `slice-1c`)

- Remove the report's recs; restyle the login screen.
- Diary page; Archive page with restore and permanent delete.
- Fix edge cases found while using 1a and 1b.

Notes from building it:

- The report now returns only the summary and through-line; its prompt no longer asks for recs. Recs come back in Phase 2, checked against the catalog.
- Diary at `/diary` (in the nav): every log entry newest first, grouped by month, 100 at a time. Albums in the archive drop out of it, like every other list.
- Archive at `/archive` (linked next to Log out and from an archived album's banner). Permanent delete only works on archived albums, asks for confirmation, and removes the album row too, so its entry and log go with it; a later re-add starts fresh.
- Edge case fixed: search results for an archived album showed a working action row that changed a hidden entry. They now link to the album page to restore it, matching the Listening tab.

**Done when:** you can search an album, save it to To Listen or Favorites, log listens on a timeline, and open it on Spotify.

**Resolver check (Dec 15).** `npm run check-resolver` (in `server`) runs albums through matching without touching the database: your Last.fm top albums plus known-hard cases, or your own "Artist - Title" list. First run, 113 albums: 101 matched automatically, 12 left unverified. Findings:

- One wrong match: Last.fm "Weezer / Weezer" verified as a 2026 album titled "Weezer" (Deezer calls the debut "Weezer (Blue Album)"). Fixed: a self-titled name the artist also uses as "Title (...)" stays unverified.
- Classical albums credited to the composer ("Johann Sebastian Bach") got random recordings as candidates. Fixed: unverified saves also search by title alone, and exact-title results are listed first, so Glenn Gould's recordings top the list.
- When an album has several Deezer editions, the plain one is preferred over deluxe/remaster editions.
- Unverified but fixable in one click: artist aliases (Ms. Lauryn Hill vs Lauryn Hill), artist names in another script (高中正義 vs Masayoshi Takanaka), Peter Gabriel's four self-titled albums.
- Not on Deezer under the searched names: some Japanese titles (ひこうき雲, 君の名は。, オン・ギター); candidates there are covers by other artists.
- Deezer's year is often a reissue date even without "Remastered" in the title (Souvlaki 2008, Music Has the Right to Children 2013). MusicBrainz enrichment corrects it (At the Drive-In: Deezer 2011, MusicBrainz 2000), but MusicBrainz was refusing most requests on Dec 14–15, so many years stay wrong until it answers.
- MusicBrainz sample (20 albums, many requests refused): corrected years for Bloom (2013 → 2012), Obaa Sima (2015 → 1994), Tezeta (2021 → 1976), Relationship of Command (2011 → 2000), and filled Night Train (1963). One wrong link: Another Green World got a 1989 EP, because MusicBrainz's search missed the 1975 album. Fixed: an album with 7+ tracks never links to an EP.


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
- Long-form reviews on log entries (and the review-blog export below).
- Track flags with notes (Phase 2, with key tracks in context).
- Web-search grounding for *every* AI rec (only on-demand checks are planned, in Phase 2).
- Comparing recordings of the same classical piece.
- Year in review, Letterboxd-style.
- Export notes and ratings as drafts for the album review blog.
- Artist deep-dive mode: work through a discography in order.
- New-release alerts for artists you rate highly.
- Native phone app.

## Open questions

Settled in rounds 1–4: Connect, shelf model, album identity, sources, Shelf tabs, context, rec grounding, session length, model, action row, matching ambiguity, classical, deep dive, status reversals, favorites ordering, archive, rating scale, listening log, slices.

- [x] Palette: A, "Lifted baize" (Dec 14).
- [ ] Scenes: free-text names you type, or picked from MusicBrainz/Last.fm tags? (Phase 4)
- [ ] Playlist builder: first track per album or full albums by default? (Phase 3)
