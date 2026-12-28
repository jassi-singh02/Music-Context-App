# Music Console planning doc

Dec 14, 2026 · @Jaskaran · last updated Dec 28, 2026 (R4: one review per album; Dec 26: restored the sections after Phase 2 that the R3 commit cut off; recorded the Dec 25–26 merges)

## Vision and guiding principles

The Music Console is a shelf of music to listen through, like a virtual vinyl collection: one Collection of every album you've triaged (queued or collected), a Listened pile of what Last.fm says you've played but haven't triaged, and a log of what you've listened to and what you thought. It replaces the Music Context App but keeps its plumbing (Express server, Last.fm, Claude API, Railway).

**The key idea:** what you mostly listen to (Last.fm history) isn't what you're trying to listen to. The console holds your intent; Last.fm holds your behavior. Showing the two side by side is what Last.fm alone can't do.

**Flow:** Find → Vet → Save → Listen → Nudge

("Connect" was dropped: for one user, the Last.fm username is config, and Spotify is a one-time setup screen in Phase 3.)

**Principles**

- Code supplies the facts, the model supplies the judgment. Album metadata, country and year come from Deezer and MusicBrainz, never from Claude's memory.
- **AI only where judgment is the product.** Right now that's recommendations. Facts, genres, scene and context come from sources, never from Claude.
- A complement to Spotify's algorithm, not a replacement. Listening happens in Spotify; the console decides what to listen to.
- Saving an album should take two fields at most (source, optional note).
- Every phase ends with something usable on its own.
- Single user, private. No public demo, no multi-user features.

## Decisions so far

These come from the whiteboard, the notebook answers to the 15 guiding questions, and grilling rounds 1–4 (Dec 14) and 5 (Dec 15).

| Topic | Decision |
| --- | --- |
| Purpose | A shelf for all music recommendations; a complement to Spotify's algorithm. **Since round 6:** one Collection holds every album you triage (queued or collected); the Listened pile is the inbox of what you've played but not triaged |
| Users | Just me. The whole app is private behind one password. The public demo is retired; the README tells the project's history with screenshots instead |
| Last.fm user | Username comes from config (env var). The username form is deleted |
| Where it's used | Desk and phone. Phone is for capturing recs from people or things seen online |
| Database | Postgres on Railway (Hobby), with a nightly `pg_dump` backup job. Hobby has no volume backups or PITR (Pro only) |
| Album identity | One row per release group (the work, not the edition). Deluxe and remaster editions map onto it; Deezer/Spotify IDs point at the best edition. **Classical:** different recordings (performers/conductor) are separate rows |
| Album context | Phase 1: today's context, with the rec line removed. Phase 2a: Claude-written context card. **Since 2e:** what's already been written about the album (Wikipedia, MusicBrainz, Discogs live), from sources only; genres and scene derived from facts |
| Recs and vetting | Every rec is checked against Deezer/MusicBrainz. Unmatched recs show as unverified; matched ones get Spotify links |
| Rec sources | Claude (picks names from memory, never metadata) plus Last.fm similar-artist data |
| Rec grounding | Parked. "Check reviews" (a Claude web search, on a button) shipped in 2d and was removed in 2e: Wikipedia's ratings box covers critic scores for well-known albums. See the parking lot |
| Rec feedback | Saved, dismissed, already heard it, not my taste. **Since round 6:** Save becomes Add (Queue or Collect); Already heard it records the feedback only and no longer adds the album to the shelf. **Since R6f:** the card is Add · Rate recommendation (👍/👎 + an optional note, stored only) · ×; Later, Already heard it and Not my taste are gone from the card |
| Shelf fields | `source_type` (fixed list) + optional `source_detail` + optional capture note (why you saved it). **Since round 6:** plus `queued_at` as the queue tag and free-text personal tags (`album_tags`) |
| Rating | 0.5–10 in half steps, optional, lives on log entries. Slider on desktop; decimal-keypad text input on phone |
| Listening log | A timeline of entries per album (optional date, optional rating, optional note). An undated entry means "heard before" (e.g. before Last.fm). New thoughts go in a new entry; old entries stay. Entries can be edited or deleted to fix mistakes. The album shows its latest rating. No automatic entries: the log is intentional, full listens |
| Plays vs. log | Kept strictly separate. **Plays** are passive Last.fm scrobbles (automatic); the **log** is intentional listening (manual). Plays prove you've heard an album, so they never create log entries |
| Archive | Soft delete. Archiving hides an album from every list but keeps everything; restore brings it back as it was. Permanent delete only from the plain Archive page, with a confirmation. **Since round 6:** nothing is archived automatically; "Remove from collection" on the album page archives. Archived and permanently deleted albums never fall back into the Listened pile |
| Matching ambiguity | On search, you pick from the candidates and that counts as verification. Automatic paths match only when clearly confident; otherwise unverified with candidates attached, fixable from the album page. "Add anyway" for albums that resolve nowhere. Classical is a manual pick in Phase 1 |
| Unchecked recs | None on screen anywhere. Context's rec line and the report's recs are removed until Phase 2 |
| Style | Extend the dark editorial look, lighter: charcoal or lighter green background, body text ≥ 4.5:1 contrast (WCAG AA), slightly larger body text. Palette picked from 2–3 screenshot options before restyling |
| Saving context | Dropped in Phase 2 (was: starring context queues the album) |
| Discovery sources | Blogs (Pitchfork, Fantano), forums (4chan/Reddit image charts), Instagram, TikTok, YouTube (Fantano, Deep Cuts), NTS Radio, car radio via Shazam, friends. All should fit in the app somehow |
| Most-wanted feature | A playlist builder: something to play, or a way to go through the to-listen list. **Since round 6:** built from any shelf, filter or tag; default the Queue |

**Source types (fixed):** friend, publication, chart, forum, radio, video, social, shazam, ai_rec, lastfm, manual. `source_detail` holds the specifics ("Maya", "Pitchfork BNM", "NTS – Hessle Audio show").

**Shelf model (round 6, Dec 19)**

Replaces round 5 (below, kept for history). One Collection instead of three lists; the Queue and Listened stop being pages.

- **In the Collection** = the album has a shelf entry that isn't archived. Every album you triage lives here, heard or not. Nothing leaves it unless you remove it, and nothing is archived automatically.
- **Queue** is a tag, not a list: `queued_at` set means queued. Every queued album is in the Collection; collecting never queues. Logging clears the tag (any log entry), with a "keep in queue" checkbox (unchecked) for deep dives over several listens. Unqueuing only removes the tag.
- **Reviews and ratings.** A review is an album's most recent log entry with both a rating and a note: one per album, worked out, never stored (long-form reviews, when they come, live in the same note). An album's rating is its most recent rated entry, with or without a note. Most recent goes by listen date, or by the day it was written when it has none, so a backdated listen doesn't outrank a newer one.
- **Shelves are saved filters.** D1's shelves stay (Top shelf, Recently added, Haven't played in a while, Only heard part of, the top styles), plus **Queue** (queued albums, newest first), **Rated** (has a latest rating) and **Reviewed** (at least one entry with a rating and a note; either alone doesn't count). Any saved shelf (R6e: a saved combination of Browse all filters, such as a pinned tag) is also a shelf. Browse all shows queued albums in its main list with a small "Queued" marker on the cover.
- **Filters** (Browse all facets): queued, rated (yes/no), rating, reviewed (yes/no), source, style, artist, label, country, personal tags; play-based shelves as before. Computed from data, never stored: rating, review, style, label, country, plays. Set by you, stored: queue (`queued_at`), source (the existing source fields), personal tags.
- **Personal tags:** a `tags` table (one row per tag, with a unique match key) joined to albums through `album_tags`, picked from a dropdown of tags you've used or typed new. Tags are a Browse all facet; "Pin as shelf" turns one into a shelf row, stored as a saved shelf (R6e). Details under R6d and R6e.
- **Sort "Last listened":** the latest of the newest dated log entry and the last scrobble. `/listened` redirects to Browse all sorted this way.

**The Listened pile** (an inbox, not part of the Collection)

- Built from `lastfm_library` on each daily sync: one row per normalized Last.fm name (plays summed), with Last.fm's name, cover and play count. No Deezer or MusicBrainz calls until you Add.
- Holds names with at least `LISTENED_PILE_MIN_PLAYS` plays (config, starting at 50; see the Dec 19 count below) that match no shelf entry (archived included, by album name or remembered Last.fm alias) and no dismissal. Sorted by most played, 50 at a time; a separate list opened from the Collection page, never in Browse all.
- Each row: **Add** and **Dismiss**. Dismiss keeps the name out across syncs (stored on the normalized artist + title keys, since a dismissed album has no album row), with an Undo toast. Recs skip dismissed names too.
- The Archive page gets a "Dismissed from the Listened pile" section with Restore (deletes the dismissal). Permanent delete of an archived album writes a dismissal for its names, so it can't come back through the pile.
- Known limit: Last.fm edition spellings the normalizer keeps ("Pet Sounds (Mono)", "… (2012 Remastered Version)") are separate rows. Adding from the pile remembers the exact name; an album added from search under another spelling can still show up in the pile until you Dismiss it or use "link Last.fm plays".
- Count (Dec 19, local library of 9,016 normalized names, against the local shelf): 2,949 names at 5+ plays, 2,078 at 10+, 1,249 at 20+, 315 at 50+.

**Triage: Add → Queue or Collect**

- An album not in the Collection shows one **[Add]** button: in the pile, History, Recs, the Inbox and search. Add offers **Queue** (in the Collection and tagged queue) or **Collect** (in the Collection only, with optional rating, note and date in the same step; the date starts empty, meaning "heard before", so it doesn't count as a listen unless you date it).
- Matching runs only on Add, through the existing save path (exact match saves verified; otherwise unverified with candidates). Source is filled automatically where known (`lastfm`, `ai_rec`, "rec from <album>"); search keeps the skippable source picker.
- An album already in the Collection shows **[+ Queue] / [Queue ✓]** (toggles the tag) and **[Log]**.
- **Remove from collection:** a small, low-key link on the album page. It archives (restorable from the Archive, where permanent delete lives). Deleting a log entry or its note stays a small action on the entry.
- Rec feedback: Save becomes Add; Later, Dismiss and Not my taste are unchanged; Already heard it records the feedback only (no shelf entry). If you've played it enough, it shows up in the pile.

**Migration to round 6**

| Today | Round 6 |
| --- | --- |
| In the collection (`collection_position` set) | In the Collection |
| Queued and in the collection | In the Collection, tagged queue |
| Queued only | In the Collection, tagged queue |
| Log entries only (not queued, not in the collection) | In the Collection (Rated / Reviewed if its entries say so) |
| Listened by plays only (shelf entry, no log) | In the Collection |
| Archived (by hand or by the old auto-archive) | Archived; never in the pile |
| Played on Last.fm, no shelf entry | In the Listened pile at the threshold |
| `collection_position` | Dropped: the Top shelf uses `top_shelf_position`; membership is `archived_at IS NULL` |

No rows change: the migration drops `collection_position` and adds `album_tags`, `pile_dismissals` and `lastfm_library.image_url`. Local counts on Dec 19: 266 collected (260 seeded), 1 queued + collected, 2 queued only, 2 log-only, 1 archived; Top shelf empty. Before deploying, `npm run round6-counts` prints the same table for production; take a manual backup first.

**Shelf model (round 5, Dec 15; Letterboxd-style).** *Superseded by round 6 (Dec 19).*

Three independent things replace status + favorite + deep dive:

- **Queue:** one list of albums to listen to (replaces To Listen and Deep Dive). Each queued album shows a derived tag: **New to you** (no plays and no log entries) or **Revisit** (otherwise). Sorted by date added (newest first, oldest-first option), filterable by tag. No hand-ordering.
- **Log:** entries with an optional date, rating (0.5–10) and note (replaces Done). Undated entries ("heard before") sort as the oldest, show at the bottom of the album timeline under "Heard before", and don't count as listens. Latest rating: see Reviews and ratings.
- **Collection:** hand-ordered albums you love (replaces Favorite). Top 20 on the grid, See all for the rest. Can be added with or without a log entry.

**Listened** = at least one log entry, or at least one ≈full listen (plays ≥ track count, so sampling a track doesn't count). Collection albums appear in Listened too.

**Leaving everything:** an album that is not queued, not in the collection and not listened goes to the Archive automatically (restorable). A never-logged album you've played a lot stays visible in Listened when you remove it from the queue.

**The action row.** Every album card everywhere: **[+ Queue] [Log] [Add to collection]**.

- **+ Queue** toggles: "Queued ✓" removes it. **Add to collection** toggles the same way.
- **Log** always opens the log form; an empty entry is allowed (means "heard before").
- Logging a queued album removes it from the queue, with a "keep in queue" checkbox (unchecked by default).
- Highlighted default: **+ Queue** on search and recs; nothing on the History tab (plays already say you've heard those).
- On search, a skippable source picker follows a new save (last-used source preselected, optional capture note); skipping records `manual`. Recs fill their source automatically.
- Removal isn't in the row: **Archive** lives on the album page.

**Last.fm plays.** Shown next to the log, never mixed into it:

- Per album: **plays** (your scrobbles), **≈ full listens** (plays ÷ track count, rounded down, always with "≈"), **times logged**, **latest rating**. Cards show a compact line ("481 plays · logged 2× · 9.5"); the album page shows all four. Nothing is shown until the first sync finishes, so a missing count never reads as "New to you".
- Source: a daily sync of your whole Last.fm album library (`user.getTopAlbums`, all time, every page) into its own table, not one `album.getInfo` per album. Last.fm splits plays by edition and artist spelling (Dec 15 check: Heaven or Las Vegas has 68 plays under the plain name and 413 as "(Remastered)"; Miseducation has 0 as "Lauryn Hill" and 189 as "Ms. Lauryn Hill"), so an album's plays are the sum of every library row matching its normalized name. Saves from History remember the exact Last.fm name; the album page has a small "link Last.fm plays" fix for anything still unmatched.
- Track count for ≈ full listens: Last.fm's count for your most-played variant, falling back to Deezer's (Deezer's deluxe editions add bonus tracks).
- Sorts: **Collection** keeps hand order by default, with view-only sorts by most played, most logged, highest rated. **Listened** defaults to latest listen; albums with only undated entries or only plays go last, by plays. (Replaced by D1's Browse all sorts and round 6's "Last listened".)

**Migration from the old model (slice 1d)**

| Old | New |
| --- | --- |
| `to_listen` | queued |
| `deep_dive` flag | queued (merged; Revisit covers most of it, Phase 2 can add depth) |
| `favorite` | in the collection, keeping its position |
| favorite + `to_listen` (a re-listen) | in the collection and queued |
| `done` with log entries | not queued; keeps its log |
| `done` without log entries | gets one undated log entry, so nothing you marked heard silently becomes "not listened" |

`done_at` is dropped (it was the click date, not a listen date). Source, capture note and archive stay.

## Screens

The Shelf is the home screen and the core of the app. The other screens feed it or act on it.

### 1. Collection, Reviews, History (home)

Main nav (round 6): **Collection** (default) · **Reviews** · **History**, with a **+ Add album** button beside the tabs, the Inbox icon, and **Archive** next to Log out. `/queue` opens the Queue shelf, `/listened` Browse all sorted by Last listened, `/diary` redirects to `/reviews`.

- **Collection:** Shelves (Top shelf, Queue, Recently added, Rated, Reviewed, the play-based and style shelves, pinned tags) and Browse all (search, facets, group, sort, grid/list), as in D1 and round 6. A "Listened pile (N)" link opens the pile.
- **Listened pile:** Last.fm albums you've played but not triaged, most played first, each with Add and Dismiss.
- **History:** Last.fm top-album charts (7 days … all time), each album with the action row (no default highlighted). The listening report stays, without recs until Phase 2. Named for the original idea: Last.fm listening history vs. your collection.

### 2. Album page

- See: cover, year, country, genre/scene chips, tracklist, Spotify link, verified badge, plays / ≈ full listens / times logged / latest rating, the log timeline (undated entries under "Heard before"), source and capture note, queue state, personal tags, what's been written about it (Context tab), what critics said (Critics tab; called Reviews until Dec 26, so the nav's Reviews means only your own). Unverified albums show their candidates to pick from.
- Do: [Add] (Queue or Collect) when not in the Collection, else [+ Queue] and [Log]; log a listen (optional date, rating 0.5–10, note), edit or delete an entry, tag, link Last.fm plays, open in Spotify, "Remove from collection" (archives).

### 3. Add album (quick capture, phone-first)

- See: a search box that resolves as you type (candidates with cover, year, artist), plus a source picker after saving.
- Do: pick a candidate and Add it (Queue or Collect) in two taps, with an optional capture note ("Maya said track 3"). "Add anyway" if nothing resolves.

### 4. Recommendations

- See: recs from Claude and Last.fm, each with a reason, a verified or unverified badge and a Spotify link.
- Do: Add (Queue or Collect), dismiss, mark "already heard it" or "not my taste", or Later.

### 5. Reviews (was Diary)

- See (since Dec 28, R4): a stats band (your rating histogram, "in numbers": listens logged, albums logged, reviews; a calendar of listens by month, you vs critics), then one row per album with its review: Reviewed | Album / Artist | Released | Rating, newest first under month headings, with the note's first two lines. A review without a listen date shows the day it was written in a dashed box; "now 8" beside the stamp when you've rated the album differently since. The page opens with a **Rating + note** chip on; taking it off adds the albums that only have a rating, as slim rows, and a **Reviews only** button puts it back. Unrated entries never show here; dated ones still count in the calendar and the listens.
- Do: click a row to open the review in a pop-up: the whole note, Edit, Delete, Add a note when there's none, arrows (buttons and ←/→) through the list; its title opens the album page, Back returns. Click a column to sort (again to turn it round); ▽ to filter by a month you logged the album in (a month, a shift-click span, a whole year), album title (text), artist (list with a find box), release year (range) or your current rating (range in halves). The stats band's histogram and calendar set the same filters. Search your notes; chips take filters off. Phones get a Filters sheet and a sort select.

### 6. Archive

- A plain utility list of archived albums. Do: restore, or delete permanently (with confirmation).
- "Dismissed from the Listened pile": names you dismissed, with Restore (they return to the pile). No permanent delete there.

### 7. Playlist builder

- See: any shelf, filter or tag as the source (the Queue, Queue + jazz, a "car" tag, Rated 8+). Default: the Queue.
- Do: build a Spotify playlist (first track of each album by default, or full albums) and refresh it as the source changes.

## Data model

The core tables by the end of Phase 2 (small support tables like `claude_usage`, `rec_runs`, `inbox_batches` and `settings` aren't listed), with more added only when a feature needs them. Listening history is never copied in: Last.fm stays the source of truth for plays.

| Table | Holds | Key fields | Phase |
| --- | --- | --- | --- |
| albums | Every real album (release group) the app knows about, checked once | artist, title, year (confirmed only, D3), year\_source (wikipedia / musicbrainz), deezer\_year (kept, never shown), year\_checked\_at, cover, country, musicbrainz\_id (release group), artist\_mbid (first credited artist, 2e), deezer\_id, spotify\_id, upc, performers (classical only), verified. `review_check` / `review_checked_at` are unused since 2e | 1 |
| shelf\_entries | Your relationship to an album (one per album). Round 6: a non-archived entry means "in the Collection" | album, queued\_at (nullable: the queue tag), top\_shelf\_position (D1), source\_type, source\_detail, capture\_note, added\_at, archived\_at (nullable: soft delete), match\_candidates (JSON, for unverified automatic saves). Replaces status / favorite / deep\_dive in 1d; `collection_position` dropped in round 6 | 1 |
| log\_entries | The listening timeline: one row per listen or new thought | shelf\_entry, listened\_on (date, nullable: "heard before"), rating (0.5–10 in half steps, nullable), note (nullable), created\_at, updated\_at | 1 |
| lastfm\_library | Your Last.fm album library, synced daily; also the source of the Listened pile | artist, title, artist\_key, title\_key (normalized, edition stripped), playcount, track\_count, image\_url (round 6), synced\_at | 1e |
| tags | Personal tags, one row per tag (R6d) | name (the spelling first typed), match\_key (unique, never empty), created\_at | R6 |
| album\_tags | Which album carries which tag | album, tag (primary key on both), created\_at | R6 |
| saved\_shelves | Shelves you make from Browse all filters (R6e) | name, filters (JSON, Browse all's filter shape; tags by id), sort, position, created\_at | R6 |
| pile\_dismissals | Names kept out of the Listened pile | artist\_key, title\_key, artist, title (for the Archive list), dismissed\_at | R6 |
| lastfm\_aliases | Exact Last.fm names linked to an album, for spellings the keys miss | album, artist, title | 1e |
| album\_context | Claude's context from 2a. Kept but hidden since 2e; only `where_to_start` still shows ("Start with … · Claude's pick (earlier)"). No new rows | album, genres, scene, era, key\_tracks, where\_to\_start, why\_it\_matters, model, created\_at | 2a |
| album\_writeups | What's been written about an album, one row per source (musicbrainz / wikipedia / performer), fetched once | album, source, status (ok / none / error), error, source\_url, source\_revision, summary, reception, ratings (JSON), genres (JSON, source order), links (JSON), facts (JSON), license\_note, fetched\_at | 2e |
| artists | Artists and classical performers by MusicBrainz id, fetched once per artist | mbid, name, type, origin, origin\_source (wikipedia / musicbrainz), summary, source\_url, source\_revision, status, error | 2e |
| recommendations | A rec linking one album (or a listening report) to another | from\_album or report period, to\_album, reason, rec\_source (claude / lastfm), feedback (pending / saved / dismissed / heard / not\_my\_taste / later), snooze\_until, undo; R6f: verdict (up / down), verdict\_note, verdict\_at, cleared\_at | 2 |
| follows | Artists and scenes alongside the Queue | type (artist / scene), name, musicbrainz\_id, note | 4 |
| shelf\_playlists | A shelf synced to a Spotify playlist (S3) | shelf\_key (unique: `queue`, `saved:12`, …), spotify\_playlist\_id, enabled, track\_uris (last list written), picks (per album: Spotify album, pick and track), unmatched, album\_count, last\_synced\_at, last\_error, removed\_at | 3 |
| spotify\_account | Your Spotify login, one row, always there (S3) | status, refresh token, access token and expiry, display name, authorized\_at, backfilled\_at, paused\_until (Spotify's last 429, kept across restarts) | 3 |
| spotify\_library | Albums the console means to have in your Spotify library (S3) | album\_id, want (Collect sets it, undoing the Collect clears it), saved\_spotify\_id, saved\_at, error | 3 |

Phase 3 also adds `albums.spotify_match` (exact / guess / manual / none) and `albums.spotify_checked_at` to the existing `albums.spotify_id` (S1).

A recommended album goes through the resolver and lives in `albums` like any other, so saving a rec is one click. Country comes from MusicBrainz (the artist's area), not from Claude.

## Phases

Six phases, each ending with something usable. The playlist builder, your most-wanted feature, is Phase 3 (since Dec 25: shelves synced as Spotify playlists): it needs a shelf to build from and Spotify IDs to build with.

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

**1d: the new shelf model** (round 5, Dec 15)

- Migration from status / favorite / deep_dive to queue / collection / log (table under Shelf model), with undated log entries allowed.
- New action row: [+ Queue] [Log] [Add to collection]; logging a queued album removes it unless "keep in queue" is checked.
- Views: Collection, Queue (New to you / Revisit, date added), Listened, Diary (dated only), History (renamed Listening tab), Archive.
- Auto-archive when an album leaves the queue and collection and isn't listened. Until 1e, "listened" can only mean "has a log entry", so a played-but-never-logged album removed from the queue lands in the Archive (restorable); 1e closes that gap.
- Built (Dec 15): migration `1797292800000_queue-log-collection` (tested on a copy: down and up both work; down deletes undated entries). API: `GET /api/shelf/list?view=collection|queue|listened&sort&tag`, `PUT /api/shelf/collection/order`, PATCH and log delete report `autoArchived`. One `ShelfActions` component (action row, inline log form, "Moved to the Archive" notice with Undo, unverified-save pointer) on search, History, list rows and the album page. Old addresses redirect (`/listening` → History, `/collection/to-listen` and `/collection/deep-dive` → Queue, `/collection/done` → Listened, `/collection/favorites` → Collection).
- Deploying runs a destructive migration on production (drops status / favorite / deep_dive after copying them). The nightly backup covers it; take a manual one first if you want a fresh point.

**1e: Last.fm plays**

- Daily library sync, summed by normalized name, plus remembered Last.fm names and a "link Last.fm plays" fix.
- Plays, ≈ full listens, times logged, latest rating on cards and the album page; New to you / Revisit and Listened use plays; sorts by most played.
- Built (Dec 15): migration `1797379200000_lastfm-plays` (`lastfm_library`, `lastfm_aliases`, `lastfm_sync`). The server checks hourly and syncs when the last good sync is over a day old (first check 30 s after start; `LASTFM_SYNC=off` disables it); "Sync now" on Listened and the album page. A full sync of 9,692 library rows takes about 25 s; failed Last.fm requests are retried, and a failed sync keeps the previous data. Track counts come from `album.getInfo` for shelf albums only (fetched on sync, on save and on a match fix).
- Last.fm's paging repeats rows among albums tied at 1 play (443 of 9,692 on Dec 15): exact repeats are kept once, never added. Different names of one album ("X" / "X (Remastered)") add up through the normalized key.
- Plays follow an entry when its match is fixed: the old album's name and links become links of the new album (Miseducation saved from History as "Ms. Lauryn Hill" keeps its 189 plays after picking the Lauryn Hill album).

**Resolver check (Dec 15).** `npm run check-resolver` (in `server`) runs albums through matching without touching the database: your Last.fm top albums plus known-hard cases, or your own "Artist - Title" list. First run, 113 albums: 101 matched automatically, 12 left unverified. Findings:

- One wrong match: Last.fm "Weezer / Weezer" verified as a 2026 album titled "Weezer" (Deezer calls the debut "Weezer (Blue Album)"). Fixed: a self-titled name the artist also uses as "Title (...)" stays unverified.
- Classical albums credited to the composer ("Johann Sebastian Bach") got random recordings as candidates. Fixed: unverified saves also search by title alone, and exact-title results are listed first, so Glenn Gould's recordings top the list.
- When an album has several Deezer editions, the plain one is preferred over deluxe/remaster editions.
- Unverified but fixable in one click: artist aliases (Ms. Lauryn Hill vs Lauryn Hill), artist names in another script (高中正義 vs Masayoshi Takanaka), Peter Gabriel's four self-titled albums.
- Not on Deezer under the searched names: some Japanese titles (ひこうき雲, 君の名は。, オン・ギター); candidates there are covers by other artists.
- Deezer's year is often a reissue date even without "Remastered" in the title (Souvlaki 2008, Music Has the Right to Children 2013). MusicBrainz enrichment corrects it (At the Drive-In: Deezer 2011, MusicBrainz 2000), but MusicBrainz was refusing most requests on Dec 14–15, so many years stay wrong until it answers.
- MusicBrainz sample (20 albums, many requests refused): corrected years for Bloom (2013 → 2012), Obaa Sima (2015 → 1994), Tezeta (2021 → 1976), Relationship of Command (2011 → 2000), and filled Night Train (1963). One wrong link: Another Green World got a 1989 EP, because MusicBrainz's search missed the 1975 album. Fixed: an album with 7+ tracks never links to an EP.


### Phase 2: Context and recs, rebuilt

Spec agreed Dec 17 (design round), with these decisions:

- **Album page by album id** (`/album/<albumId>`), for any album the app knows, on the shelf or not. Old entry-id links are not redirected.
- **Tabs:** Album (log, plays, tracklist, source), Context, Recommendations; `?tab=album|context|recs`, accessible tablist, full-width on phone. Header always shows cover, facts, genre chips, the shelf actions and plays / ≈full listens / times logged / rating. Context and Recs load only when their tab first opens; the album page alone never calls Claude.
- **Context card (2a, replaced in 2e):** Claude-written genres, scene, era, key tracks, where to start and why it matters, stored in `album_context`. Since 2e the Context tab shows writeups from sources instead (below) and Claude is never called for context.
- **Rec pipeline:** Generate → Resolve → Filter → Rank → Store → Show. Claude returns only artist, title and a concrete reason, with the last 20 "not my taste" as negatives; Last.fm adds the top album of similar artists. Filtered out: anything with a shelf entry (archived too), prior dismiss / heard / not my taste, more than 10 ≈full listens, snoozed until its date. Ranked: unheard 1.0, sampled 0.8, 1–10 full listens 0.6 ÷ listens. Album tab shows the top 5 of ~10, stored until you ask for a new set (2g: "Generate new AI recommendations"), with replacements after Dismiss / Not my taste.
- **Unverified recs** keep artist and title on the recommendations row (no album row) until Save or Already heard it; shown greyed with a Search link that prefills Add album. Rec albums skip MusicBrainz enrichment until saved or opened.
- **Feedback:** Save (to Queue, with "rec from <album>" as the source; round 6: Add, Queue or Collect), Later (snooze 30 days, then back in the inbox), Already heard it (undated log entry; round 6: feedback only), Dismiss, Not my taste (also a negative example). Compact icon buttons with labels on hover, an Undo toast.
- **Weekly inbox** (`/inbox`, mailbox icon with an unread badge): built from the past 7 days of plays, logs and ratings; Last.fm recs from similar artists of the week's top 3 artists (max 2 each); an empty week skips the batch. `INBOX_RECS=off` disables it; "Generate now" button. Replaces recs on the History report.
- **Check reviews (2d, removed in 2e):** a button that ran Sonnet 5.5 with web search (max 3 searches), stored on the album. Measured about $0.045 a check. Removed in 2e, parked.
- **Usage:** every Claude call is logged in `claude_usage` (tokens, cache reads/writes). System prompts are marked cacheable.
- **Dropped:** "starring context queues the album".

Slices: **2a** tabbed album page by album id, stored context card, `claude_usage`. **2b** rec pipeline on the Recs tab, feedback buttons with Undo, Later. **2c** weekly inbox, nav badge, "Generate now". **2d** Check reviews (shipped Dec 18, then removed). **2e** Context tab from sources (below). Then a **design slice**: Up next home (3–5 Queue picks, "played through, not logged", Collection below, Pick one button, batch logging), Queue as a cover grid with a list toggle, no year until MusicBrainz confirms plus a nightly retry, palette A and the fonts kept, phone-first.

**Slice 2e: Context tab from sources (Dec 18).** The Context tab shows what's already been written about the album. Claude is never called for it (see the principle above).

- **Sources.** MusicBrainz release group (links, genres, first release date, first credited artist) → Wikidata (English Wikipedia title, Discogs master ID P1954) → Wikipedia via the MediaWiki Action API: lead summary, the first "Critical reception / Reception / Critical response / Reviews" section as plain text, the {{Music ratings}} box as a table, infobox genres. Artists come from MusicBrainz (areas, links) and their Wikipedia article (summary, infobox origin).
- **Matching.** A linked article must still match the album's title (a release group can point at a reissue's page: Pavement's Crooked Rain). Title search runs only when MusicBrainz has no Wikidata or Wikipedia link, never for self-titled albums, and a result counts only if it's an album article whose infobox artist (or its link target) and name match. Missing beats wrong.
- **Storage.** `album_writeups` (one row per album per source: musicbrainz, wikipedia, performer) and `artists`. ok is never refetched; none is checked again only after the matcher improves (2f); error is retried quietly on the next album page load or daily sweep. Any album page load starts the fetch in the background; the Context tab waits for it.
- **Discogs is live only.** Its API terms (May 27, 2025) forbid showing data more than 6 hours older than discogs.com and storing it longer than needed, so styles, community rating and notes are fetched when the Context tab opens and kept in memory for at most 6 hours, with "Data provided by Discogs" linking to the master page. The README carries the non-affiliation notice. Needs `DISCOGS_TOKEN`; without it Discogs is skipped quietly.
- **Last.fm wiki dropped.** Last.fm's terms allow only temporary caching. The outbound links include the album's Last.fm page instead.
- **Genres and scene, derived.** Genre chain: Wikipedia infobox, else MusicBrainz genres by votes; the first source with any genres wins, a genre contained as a whole word in another is dropped ("rock" next to "alternative rock"), max 3. Scene: "artist origin · decade · top genre" with whichever parts exist; origin from the artist's infobox (`origin` for groups, `birth_place` for people, first two comma parts), else MusicBrainz areas. Classical albums (performers, or "classical" in the chain) get no scene, and show composer and performer summaries. The rec prompt uses these derived values; the inbox prompt has no genre inputs.
- **Fallbacks.** No album text: the artist's Wikipedia summary ("About the artist"). Nothing at all: "Nothing written about this album yet" plus links. Old Claude context stays hidden, except a "Start with: <track> · Claude's pick (earlier)" line.
- **Check:** `npm run check-writeups` (in `server`) runs the pipeline without the database on your top 30 Last.fm albums plus hard cases, prints what each source found and the chips, and flags title-search matches.

**Slice 2f (Dec 18).** The album page requests writeups as soon as it opens, so the Context tab is ready when you get there and the header chips fill in on a first visit. When the album has no article, the tab says why: no MusicBrainz match (plus "pick the right album" for unverified ones), MusicBrainz has it but there's no English Wikipedia article, or a source didn't answer and will be retried on the next visit. MusicBrainz matching retries once without a trailing bracket for reissue labels ("Shahen-Shah (Real World Gold)" → "Shahen-Shah"), never when that leaves the artist's name ("Weezer (Blue Album)"). Every album on the shelf (not archived) gets its writeups stored without a visit: a sweep runs 2 minutes after start and then daily, one album at a time (`WRITEUPS_SWEEP=off` for test servers). The Refresh link is gone: rows record the matcher version, so "none" rows from an older matcher are checked again automatically; ok rows are never refetched. Considered and not built: translating other-language Wikipedia articles (needs Claude or a paid API); linking out to them is a cheap option.

**Slice 2g (Dec 18).**

- **Replacement recs.** Each album stores up to 10 recs and shows 5, so an answered rec's place is taken by the next stored one. When a Dismiss or Not my taste leaves fewer than 5 with no spares, one Claude call runs in the background, told what this album has already recommended, and adds new spares after the existing ones (never replacing any). Save, Heard and Later don't top up. While it runs, a "Digging through the crates…" card stands in. Not my taste also hides that artist's other recs for this album only (a wider block belongs to the rec-engine phase); Undo brings them back, and an undone rec returns to its old place. The inbox is unchanged.
- **Refresh, made explicit.** A "Generate new AI recommendations" button with a refresh icon, and helper text under it saying it replaces the set with a fresh Claude call. Recs are kept until then, with no expiry.
- **Other-language Wikipedia.** When the album's (or artist's) Wikidata entry links no English article but does link one in another language, its intro is stored and shown in that language, labelled "From the Japanese Wikipedia", with a "Read in English (Google Translate)" link that opens in a new tab. Nothing searches for foreign articles. Language: the artist's country (a small country → language table), else the biggest Wikipedias in a fixed order. Intro only: genres, ratings and reception stay English-only. `artists` gains `summary_lang` and `checked_version`; matcher version 3 re-checks older "none" albums and artists without a summary.
- **History tab.** The old per-album Claude context toggle and `/api/context` are removed.

**Design slice (started Dec 19, being planned).** Scope carried over from the design round: an Up next home (3–5 Queue picks, "played through, not logged", Collection below, a Pick one button, batch logging), the Queue as a cover grid with a list toggle, no year shown until MusicBrainz confirms it plus a nightly retry, palette A and the current fonts, phone-first.

**D1: Collection redesign (Dec 19).** The Collection (about 260 albums in production) is one fetch, `GET /api/collection`, with shelves, search, filters and groups computed in the browser. No AI anywhere in it.

- **Shelves** (default): Top shelf (up to 20 you pick, starts empty; the only drag-and-drop, behind "Edit order"), Recently added (30 days), Haven't played in a while (50+ plays, nothing in 6 months), Only heard part of (30+ plays, under half the tracks), and the 2 most common styles. Empty shelves are hidden; rows show up to 12 covers and a "See all →" into Browse all. Below: Browse by chips (decade, country, style) and "Pull one off the shelf" (random, optionally from one shelf). Definitions live in `client/src/collection/shelves.js`.
- **Browse all**: typo-tolerant search (Fuse.js) over title, artist, label, year, country and styles; Style / Decade / Country filters with counts (left rail on desktop, a bottom sheet on phones); Group by Style / Decade / Country / Artist A–Z; Sort by most played, recently added, year, artist, your rating, times logged; grid or list (phones default to a list sorted A–Z with a jump strip). All state is in the URL.
- **Styles** are the genre chain from stored sources (Wikipedia, else MusicBrainz), up to 3. Discogs styles were the first idea, but its terms forbid storing its data. **Label** comes from the release group's earliest official release on MusicBrainz.
- **Scrobble history** (`scrobbles`): a one-time backfill of every scrobble (about 115k, ~600 requests, resumable), then daily catch-up. Gives last played and distinct tracks heard per album; the two shelves that need it stay hidden until the backfill finishes.
- **Track count fix**: ≈full listens now use the album's own tracklist (from its Deezer match) before Last.fm's, which listed 2 tracks for Selected Ambient Works Volume II (375 plays read as ≈187 full listens).
- **Removed**: the Collection's sort tabs, the drag handle on every card, and the old reorder endpoint.
- **Local testing**: `npm run seed-collection` (in `server`) adds your top 260 Last.fm albums to a local database (`-- --undo` removes them); it refuses to run against anything but localhost.

**Round 6 (Dec 19)** reworks the rest of the design slice around one Collection (see Shelf model, round 6). The Up next home and the Queue grid are dropped: the Queue is a shelf.

- **R6a: one Collection.** Membership = non-archived entry; auto-archive and `collection_position` go; the [Add] → Queue / Collect step everywhere and [+ Queue] [Log] once added; "Remove from collection"; Already heard it stops adding to the shelf; nav becomes Collection · Reviews · History with redirects; Diary renamed Reviews with "With notes only"; the Queue and Listened pages and list views deleted; `npm run round6-counts`.
  - Built (Dec 20, branch `slice-r6a`): migration `1798070400000_one-collection` drops `collection_position` (down puts every live entry back in the old collection). `POST /api/shelf` is Add (`queued: true`, or an optional `log` for Collect; both at once is a 400); `PATCH` takes `queued` and source fields only and returns `{ entry }`; `DELETE /api/log/:id` returns 204; `GET /api/log?notes=1` backs "With notes only"; `GET /api/shelf/list` is gone. Rec feedback gains `collect`. Collecting an album that was queued before it was removed clears the tag. The Queue shelf landed here (so `/queue` has somewhere to go); `/listened` opens Browse all until R6b adds the Last listened sort. Fixed on the way: D1's shelf rows reused the `.shelf-actions` class, which laid the album page's action row out sideways; they're `.shelf-head-actions` now.
- **R6b: shelves and filters.** Rated and Reviewed shelves; the Queued marker; facets for queued, rated, rating, reviewed, source, artist, label; the "Last listened" sort.
  - Built (Dec 20, branch `slice-r6b`): `GET /api/collection` adds `sourceType`, `lastLoggedOn` (newest dated entry), `reviewed` and `lastReviewedOn` (an entry with a note, and since R4 a rating too: its listen date, else when it was written). Shelves: Rated (highest first, "Rated 9.5") and Reviewed (newest first, "Reviewed Dec 2026"), after Recently added. Browse all filters, yours first: Queue, Rated, Rating (bands 10, 9–9.5, … ), Reviewed, Source; then Style, Decade, Country, Artist, Label. Every filter is in the URL. A small "Queued" marker sits on queued covers (and after the title in list view). `/listened` opens Browse all sorted by Last listened.
- **Listening log tab (Dec 20).** The album page's log moved from the Album tab to its own **Listening log** tab (`?tab=log`), between Album and Context. It shows only for albums in the Collection (or archived ones); `?tab=log` on anything else falls back to Album. The Log button switches to the tab and opens the form.
- **Reviews tab (Dec 20).** A **Reviews** tab (`?tab=reviews`) after Listening log, for every album: Wikipedia's critic scores and Critical reception section, the Discogs community rating, and More reviews links (AllMusic, Rate Your Music, Discogs) from the stored links. All of these moved out of Context, which keeps the Wikipedia summary, the people, Discogs styles and notes, and Elsewhere. No Claude, no new data.
- **Track plays (Dec 20).** The album page's tracklist gets a Plays column after the duration: your scrobbles per track (filed under the album's name or a remembered Last.fm spelling), a slim bar scaled to the album's most-played track (that one in gold), a dash for tracks never played, and "Heard N of M" above. Titles match after dropping edition suffixes and featured artists; a track with no match falls back to its title without a trailing bracket ("Do Not Fire! (Instrumental)"), unless another track shares that shorter title. Hidden until the scrobble backfill has finished, or when nothing matches. `GET /api/albums/:id` returns `trackPlays`. No new tables or API calls.
- **R6c: the Listened pile.** `lastfm_library.image_url`, the pile list with Add and Dismiss, `pile_dismissals`, Undo, the Archive's dismissed section, recs skipping dismissed names, permanent delete writing a dismissal.
  - Built (Dec 20, branch `slice-r6c`): migration `1798156800000_listened-pile` (`lastfm_library.image_url`, `pile_dismissals` with an id so Undo and Restore can name one). The library sync stores Last.fm's largest https cover (its grey-star placeholder is dropped); a local sync filled 6,938 of 9,267 rows. `/pile` lists 50 at a time, most played first (314 locally at 50+), each row with Add (Queue or Collect, saved as a Last.fm pick so the spelling is remembered) and Dismiss (Undo toast, 8 s). An added row stays in view as a Collection album. A "Listened pile (N)" link sits beside Shelves / Browse all. API: `GET /api/pile`, `GET /api/pile/count`, `GET/POST /api/pile/dismissals`, `DELETE /api/pile/dismissals/:id`. `LISTENED_PILE_MIN_PLAYS` (default 50) is checked at startup. Recs skip dismissed names; permanent delete dismisses the album's name and remembered Last.fm spellings in the same transaction. `album_tags` waits for R6d.
- **R6d: personal tags.** `tags` + `album_tags`, the tag box, the Tags facet, Manage tags. ("Pin as shelf" moved to R6e.) Grilled Dec 21:
  - **Which albums.** Collection albums only. Tags survive "Remove from collection" and come back when the album is restored; archived albums are hidden everywhere, so their tags are too.
  - **Storage.** A `tags` table (`id`, `name`, `match_key` with a unique index) and `album_tags` (`album_id`, `tag_id`, primary key on both, cascade on delete). Chosen over free text on each row because rename and merge touch one row, uniqueness is a single database constraint, and a pinned shelf can point at a tag id that survives a rename.
  - **Names.** Trimmed, repeated spaces collapsed, at most 40 characters, any number per album, emoji allowed. Shown in the spelling first typed. A comma in the box splits it into several tags.
  - **Match key.** Lowercased, with spaces, hyphens, apostrophes, periods and underscores removed and accents on Latin letters stripped (NFD, then combining marks dropped only after a Latin letter, so Japanese kana keep their marks). "Lo-Fi", "lo fi" and "lofi" are one tag. Symbols such as & and emoji stay in the key. A name whose key would be empty is refused. The same key function runs in the server for every write, and the database enforces uniqueness.
  - **Typo check.** A new tag whose key is close to an existing one gets "Did you mean sadder?" before it's created; you can still create the new one. Close means an edit distance between match keys, judged by the shorter key: never for 3 characters or fewer (so "sad" and "mad" stay separate tags), at most 1 for 4–5, at most 2 for longer ones; only the closest tag is offered. Renames get the same check.
  - **Tag box.** One component in two places: the album page header and the Collect form (the step where you first rate or review). Chips with ×, pick several existing tags, create one inline. Optional. Not in the Queue option. Bulk tagging is parked. On the album page each add or × saves at once, with no Undo. In the Collect form, tags are sent with the rating and note in the one Collect request, so cancelling leaves nothing behind. The Collect form is shared, so the tag box appears wherever Collect does (search, History, recs, the inbox, the pile, the album page).
  - **Where tags show.** The album page header, and after the title in Browse all's list view (not on grid covers). Browse all's search includes tag names.
  - **Manage tags.** A panel opened from the Tags filter: rename (onto an existing name it says it will merge them and how many albums that affects) and delete (confirms, says how many albums, and names any saved shelf it would leave without rules). A tag no album uses is removed. The panel lists every tag A–Z with its album count and pin state.
  - **Tags filter.** Several picked tags match **all** of them (the other filters match any); labelled "Match all". It comes first among your own filters, values sorted by count. Each tag shows a count of albums under the current filters; a tag at 0 is greyed out and unclickable rather than hidden, and a picked tag always stays visible. Tag values in the URL are tag ids, so links and saved shelves survive a rename.
  - **No AI.** Tags never reach Claude or the recs.
  - Built (Dec 21, branch `slice-r6d`): migration `1798243200000_personal-tags` (`tags`, `album_tags`). The match key and typo check live in `server/lib/tags.js`. API: `GET /api/tags` (A–Z with Collection counts), `GET /api/tags/check?name=` (`{ name, key, existing? , suggestion? }`), `PATCH /api/tags/:id` (`{ name, merge? }`; onto another tag's key without merge it's a 409 with `{ conflict, albums }`), `DELETE /api/tags/:id`, `POST /api/shelf/:id/tags` (`{ name }`), `DELETE /api/shelf/:id/tags/:tagId`. `POST /api/shelf` takes `tags: [names]` with Collect (a 400 with Queue). `GET /api/collection` and `GET /api/albums/:id` return `tags`. Tags follow an entry when its match is fixed; a permanent delete removes tags no album uses any more. Tag filter values in the URL are tag ids (`?tag=9`). List rows show up to 3 tags, then "+N". A rec's one-click Collect has no form, so it adds no tags.
- **R6e: saved shelves.** Any combination of Browse all filters saved as a shelf row; pinning a tag is a shortcut for a one-tag shelf. Grilled Dec 21:
  - **Storage.** `saved_shelves` (`id`, `name`, `filters` JSON in Browse all's filter shape, `sort`, `position`). Rules are live: the row shows whatever matches now.
  - **What's saved.** Filters and sort (the row's order; default recently added). Not search text, group or view.
  - **Create and edit.** Browse all shows "Save as shelf" whenever at least one filter is on; the name is suggested from the rules ("car · 1970s · Rated") and editable. See all → opens Browse all with the shelf's filters, where changing them offers "Update shelf". Rules identical to an existing shelf aren't saved twice: the button reads "Saved as 'car'" and links to it. A "Manage shelves" panel on the Shelves page renames, deletes and reorders (up/down).
  - **Pinning a tag.** A pin toggle on each row of Manage tags, and "Pin as shelf" in Browse all when the Tags filter is exactly one tag. Not on the album page. A tag counts as pinned only while some shelf's rules are exactly that tag; a pinned shelf you edit becomes an ordinary saved shelf.
  - **Placement.** Saved shelves sit right after Queue, in their own order, showing up to 12 covers like other rows. No cap. An empty one is hidden and stays saved.
  - **Tags in rules.** Stored by id: a rename changes nothing, a merge rewrites the id, a delete removes the tag from every shelf's rules, and a shelf left with no rules is deleted (the tag's delete confirmation says so).
  - **Built-in shelves** keep their fixed order; hiding or reordering them is parked.
  - Built (Dec 21, branch `slice-r6e`): migration `1798329600000_saved-shelves`. Rules are validated and compared in canonical form in `server/lib/saved-shelves.js`. API: `GET /api/shelves`, `POST /api/shelves` (`{ name, filters, sort }`; the same rules as another shelf is a 409 with `{ duplicate }`), `PATCH /api/shelves/:id`, `DELETE /api/shelves/:id`, `PUT /api/shelves/order` (`{ ids }`, every shelf once). `GET /api/collection` returns `savedShelves`, and each album tag gains `taggedAt`. `GET /api/tags` adds `pinnedShelf`. A new sort, **Recently tagged**, goes by when the album got the tags being filtered on (any tag when none are); pinned tags use it. Browse all's `?saved=<id>` marks the shelf being looked at, for "Update shelf" and "Undo changes". A tag that a saved shelf still names isn't removed when its last album loses it (an emptied pinned shelf stays saved). Renaming a pinned tag renames its shelf if the shelf still carries the old name. After a merge, two shelves can end up with the same rules; both are kept.
- **R6f: rec card consolidation (Dec 24).** Six icon buttons become **[Add]** (Queue or Collect) · **[Rate recommendation]** · **×**.
  - **Dropped:** Later, Already heard it and Not my taste leave the card. Their old rows keep working: Not my taste rows still feed Claude's avoid-list and hide that artist for the seed album, and recs snoozed with Later still come back to the inbox.
  - **Cards stay until ×**, after Add and after a rating. An added card shows "✓ In your Queue" / "✓ In your Collection" linking to the album. × clears the card (a pending one counts as dismissed); the next stored rec fills the slot, with a top-up when spares run out; Undo (8 s) brings it back as it was.
  - **Add → Collect** opens the full Collect form (rating, note, date, tags), shared with the shelf actions (`AddChoice`).
  - **Rate recommendation:** a dialog with 👍 "I like this recommendation" / 👎 "Not for me" (one required) and an optional note (≤500 characters). It rates the pick, not the album. Editable while the card is shown; "Clear rating" removes it. The card shows the thumb and the start of the note.
  - **Store only.** Ratings and notes don't reach Claude yet; wiring them in is for the rec-engine phase.
  - **Generate new AI recommendations** deletes unrated, unanswered recs; rated ones are kept (cleared, as dismissed) so their ratings survive, and added cards are cleared.
  - Built (Dec 24, branch `slice-r6f`): migration `1798416000000_rec-ratings` (`verdict`, `verdict_note`, `verdict_at`, `cleared_at`; every answered rec except Later is marked cleared). A card is shown while `cleared_at` is null and feedback is pending or saved. API: `POST /api/recs/:id/feedback` takes `save | collect | dismiss | undo` (`collect` with an optional `{ log, tags }`); `PUT /api/recs/:id/rating` (`{ verdict, note? }`) and `DELETE /api/recs/:id/rating` (409 once cleared). Recs return `verdict`, `verdictNote`, `shelf`. Undoing a Collect also takes off the tags it added.
- **D2: Rate your Collection (grilled Dec 26).** A pass through Collection albums with no rating and not queued, most played first. Each card: rating, optional note, Skip; each saves as an undated log entry. Why: 6 of 276 albums are rated, so the Rated shelf, the Rating filter and the rec engine have almost nothing to go on.
  - **Where:** its own page, `/rate`, with crumbs (COLLECTION / RATE). The Collection header links to it as "Rate your Collection · 267", beside the Listened pile link; hidden at 0.
  - **Which albums, in what order:** every unrated, unqueued Collection album, most played first; skipped ones go last, oldest skip first. No scope or order choice.
  - **One card at a time:** the cover on a printed plate; title (links to the album page, same tab: the line lives on the server, so Back resumes at the same card), artist, year; "412 plays · ≈37 full listens"; your most-played track (from scrobbles); Play on Spotify (Search Spotify when unmatched). Then the rating (the existing slider; the decimal field on phones), an optional note, the tag box, and "Heard it recently" (dates the entry today, so it counts as a listen; off by default, so the entry is undated. Until R4 only dated entries showed on Reviews).
  - **Buttons:** Save & next (needs a rating; otherwise it's a Skip), Skip, and ← Previous (reopens the card you just saved, editing that entry, or just skipped, taking the skip back). Tags save as you add them, as everywhere else.
  - **Skip is remembered:** stored on the shelf entry (`rate_skipped_at`), so a skipped album waits at the back across visits. Skipping it again moves it to the back once more.
  - **Keyboard:** the slider has focus when a card opens (←/→ by 0.5). Enter saves and moves on (⌘/Ctrl+Enter inside the note); Esc skips. A small line under the buttons says so.
  - **Progress:** "12 rated this session · 255 to go" over a thin halftone bar.
  - **End state:** "Done for now" or running out of unskipped albums shows a summary: "You rated 40 this session. 14 skipped: go through them? · See your Rated shelf". With nothing left at all: "Every album in your Collection has a rating", with a stamp.
  - Built (Dec 26, branch `slice-rate-d2`): migration `1799020800000_rate-skips` (`shelf_entries.rate_skipped_at`). API: `GET /api/rate` (`?limit=0`–10, default 5; `{ items: [{ entry, tags, skipped, topTrack }], toGo, skipped }`; `limit=0` is the counts alone, for the Collection link), `POST /api/rate/:id/skip`, `DELETE /api/rate/:id/skip`. Saving uses the existing `POST /api/shelf/:id/log`; ← Previous on a saved card edits it with `PATCH /api/log/:id` ("Keep & next" leaves it). The most-played track comes from your scrobbles (`trackPlays`), so the card makes no Last.fm call. The session (counts, the last 20 cards for ← Previous) lives in sessionStorage, so it survives a trip to the album page. On a phone the cover shrinks beside the title so the rating is on the first screen; the shortcut line is hidden on touch screens.
- **D3: years (grilled Dec 26).** Deezer often gives the year of the edition it carries (The Velvet Underground & Nico read 2012), and when Deezer's year was earlier than MusicBrainz's the earlier one was kept (Extraordinary Machine read 1992). Decided:
  - **Sources:** the matched Wikipedia article's infobox date confirms a year; MusicBrainz's first release date fills in when the article has none. Deezer's year never counts, even when it's earlier. Wikipedia first because the album page already shows the article's date (so the page and the lists always agree), and MusicBrainz's first release date counts promos and early regional pressings: of the 6 local albums where they disagree, Wikipedia is right on at least 4 (Unity 1966, not 1965; Here Come the Warm Jets 1974, not 1973). First picked MusicBrainz first, switched the same day. On the local Collection, one of the two confirms 234 of 276 albums (Repeater, Post and Trans-Europe Express only from Wikipedia).
  - **Unconfirmed:** no year. Deezer's year is kept in the database, never shown. Such albums fall out of the Decade filter and sort last by year, as albums with no year already did. Search results keep each candidate's own year, since that labels the listing being picked.
  - **Rec cards:** rec albums get a MusicBrainz year lookup as recs are stored (before D3, only 7 of 61 rec years came from MusicBrainz).
  - **Daily check:** Collection albums and albums on rec cards still showing, verified and without a confirmed year, get another MusicBrainz lookup. A lookup that finds nothing waits 30 days, since MusicBrainz takes one request a second and album pages share that queue; a failed lookup is tried the next night. Unverified albums wait for you to pick their match.
  - Built (Dec 26, branch `slice-d3-years`): migration `1799107200000_confirmed-years` (`albums.year_source`: `musicbrainz` / `wikipedia`; `deezer_year`; `year_checked_at`). It confirms years from what the writeups already stored and clears the rest; down puts Deezer's year back where nothing confirmed one. `server/lib/album-years.js`: `confirmedYear` (pure), `setYear` (a MusicBrainz year never replaces a Wikipedia one), `applyStoredYear` (runs after every writeups run, after the Wikipedia step) and the daily check (10 minutes after start, then daily; `YEARS_CHECK=off` for test servers). A release group the check links for the first time refetches the album's writeups. The resolver stores Deezer's date as `deezer_year` only; a MusicBrainz pick and enrichment set a MusicBrainz year unless a Wikipedia one is stored. `npm run check-resolver` reports MusicBrainz's year as the final one (it doesn't fetch Wikipedia). On a copy of the local data the migration confirmed 223 albums from Wikipedia and 22 from MusicBrainz and left 123 without a year (down and up both run). Checked against MusicBrainz while it was shedding load: a 503 costs about 20 s of retries and is tried the next night; nothing found is noted.
- **R1/R2: Reviews redesign (grilled Dec 26).** The Reviews page missed the design pass and the links-and-buttons pass: a plain list, title-only links, rating pills, no tools, no editing, and repeats (Shahen-Shah 3×). D2's undated ratings would never show on it.
  - **Name:** the nav keeps Reviews; the album page's critics tab becomes **Critics** (`?tab=reviews` still opens it).
  - **R1, the diary:** the album page's diary cards (calendar date block, cover on a small plate, note, rating stamp, Edit / Delete in place). One album's entries on one day share a card, a dashed line between them. The whole card opens the album. Toolbar: year chips (this year by default, or the latest with entries), search over titles, artists and notes (spans every year), rating chips (9+, 7–8.5, under 7, unrated), "With notes only", sort (newest, oldest, highest, lowest; rating sorts drop the month headings), Clear all. All of it lives in the address.
  - **R2, the stats band:** your rating histogram (every rated album, dated or not, with average and median) and a "N not rated yet → Rate your Collection" link; the year in numbers (listens, albums, with notes, highest rated); entries per month (click to jump); you vs critics (top 3 each way, gaps of at least 1 point, against the Wikipedia critics' average).
  - Built R1 (Dec 26, branch `slice-reviews-r1`): `GET /api/log` takes `year`, `q`, `rating` (`9plus | 7to8 | under7 | unrated`), `notes=1`, `sort` (`newest | oldest | high | low`) and `offset`, and returns `years` (years with dated entries, newest first); anything unknown is a 400 (`parseReviewsQuery`). The query is built in `reviewsWhere` (`server/lib/shelf-store.js`); a search matches `%`, `_` and `\` literally. The album page's Diary is split: `DiaryLine` (note, stamp, Edit / Delete, the inline form) and `DateBlock` are shared with the Reviews page's cards. Search replaces the history entry as you type (like the Collection's); chips, sort and years add one, so Back steps through them. On a phone the tools stay on the right of each entry, stamp or not (the album page too).
  - Built R2 (Dec 26, branch `slice-reviews-r2`): `GET /api/log/stats?year=` (`server/lib/review-stats.js`) returns `ratings` (`counts`: 20 half-point buckets from 0.5, `ratedCount`, `average`, `median`; every Collection album's current rating, dated or undated), `unrated` (the Rate your Collection line, skipped included), `year` (`listens`, `albums`, `withNotes`, `highest`, `months`: 12 counts) and `versusCritics` (`higher`, `lower`). The critics' average moved to `shared/critics.mjs` (with `aggregateScores`), so the album page's Rating card and the server count the same scores. One home per fact: the year's entry count lives in the stats band, so the page title shows a count only while searching or filtering. The band refetches after an edit or delete on the page.
- **R3: column filters (grilled Dec 26).** Using R1/R2: the year chips read as the album's release year, the rating buckets were fixed, and month mattered more than year. Filtering should feel like Browse all's list.
  - **Columns:** Listened (date block) | cover + Album / Artist | Released | Rating stamp | Edit / Delete; the note runs full width under its row. Header names sort; ▽ opens a panel: Listened → a month calendar (a row per year, a cell per month shaded by listens; click, shift-click for a span, a year label for all of it; on touch, tap two months), Album → title text, Artist → the list with a find box and counts, Released → a year range histogram, Rating → a two-handle range in halves plus "Include unrated" once narrowed. No label, style or country columns.
  - **Both places:** the stats band's histogram drags the same rating range and its calendar picks the same months; both stay whole (all-time) with the pick highlighted. "In numbers" follows every filter ("Nov–Dec 2026 in numbers · filtered").
  - **Default:** everything, newest first; year chips, rating buttons and "With notes only" go. Search covers notes only (titles and artists have their columns). Phones: the header hides at 600px; a Filters sheet holds the same panels, beside a sort select.
  - Built R3 (Dec 26, branch `slice-reviews-r3`): `GET /api/log` returns every dated entry of a Collection album at once (up to `REVIEWS_CAP`, 5,000), with the album's year, and the page filters, sorts and counts in the browser like Browse all; R1's `reviewsWhere`, `REVIEW_SORTS` and `parseReviewsQuery` are gone. `GET /api/log/stats` keeps only the all-time parts (`ratings`, `unrated`, `versusCritics`). The logic lives in `shared/review-filters.mjs` (tested on the server): address params `from`/`to` (`YYYY-MM`), `rmin`/`rmax` (halves), `unrated=1`, `artist` (repeatable), `rel` (`1988-1994`), `title`, `q`, `sort` (`listened | title | artist | released | rating`, `-` turns it round); `applyFilters(entries, f, skip)` gives each panel its "if I changed this" counts. Components: `RangeHistogram` (two native range inputs over the bars; clicking a bar picks that value; a drag or held key is one history step), `MonthCalendar` (arrow keys move, Enter picks), `ReviewsHeader`, `ReviewRow` (the day's first entry's stamp and tools share the title's row; another entry that day gets a line of its own), `ReviewsFilterSheet`. Browse all's `ListHeader` now exports `SortButton` (with the list's sort rules), `HeaderPopover` (the ▽ open/close) and `ColumnPanel`, so both lists share them. Rows draw 100 at a time with Show more.
- **R4: one review per album (grilled Dec 28).** The page listed only dated entries, and Rate your Collection and Collect save undated ones, so almost nothing showed. It also mixed up logs and reviews.
  - **Log or review:** a log entry is one listen or thought (date, rating and note all optional, as many as you like, on the album's listening log). A review is worked out from them (see Reviews and ratings).
  - **Months:** picking one keeps the Rating + note chip as it is and lists albums logged then, even when the review is from another month ("Logged Nov 8"); no month headings while one is picked.
  - **Changed from R1–R3:** one row per album, not every dated entry (or one per day); undated reviews show; the page opens on reviews only, not everything; unrated entries never list, so "Include unrated" goes; a row opens the pop-up, not the album; Edit and Delete move from the row into the pop-up; long notes are cut to two lines in the row, with no Read more; the date column is Reviewed, not Listened; the rating filter goes by your current rating.
  - **Edit** changes the entry you're reading, not a later rating; it needs a rating, and an undated entry keeps its day. A changed opinion is a new log. Deleting a review, or clearing its note, brings back the album's previous one, if any.
  - **Left out:** choosing an older entry as the review, formatted long-form reviews, and the pop-up on the album page's listening log. Known gap: Back closes the pop-up even with unsaved edits (Escape, ×, a click outside and the title link don't).
  - Built R4 (Dec 28, branch `slice-one-review`): the rules live in `server/lib/log-rules.js`, used by the shelf, the Collection and the stats. `GET /api/log` returns `albums`, each with its `review`, `latest` (rated entry) and `listens` (dates). Address params: `all=1` (chip off) and `review=<album id>` (the pop-up); `unrated` is gone and the default sort is `reviewed`. The Reviewed shelf, its filter and its playlist need a rating and a note too, so albums with only a note drop off them.

Themes you choose (moods like "sadder") become personal tags in R6d.

**Production note (Dec 17):** Railway ignores `railway.json` for this service; migrations run in `npm start` (`npm run migrate --prefix server && node server/index.js`). The server logs at startup whether the expected tables exist.

**Done when:** tabs work; the album page loads in under a second on a second visit; Claude is never called for context; every rec is verified or marked; the weekly inbox and badge work; recs exclude shelf albums and albums with more than 10 full listens; unheard albums rank first.

### Design pass and exact Spotify links (Dec 24, before the rec engine)

The rec engine waits (the biggest design job). First: a design pass over every screen and one-click Spotify. Audit with screenshots and mockups: the "Music Console design audit" artifact (private).

**Audit findings:** content used ~55% of a 1440 px screen; plays / full listens / logged sat in one 13 px line; five 11 px pill styles; ~220 px of header on a phone before content; only title text linked to albums; "Madvillainy30" spacing bug in Last.fm plays; tab row cut off on phones; tall History rows; the empty Top shelf box first on the Collection page.

**Decisions (Dec 24):**
- **Colours:** two themes that follow the device's light/dark setting. Dark: **Record sleeve** (ground #16130F, surface #221D17, ink #F2E9D8, muted #B5AA98, tangerine accent #FF8A4C for buttons and links, mustard #E9C46A for your tags, warning #FF9C8A). Light: **Paper and ink** (ground #F5F1E8, surface #EAE4D6, ink #1B1915, muted #5E584C, vermilion accent #B83A1E, cobalt #2B45C2 for tags, warning #A32A16). All text ≥ 4.5:1. Replaces Lifted baize (palette A). Fonts stay (Archivo + Source Serif 4).
- **Album page header:** stat tiles (rating, plays, ≈full listens, times logged) with big numbers; a filled "Play on Spotify" button beside + Queue and Log; the tag box moves under the genre chips.
- **Badges, by shape as well as colour:** facts (genres, year, source) in square-cornered boxes; status (Verified, Unverified, In Queue, Sampled) as round pills led by a symbol (✓ ! + ~); your tags as tickets with a punched hole.
- **Width:** page widens to 1240 px; the album page puts tab content left and a side column (numbers, tags, source, Spotify) right; the Collection grid gets more covers per row.
- **Phone:** a one-line top bar (title, + Add, inbox; Archive and Log out in a small menu). No bottom tab bar.
- **Rows:** in list rows, the pile, History and search the whole row opens the album, with Spotify and Add on the right. Rec cards get a bigger cover and a Spotify button by Add.
- **Small fixes:** the plays spacing bug, the cut-off tab row on phones, shorter History rows, the empty Top shelf box below the filled shelves.
- **Look: Riso × Japandi, "Zine" intensity (Dec 25; first picked Printed).** Everything in Printed below, plus: two-tone (duotone) covers on hover, a rotated "New" sticker on new recs, halftone bands between sections, and an ink-stamp animation on Add and Log. Printed is: Concept: the "Music Console riso concept" artifact (private). Paper grain on every surface (one fixed layer); the two inks of each theme overprint (multiply on paper, screen on black); misregistered second-ink shadow on titles and the main button; covers on printed plates (an offset ink block behind); missing covers as halftone blocks; the album header as a spec sheet (big serif numbers between hairlines); halftone plays bars and tracks-heard meter; ticket tags in two overlapping inks; a rubber stamp on rated recs; hairlines instead of boxes, wide margins. Effects and animations off under reduced motion or high contrast; long lists keep plain covers.
- **Record shelves (Dec 25):** most shelves are a face-out ledge with 8 covers; hovering a cover slides its record part-way out of the sleeve, and a See all tile comes last. The Top shelf is spines (up to 20, scrolling sideways): click a spine to pull it out face-forward, click again to open the album. Saved shelves default to the ledge, and each can switch to spines in its own settings (needs a style column on saved shelves). On a phone: the ledge swipes sideways with covers at least 40% of the screen wide; the record at the left edge slides out; dots show where you are. Spines work the same way by tap; 8 spines plus one pulled out fit a 390 px screen. Mockups are in the riso concept artifact, in the "Record shelves" and "On a phone" sections. Phone fixes (Dec 25): the ledge leaves room above the covers so the record that slides out is never cut off; the spine shelf scrolls sideways with ‹ › buttons, a thin scrollbar and faded edges, and a pulled-out album is centred so spines stay visible on both sides.
- **Shelf cabinet (Dec 25, after trying it):** each shelf sits in its own panel. Covers stand on an oak plank (picked from five woods in the "Music Console shelf wood options" artifact: honey top face with faint grain, lighter top edge, darker front lip, halftone shadow; an oak bookend) with captions hanging below like price cards; empty slots stay as bare shelf. Spines show title and artist as two lines; long names get a thicker spine and the title can wrap to two lines; the full name shows on hover. A bookend ends a short spine shelf.
- **Theme toggle (Dec 25, added):** a button in the masthead steps Auto → Light → Dark. Auto follows the device; a choice is remembered in the browser (localStorage). The page carries the theme in use as `<html data-theme>`, set before the first paint; colours switch through color-scheme (the build keeps light-dark() as written).
- **Album page, round 2 picks (Dec 25; "Music Console album page, round 2" artifact):** stat cards A: Your rating, Plays (plays and ≈full listens merged: "30 · ≈1 full listen · on 21 different days"; "Logged" goes), Tracks heard (a tick per track; replaces the side-column meter), With you since. Tracklist: heat rows (each row tinted by your plays, a "Most played" label, unheard tracks grey; no halftone dots). Side column: one liner-notes card. Tabs as cards: Album, Listening log (chart plus diary cards), Reviews (score tiles, reception pull-quote, review buttons; as mocked), Context (story with a drop cap, artist and Discogs cards, site buttons), Recommendations (two-column index cards).
- **One home per fact (Dec 25, standing rule):** nothing on the album page appears twice; a freed spot gets new information. Round 3 (open, "Music Console album page, round 3" artifact) maps eleven repeats from round 2: Start here lives only as a tracklist badge (not the side column, an Album tab card or Context's "Start with"); your rating only in the Rating card (the Reviews "You" tile goes); the Rating card keeps "critics 8.6" and Metacritic stays in Reviews; tracks heard only in its card; the Album tab loses its highlight cards; "With you since" loses its year bars (the Listening log owns history); Last listened shows the newest listen from your log or Last.fm and drops "Rated 9 · logged 2 times"; Context loses its fact strip (scene repeats the header; Discogs styles move to the side column); AllMusic only in Reviews; the artist card shows your plays across the artist's names instead of repeating the story. Picked (Dec 25): the side column carries the record's own facts (recorded and studios, producers, guests with their track numbers, sleeve credits, Discogs styles the header genres don't already cover, chart peak, certifications, Discogs own/want, Last.fm listeners and plays); the label and catalogue number sit in a band at the top of the card, and the header's year box shows the full release date when known, so neither repeats. The Listening log gets charts A (plays per month, with the peak, the longest gap and your log marked), B (time of day and weekday) and C (sittings: whole album vs single tracks); E (rank in your year) is dropped. Last.fm's plays per track (D) merge into the tracklist instead: each row has a "Me" lane (your plays, heat tint) and a shaded "Everyone" lane (Last.fm plays, every spelling of a track added up, with a bar), a sort by album order / Me / Everyone, and badges "Your #1", "Last.fm #1" and "Start here"; "(feat. …)" leaves the track titles. Reviews drops the "You" tile. The side column is restyled as liner notes (round 4 artifact, waiting on a final look): perforated tear lines with notched edges between numbered sections (A1, A2, B1), credits with dotted leaders, a chart-peak tile and a Gold disc tile, site marks on Discogs and Last.fm, housekeeping in a shaded footer.
- **Links and buttons (Dec 25, picked from the round 2 audit of 105 links):** back links become crumbs (COLLECTION / ALBUM); links to other sites become site buttons with a small mark (W, D, RYM, fm), the marks under review in round 3; source credits a muted credit line; See all a chip with the count; collection tools outline buttons with icons; row tools icon buttons (edit, delete, up, down, link); delete confirms a filled red button that names the thing plus Keep ("Delete entry" for a log entry, "Remove from collection" for an album, which goes to the Archive; "Delete forever", "Delete tag", "Delete shelf"); Cancel an outline button and × in dialogs; Read more a fade with a chevron; Sync now an outline tool and Undo inside a toast; Archive, theme and Log out in an account menu under the username; album titles in lists get a highlighter stroke on hover.
- **Build progress (branch slice-design, Dec 25):** done: tokens for both themes, theme toggle, paper grain and misregistered masthead, record shelves (oak cabinet; ledge and spines, `saved_shelves.style` with a Face-out/Spines choice in Manage your shelves), page width 1240 px, empty Top shelf moved below the filled shelves, album page (cover on a plate, square facts, status pills, spec sheet, Play on Spotify button, liner-notes side column, halftone plays bars), and the "Madvillainy30" spacing bug (an unclosed CSS comment had swallowed the plays styles). Next: ticket tags and badges elsewhere, whole-row click rows and rec cards, phone top bar and the small fixes (phone tabs), then the Zine extras.
- **Album page rounds 2–4, built (Dec 25):** the side column's record section is option A (rows with an icon each, bold labels with an accent underline) from the round 4 artifact. Data added for it: the Wikipedia infobox's record facts (released, recorded, studios, producers, chart peaks, certifications) stored on the article row (`facts.record`, `RECORD_VERSION` 2; older articles are reread once); the Discogs label/catalogue number, sleeve credits and own/want counts (live, like the rest of Discogs); Last.fm's listeners, plays and per-track plays in `album_lastfm` (every spelling of a track added up, refreshed after 30 days); and the Listening log charts computed from scrobbles in the browser's time zone. **Release date source:** the header shows the Wikipedia infobox date when there is one (it's the date the article's text gives) and MusicBrainz's first release otherwise, so the page never shows two dates. **Your plays under the artist's names:** the artist card lists your plays under every name the artist records as, from MusicBrainz's artist links (a band's members; each person's bands, other performance names through their legal-name entry, and characters they voice), stored as `artists.circle` and counted from scrobbles when the page loads; shown only when more than one name has plays, top 8. Next: links and buttons across the app (the twelve decisions above), then the rest of the design pass.
- **Links and buttons, built (Dec 25):** across the app. The masthead's second line is gone: Archive, Theme (Auto → Light → Dark) and Log out sit in an account menu under your Last.fm name at the end of the nav (it opens toward whichever side has room, for the wrapped phone nav). Every text-link button is replaced: Cancel is an outline button; dialogs (filters, Manage tags, Your shelves, Rate) close with a × in the corner; row tools in the shelf and tag managers, the Archive and the Top shelf editor are icon buttons (up, down, edit rules, rename, delete, take off); Pin stays a small labelled toggle. Every delete confirm is a filled red button that names the thing ("Delete forever", "Delete shelf", "Delete tag", "Delete entry", "Remove from collection") next to "Keep". Collection tools (Edit order, Manage your shelves, Manage tags, Clear all, Save as shelf / Pin as shelf) carry icons; Try again, Search for it, Check the match and Not finding it? Add it anyway are small tools; the toast is ink on paper flipped with Undo as a button inside it; Read more (fade and chevron) is shared and also covers long log notes in the album's diary (and on the Reviews page until R4's pop-up); album titles in lists drop the underline and get a highlighter stroke on hover. The Listened pile has crumbs, and its Dismiss is an ×. **One home per fact on shelves:** the count moved out of each shelf title into its "See all 97 →" chip; the phone's last-tile "See all" no longer repeats the number.
- **Design pass, part 2, built (Dec 25, branch slice-design-2):**
  - **Badges set B everywhere:** a shared `badges.jsx` (fact boxes, status pills, tag tickets) on Collection rows and tiles, Browse all, rec cards (Inbox and the album page), Add search results, Recently added and Find the right album. TagIcon is gone; the tag box's chips are removable tickets. One home per fact: a Queued pill is hidden when every album shown is queued (the Queue shelf, the Queue filter).
  - **Whole-row clicks:** the title link stretches over the row in History, the pile and search results; buttons and links in the row stay on top and keep working. Rows become links only once the album is in your Collection (pile rows, search results not yet added). Rec covers grow to 88–128 px.
  - **Phone top bar:** one line with the title (a link home), + Add, the inbox and an avatar-only account chip. Collection, Reviews and History move into the account menu on phones, with the current page marked.
  - **Small fixes:** shorter History rows (97 px instead of 204 on desktop; on a phone the two buttons stack, full width). On phone rec cards only the title and artist leave room for the pinned ×, so the reason and buttons get the full width.
  - **Zine extras:**
    - **Duotone on hover:** covers reprint in the theme's two inks while you point at them (light: overprint, cobalt, vermilion, paper; dark: black, tangerine, mustard). Applies to tiles, shelf covers, rec cards and the album page cover. The SVG filters are in index.html.
    - **New sticker:** a rotated "New" sticker sits on a batch that arrived since your last visit. It is placed once per batch rather than on every card (one home per fact) and replaces the old "new" pill.
    - **Halftone bands:** they divide Inbox batches, History's chart from its report, and Add's search from Recently added.
    - **Ink stamp:** "Added", "Queued" or "Logged" thumps onto the row after Add or Log (shelf rows, rec cards, and the album page's log form). It's drawn in the page so it survives the row re-rendering, and it's hidden from screen readers.
    - **Reduced motion and high contrast:** duotone and the stamp are off, bands become hairlines, and the sticker is flat.
  - **Still open:** rec cards repeat the "Claude" source box on every card. The liner notes' Discogs styles still wear tag tickets, though tickets now mean your own tags.
- **Exact Spotify albums:** moved into Phase 3 as slice S1 (Dec 25).
- **Built after part 2 (Dec 25):**
  - **Installable phone app** (PR #2, branch `pwa`): a web manifest and home screen icons drawn from the favicon's record; the status bar takes the page background, so it follows the theme; a service worker that only shows an offline page and caches nothing else, so deploys show up at once; text fields at least 16 px on touch screens so iPhones don't zoom.
  - **Liner notes on phones** (branch `slice-sleeve-strip`): below 980 px the side column repeated under every tab. Phones get one sleeve strip above the tabs instead (when you last listened, and a Liner notes label) that opens the liner notes as a bottom sheet with the source and sync footer and Remove from collection. The side column renders only on wide screens.
  - **Album pages for every album** (branch `slice-album-pages`): History, Listened pile and unconfirmed-rec rows had no album id to link to. `POST /api/albums/resolve` (`lib/album-lookup.js`) opens a known name or remembered Last.fm spelling at once, else makes the album row from a confident Deezer match (remembering the spelling, starting its writeups), else returns candidates. `/album/find?artist=&title=` resolves then replaces itself with `/album/:id`, or asks "Which album is it?". A daily prep (`lib/album-prep.js`, `ALBUM_PREP=off`) matches albums first heard in the last 30 days with 3+ different tracks; `npm run backfill-albums` does the pile once (`--min-plays`, default 20). Nothing joins the Collection until you add it.
- **Rec cards, full width (Dec 26, branch `fix-rec-cards`):** the reason, buttons and Collect form sat in a narrow column between the cover and the ×, so cards ran tall and Cancel poked out of its box. Now the title and badges sit beside the cover and the rest runs the full width below, on the album page and on phones; the inbox keeps its wide rows on desktop. Buttons line up along the bottom of a row of cards (except while an Add form is open); Queue, Collect and Cancel share one row, and the rating slider takes its own line in a narrow form.

### Browse all redesign and the mood map (Dec 26)

Finding an album in Browse all meant scrolling checkboxes: the rail opened with the filters that say least (269 of 276 albums share one source, 6 are rated, 4 queued), and Artist (202 values) and Label (126) sat at the bottom. Four directions were mocked up; decided:

- **Searchable rail plus column filters.** One "Find a filter" box over a reordered rail, and list columns you sort and filter from their headers. Both set the same filters, so chips, URLs, saved shelves and synced playlists keep working.
- **Mood scores** per album from ReccoBeats (free, no key, looked up by Spotify album id), with AcousticBrainz as a backup only if the two agree. Spotify's own audio features are closed to new apps; Deezer's tempo is mostly 0; Last.fm's tags may only be cached for a while. No tempo: album averages nearly all land at 105–135 BPM.
- **Energy (Calm, Steady, Loud) and Feel (Dark, Mixed, Bright)** as word buttons, not sliders, so they save as shelves like any other filter.
- **The mood map is its own Collection view** (Shelves · Browse all · Mood map), not a Browse all layout: Browse all is "find this album", the map is "what am I in the mood for?".

**Slices**

- **B1: searchable rail and better search.** Find a filter, the new order, toggles instead of checkboxes, a search's best match first.
  - Built (Dec 26, branch `slice-browse-b1`): `client/src/collection/FilterRail.jsx`, used in the rail and the phone's sheet. The box matches every filter value in the Collection (`shared/filter-search.mjs`, pure and tested: accents, hyphens and spaces don't count, any script; whole name, then start, then a later word, then inside a word), Enter picks the first, and values your other filters rule out show greyed with 0. Order: Tags (tickets), Style, Decade (a clickable bar chart that keeps its place as you filter), Label, Artist, Country, then More filters (Queue, Rated, Rating, Reviewed, Source), which stays open while one of them is on. The order is the page's own; `FACETS` in `shared/shelf-rules.mjs` is unchanged. Search results used to be re-sorted by plays every time; now they stay best match first until you pick a sort, and "Most played" can be picked while searching.
- **B2: the list's column headers.** Label and Last listened columns; click to sort, again to reverse; a filter panel per column.
  - Built (Dec 26, branch `slice-browse-b2`): `client/src/collection/ListHeader.jsx`. Columns: Album and Artist, Style, Year, Label, Country, Last listened, Plays. A click sorts, a second click turns it round, and albums with nothing to sort by go last both ways. The filter icon on Artist, Style, Year (by decade), Label and Country opens a panel with its own search; it sets the rail's filters. A reversed sort is written `-year` in the URL and in `saved_shelves.sort` (plain text, no migration), so shelves and synced playlists keep it. New sorts for the new columns: title, style, label, country. The eight old sorts give the same order as before (compared on all 276 local albums). A test keeps the server's list of filters and sorts in step with `shared/shelf-rules.mjs`. While you filter by a style, the Style column shows that style rather than the album's main one.
  - Browse all is wider than the rest of the page when the window allows (up to 86rem). When it's tight, Country hides first, then Label, then Last listened. Phones keep the short row and the A–Z strip, with no headers.
- **M1: mood scores.** `album_moods`, the ReccoBeats lookup and sweep, the two filters and a Mood column.
  - Built (Dec 26, branch `slice-moods-m1`): migration `1798934400000_album-moods`. `server/lib/reccobeats.js` (Spotify album id → its album → tracks → features, 40 at a time; waits out a 429 of up to a minute, otherwise gives up until the next sweep) and `server/lib/moods.js` (averages 0–100, stored only when at least half the album's tracks were measured; only `exact` and `manual` Spotify matches, since a guess could score the wrong record). Runs on Add, when a Spotify match is made or picked, and in a daily sweep that starts 5 minutes after the server does, one album a second; `MOODS_SWEEP=off` for test servers. Nothing found is checked again after 30 days, and a failed lookup writes nothing. If an album's Spotify id changes, its old scores stop counting at once.
  - Words: Calm under 40, Steady 40–64, Loud from 65; Dark under 40, Mixed 40–55, Bright over 55 (`energyOf` and `feelOf` in `shared/shelf-rules.mjs`). On all 276 local albums: 229 scored (83%); Calm 53, Steady 91, Loud 85; Dark 115, Mixed 61, Bright 53; every Energy and Feel pair has albums. Calmest: Thomas Köner, Brian Eno, Chet Baker. Loudest: Dinosaur Jr., JPEGMAFIA, Ride. Of the 47 without a score, 11 have no certain Spotify match, 11 are in ReccoBeats without enough tracks, and 25 aren't in it at all (loveless, Endtroducing....., Either/Or).
  - The list shows two bars, Energy and Feel, each with its own sort. "No mood score" is a filter too, found by name. Danceability, acousticness and instrumentalness are stored but not shown.
- **M2: backup scores.** AcousticBrainz, shipped only if its words agree with ReccoBeats on at least 70% of about 50 albums that have both.
  - Checked and not built (Dec 26). On 78 albums that have both, the best mapping from its numbers gave the same Energy word 67% of the time and the same Feel word 50%, where always guessing the commonest word gets 47% and 49%. Its Feel put 13% of albums at the opposite end (Dark for Bright). Cut-offs were fitted on half the albums and tested on the other half, 40 times over. It would have filled 16 of the 18 gaps checked, but with a different Feel word about half the time, so albums ReccoBeats lacks keep a dash. Energy alone came close, so that's the part to retry if the gaps start to matter.
- **M3: the mood map.** The third Collection view, `/?view=map`.
  - Built (Dec 26, branch `slice-mood-map-m3`): `client/src/collection/MoodMap.jsx`, with the geometry in `shared/mood-map.mjs` (pure and tested). Nine areas from the same bands as the word buttons (`ENERGY_BANDS` and `FEEL_BANDS`). A cover starts at its album's exact scores and is nudged apart from its neighbours inside its own area, so none sits under the wrong word; all are one size, set by the fullest area. An area too full to settle falls back to rows.
  - Picking an area sets the Energy and Feel filters, so the map enlarges it, lists its albums under it with Browse all's own headers, and offers Open in Browse all and Save as shelf. Search and every other filter narrow the map too, and going between Browse all and the map keeps them. The covers are for the mouse; by keyboard you pick an area and use its list. Phones get the nine areas as a grid of buttons with their most played covers.
  - `BrowseView.jsx` was split so both views share the filters (`hooks.jsx`), `ActiveChips.jsx`, `FilterSheet.jsx` and `ShelfBar.jsx`.

### Phase 3: Spotify, shelves as playlists (reworked Dec 25)

A shelf can be a Spotify playlist that stays in step with it. This replaces the one-off playlist builder and the rotation playlist (a synced Queue drops an album when you log it). Collecting an album also saves it to your Spotify library. Grilled Dec 25:

| Topic | Decision |
| --- | --- |
| Which shelves | Opt-in, switched on in Manage your shelves. Built-in shelves get a "Built-in shelves" section there with only a Spotify switch. The style shelves can't sync for now (parked) |
| Contents | One track per album, every album on the shelf, no cap, in the shelf's own order |
| Which track | Your most-played track if it has 5+ plays, else Last.fm's #1 for everyone (`album_lastfm`), else track 1 |
| Direction | One-way: the console owns the playlist, and a sync undoes edits made in Spotify |
| Timing | About 10 s after any change that affects a synced shelf, a daily pass, and Sync now |
| Name and visibility | Private, "<Shelf> · Music Console". A shelf rename renames the playlist |
| Description | "Managed by Music Console. Not on Spotify (3): Artist – Album; …", trimmed to Spotify's ~300 characters with "…and N more" |
| New or existing | Always a new playlist; existing playlists are never touched |
| Empty shelf | The playlist stays, with no tracks |
| Sync off, disconnect, shelf deleted | The playlist stays as last synced and stops updating; turning sync back on reuses it if it's still in your library. The console never deletes playlists. Disconnect also forgets every playlist and library id (Spotify's Developer Policy of Jan 7, 2027 asks for that within 5 days), so syncing again after reconnecting makes new playlists |
| Deleted in the Spotify app | Sync turns off; the shelf chip says "Removed in Spotify · Sync again?", which makes a new playlist |
| Matching | Best guess allowed. A match is **exact** (UPC, or exact artist + title after stripping edition suffixes), **guess** (Spotify's best match) or **manual**. Guesses carry a "~ Spotify guess" pill. Albums with no match are left out and listed |
| Fixing a match | On the album page, "Wrong album?" offers Spotify's top results, a box to paste a Spotify album link, or "Not on Spotify". A manual choice is locked: automatic lookups never change it |
| Catalogue access | The app's own key (Client Credentials) for lookups; your login only for playlists and the library |
| Stored Spotify data | IDs only (album ID, match kind, playlist IDs, the last URI list written). Track lists are fetched live at sync time: Spotify's terms forbid keeping copies |
| Spotify library | Collect (not Queue) saves the album, one-way: removing it from the Collection doesn't unsave it; undoing a Collect does. Exact and manual matches only. A one-time "Save my Collection to Spotify" backfills the albums already collected |
| Login | Refresh token stored as plain text in a one-row table; a rotated token is saved each time. It lasts 180 days: a banner warns 7 days ahead, and on expiry syncing pauses, a banner says "Spotify disconnected · Reconnect" and synced shelves show "Paused" |
| Links | `https://open.spotify.com/album/<id>`, else the search link |
| Shelf UI | A Spotify chip in a synced shelf's head ("● Synced · 21 of 24") opening a panel: the switch, Open in Spotify, Sync now, last synced, and the albums not on Spotify, each linking to its album page |

**Spotify facts (Personal tier, checked Dec 25 on developer.spotify.com).** The owner needs Premium. Redirect URIs are `http://127.0.0.1:<port>/…` locally (`localhost` is refused) or HTTPS. Search returns at most 10 results; `upc:` works with `type=album`; `best_match=true` adds one best match. `GET /albums?ids=` takes 20. Playlists: `POST /me/playlists` (send `public:false`), `PUT`/`POST /playlists/{id}/items` (100 a request), `PUT /playlists/{id}` for details, `GET /me/library/contains` to check a playlist is still in the library. Refresh tokens can rotate and expire 180 days after authorizing. A 429 with `reason: QUOTA_EXCEEDED` means stop and wait out `Retry-After`. No popularity or artist top tracks on this tier.

**Slices**

- **S1: exact Spotify albums and match fixing** (no login). Client Credentials lookups: UPC search confirmed by `external_ids.upc`, then `album:` + `artist:` accepted as exact on a normalized match, then Spotify's best match as a guess. `albums.spotify_match` and `spotify_checked_at`; looked up on Add, on an album page visit if unchecked, and in a sweep over the Collection; none and guess are checked again after 30 days, manual never. The album page's liner notes show the match with "Wrong album?". Spotify buttons on list rows and rec cards, not cover grids.
  - Built (Dec 25, branch `slice-spotify-s1`, waiting on Spotify keys for a live check): migration `1798761600000_spotify-match` (`spotify_match`, `spotify_checked_at`; `spotify_id` stops being unique, since a guess can share an album). `server/lib/spotify.js` (Client Credentials, renews on 401, sleeps through 429s of up to 30 s and up to 3 times, otherwise pauses every call until `Retry-After`), `spotify-match.js` (pure) and `spotify-albums.js` (store, sweep 3 minutes after start then daily, 400 ms between albums, 5 s since the first production sweep drew a day-long 429 (Dec 26); it covers Collection albums and albums on rec cards still showing). The guess is the first plain-search result whose artist or title loosely matches (one contains the other); nothing in common means none, not a random album. API: `GET /api/albums/:id/spotify` (`?wait=1` waits for a running lookup), `GET /api/albums/:id/spotify/candidates`, `PUT /api/albums/:id/spotify` (`{ spotifyId }`, `{ url }`, `{ none: true }`, or `{ auto: true }` to unlock and look it up again). A manual "Not on Spotify" is stored as manual with no id, so it stays locked. Albums carry `spotifyUrl` (the album, else a search), `spotifyId` and `spotifyMatch`; collection rows and recs carry `spotifyUrl`. The match line sits in the liner notes' footer with an Exact or "~ Spotify guess" pill (its one home on the page); the header button reads "Play on Spotify" for a match and "Search Spotify" otherwise. Without `SPOTIFY_CLIENT_ID` and `SPOTIFY_CLIENT_SECRET` nothing changes: search links, no match line.
- **S2: shelf membership on the server.** The pure shelf and filter rules move into one ESM module both sides import, with a parity test. Stable shelf keys: `queue`, `top`, `recent`, `rated`, `reviewed`, `stale`, `partial`, `saved:<id>`.
  - Built (Dec 25, branch `slice-spotify-s2`): `shared/shelf-rules.mjs` holds the facets, sorts, built-in shelves, `savedShelfRules`, `allShelves`, `shelfById`, `shelfAlbums`, `buildShelves` and `isSyncableKey`, moved unchanged from the client. `client/src/collection/shelves.js` and `browse.js` import it and keep only what the page needs (Fuse search, labels, URL state, facet counts, groups, a saved shelf's subtitle and See all link). Vite's dev server is allowed to read `../shared`. `server/lib/shelf-membership.js` loads it with `import()` and runs it on `listCollection`: `albumsFor(key)`, `albumsForMany(keys)` (one read of the Collection) and `shelves()` (the syncable shelves in page order, with `available: false` for a scrobble shelf before the history is in). Tests run fixture rows through the server's own `toCollectionAlbum` and check every syncable shelf against what `buildShelves` renders. On the local data the server's counts match the page's See all chips for all ten syncable shelves. No visible change.
- **S3: connect, shelf sync and the library.** Authorization Code login, `spotify_account`, `shelf_playlists`, the track pick, the sync (no write when the URI list is unchanged), the triggers, the library saves and backfill, Manage your shelves switches, the shelf chip and the reconnect banner.
  - Built (Dec 26, branch `slice-spotify-s3`; not yet tried against Spotify, which paused the app until Dec 27, 04:33 UTC): migration `1798848000000_spotify-sync` (`spotify_account`, `shelf_playlists`, `spotify_library`). `spotify.js` now has one gate (pause) and transport for every Spotify call, since the Personal quota covers the whole developer account; the pause is stored and restored at startup. `spotify-user.js`: the login (scopes `playlist-modify-private playlist-read-private user-library-read user-library-modify`, nothing more), refresh that keeps a rotated token, `invalid_grant` → expired. `playlist-pick.js` (pure): the pick, the Spotify track by title, the name and the trimmed description. `spotify-sync.js`: one run at a time; an album keeps its stored track while its Spotify id and pick are unchanged, so a quiet shelf costs no requests; track lists come from `GET /albums` (app key) only for changed albums; replace the first 100, add the rest in hundreds; the library check runs only before a write, on Sync now and in the daily pass. A deleted saved shelf stops syncing and keeps its playlist. `spotify-library.js`: Collect (Add page, album page, rec cards) adds a row while connected, undoing a rec's Collect clears it unless the album is still collected; saves and unsaves go through `PUT`/`DELETE /me/library` in 40s; exact and manual matches only, so a guess waits; a refused batch is marked instead of retried. Triggers: any successful write under `/api/shelf`, `/api/log`, `/api/collection`, `/api/tags`, `/api/shelves`, `/api/recs` or `/api/albums` schedules a run 10 s later, and so does a changed album match; hourly check for the daily pass. `SPOTIFY_SYNC=off` stops background syncing (test servers). API: `GET /api/spotify/status`, `GET /api/spotify/login`, `GET /api/spotify/callback` (state cookie; back to `/?spotify=connected|denied|failed`), `DELETE /api/spotify`, `GET /api/spotify/playlists`, `PUT /api/spotify/playlists/:key` (`{ enabled }`, syncs at once), `POST /api/spotify/playlists/:key/sync`, `POST /api/spotify/library/backfill`. The redirect URI is the host you opened the app on (`SPOTIFY_REDIRECT_URI` overrides it), so locally add `http://127.0.0.1:5173/api/spotify/callback` to the Spotify app. UI: the account menu's Spotify part (Connect, who's connected, Save my Collection, Disconnect with a confirm), a banner under the masthead (back from Spotify, login lost, 7-day heads-up), a switch per shelf in Manage your shelves plus a Built-in shelves section (Manage your shelves now shows whenever Spotify is connected), and the shelf chip and panel. Checked in the browser against seeded states; phone width still unchecked.
  - Follow-up (Dec 26, branch `slice-spotify-pause-note`): while Spotify's `Retry-After` pause holds, the account menu says "Spotify is paused until <local time>" in place of Connect, and `/api/spotify/login` sends you back with `?spotify=paused` instead of to a consent page whose callback can't finish.
- **Still open:** a live run against Spotify once the pause lifts (Dec 27, 04:33 UTC): connect, switch on the Queue, Collect an album, Save my Collection. Phone width of the Spotify panel and banner.

**Done when:** switching on the Queue makes a Spotify playlist that follows it within seconds, and collecting an album saves it to your Spotify library.

### Phase 4: Capture everywhere

- A two-tap quick add from the phone's home screen. (The installable app itself was built Dec 25, under the design pass.)
- Artists and scenes alongside the Queue.
- Import chart images (Claude reads the image, the resolver checks each album).
- Import Shazam finds from the Spotify playlist Shazam syncs to.

**Done when:** you can save something you heard in the car or saw on Instagram in under 10 seconds from your phone.

### Phase 5: Dashboard and nudges

- Suggest logging Collection albums you've played through (plays exist from 1e; the Listened pile covers albums not yet in the Collection).
- Total time listened per album (per-track playcounts × Deezer track lengths) and a plays-over-time chart on the album page.
- History-vs-collection view, a listening-by-country map, a source scoreboard (by `source_type`).
- Weekly email: a few Queue picks, the albums queued longest, and names that crossed the pile threshold that week.

**Done when:** the console notices what you played without you logging it and reminds you of what's waiting.

## Parking lot

Good ideas that aren't in any phase yet.

- NTS Radio parser: build it as a separate app that feeds the console later.
- Reading your existing 500 Spotify playlists (the old Spotify Web App's export could be reused).
- Syncing the style shelves to Spotify: they follow your top styles, which change, so what a synced style playlist should follow is undecided (Dec 25).
- Mirroring the Spotify library both ways (Phase 3 only saves on Collect).
- Instagram and TikTok: these stay manual capture with a source tag. No integrations.
- Bulk tagging from Browse all (select covers → Tag).
- Hiding or reordering the built-in shelves (Recently added, Haven't played in a while, …).
- Personal tags as input to recs (e.g. a "not for me" tag as negatives), for the rec-engine phase.
- Rec ratings (R6f) as engine input: 👍/👎 and notes as liked/disliked examples in the prompts, replacing Not my taste. Rec-engine phase.
- A "Rated recommendations" view to read past rec ratings and notes after their cards are cleared.
- Long-form reviews on log entries (and the review-blog export below).
- Track flags with notes.
- Web-search grounding for *every* AI rec.
- Check reviews, done differently: web search paired with built-in data (e.g. read the reviews linked from Wikipedia's ratings box) instead of a standalone AI search. (A standalone version shipped in 2d and was removed in 2e.)
- In-app translation of other-language Wikipedia intros with the DeepL API Free (500,000 characters a month; needs a `DEEPL_API_KEY`). Since 2g they show in their own language with a Google Translate link.
- Comparing recordings of the same classical piece.
- Year in review, Letterboxd-style.
- Export notes and ratings as drafts for the album review blog.
- Artist deep-dive mode: work through a discography in order.
- New-release alerts for artists you rate highly.
- Native phone app.
- A small mood map on the album page ("sits near…").

## Open questions

Settled in round 6 (Dec 19): one Collection, Queue as a tag, the Listened pile, Add → Queue / Collect, no auto-archive, Reviews tab, tags, D2 as Rate your Collection.

Settled in rounds 1–5: Connect, shelf model, album identity, sources, Shelf tabs, context, rec grounding, session length, model, action row, matching ambiguity, classical, deep dive, status reversals, favorites ordering, archive, rating scale, listening log, slices, Queue / Log / Collection model, plays vs. log, navigation.

- [x] Palette: A, "Lifted baize" (Dec 14).
- [ ] Scenes: free-text names you type, or picked from MusicBrainz/Last.fm tags? (Phase 4)
- [x] Playlist builder default: the Queue, first track per album (round 6).
- [x] Years: hold them back until Wikipedia (else MusicBrainz) confirms (D3, built Dec 26).
- [ ] Listened pile threshold: starts at 50 plays (315 names locally); lower it once the pile is worked through?
