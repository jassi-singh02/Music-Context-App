# Demo plan

A public copy of Music Console that a recruiter can open and use with no sign-up. Planned and built locally on Dec 27, 2026. Not online yet: Railway (step 7) is left.

## What the visitor gets

1. They click **Try the demo** in the README and land on a page with one button.
2. The button makes a private copy for them and opens the full shelves.
3. A small card, which they can close, suggests three things to try: open an album, use the mood map, rate a record.
4. A thin bar says this is a demo with invented listening history, and has a **Start over** button.
5. They can rate, tag, write notes and move albums. Nobody else sees it, and it is deleted once they've been away for a day.

## Decisions

| Topic | Decision |
| --- | --- |
| Albums | 100 picked from my collection (list below) |
| Plays, ratings, notes, tags, sources | All invented |
| First screen | Shelves plus a small card |
| Covers | Linked from Cover Art Archive, not copied |
| New recommendations | A second saved set, labelled as a saved example |
| Keys | None for Anthropic, Last.fm, Spotify or Discogs |

## How it works

- **Separate from my app.** The demo is its own Railway service with its own Postgres. It never gets my real database address or keys.
- **One master database, one copy per visitor.** A demo-sized copy is about 14 MB and took about a third of a second to make on my Mac. Five at once worked. Railway still needs testing.
- **Built from scratch, not trimmed down.** A script writes the master from the album list and public facts. It never starts from a dump of my database, so my notes, history and Spotify login can't leak.
- **No outside calls from the server.** Background jobs are off, and so are the lookups that normally run when an album page opens or an album is added. The visitor's browser loads covers from Cover Art Archive.

## What each screen needs

| Screen | In the demo |
| --- | --- |
| Shelves, mood map, tags, Browse | Works from the master database |
| Album page | Works. Tracklists come from MusicBrainz, because today's come from Deezer, whose terms restrict local copies |
| "Everyone" play counts | Hidden, because they are Last.fm data |
| History chart | Counted from the invented plays instead of asking Last.fm |
| Recommendations and weekly inbox | Two saved sets each. After that, a line says the saved examples are used up |
| Listened pile | Invented, using ready albums that aren't on the shelf |
| Add an album | Searches the 171 albums the demo came with, not Deezer |
| Spotify | Plain links to open an album, or to search for it when MusicBrainz has no link. No connecting an account |

## Invented history

- About 14,000 plays over two years, using real track names from the tracklists.
- It needs a believable shape: a few obsessions, some albums dropped for months (so "Haven't played in a while" has something to show), and heavier evenings and weekends.
- About 40 ratings and 15 short diary notes, written for the demo.
- Dates are stored as "days ago" and the master is rebuilt every night, so "Last 7 days" is never empty.

## Limits

- A copy is made only when someone clicks the button, so bots loading the page don't create any.
- At most 3 new copies per hour from one address.
- At most 100 copies in total, about 1.4 GB. When full, the longest-unused one goes first.
- Copies nobody has touched for 24 hours are deleted.
- Each copy uses at most 2 database connections and closes them when idle.

## Run it

It lives in `server/demo/` and is started on its own. It needs an empty Postgres database that is allowed to create others, and refuses one that holds the real app.

1. `createdb music_demo_home`
2. In `server/.env.demo`, set `DEMO_DATABASE_URL` to that database and `DEMO_SECRET` to 32 or more random characters.
3. `npm run build --prefix client`, then `npm run demo --prefix server`, then open port 3002.

`collect-facts.js`, `collect-links.js`, `make-examples.js` and `match-examples.js` write the data files. They run by hand on my Mac only. `make-examples.js` is the only one that costs money, and it stops at $2.50.

## Build order

Steps 1 to 6 are done. Step 7 is left.


1. **Let the server run on more than one database.** `server/index.js` builds everything once for a single database. Move that into a function that takes a database. My own app must behave exactly as before, and all tests must pass.
2. **Write the master.** The album list, public facts, archive covers, invented history, ratings and notes.
3. **Save the AI examples.** Run once on my Mac with my key: two sets for each of the 100 albums, about $2 in total, plus the inbox. I approve this before it runs.
4. **Add demo mode.** The button, private copies, limits, nightly rebuild and cleanup.
5. **Fill the gaps.** History, search, and the "saved example" labels.
6. **Add the card, the demo bar and Start over.**
7. **Put it on Railway.** Check copy speed there, then add the link to the README and remove its "no public demo" line. Update `MUSIC-CONSOLE-PLAN.md` and `docs/PROJECT-BRIEF.md`, which say the same.

## Done when

- With every key blank, every screen works and none shows an error.
- A log of the server's outgoing requests is empty after a full click-through.
- Two browsers can change the same album without seeing each other's changes.
- A search of the master finds none of my notes, my Last.fm name or my email.
- It works on a phone.
- My own app still passes all its tests.

## Still to check

- **Image rights.** Checked Dec 28: the Cover Art Archive allows access but gives no permission, and says to use covers at your own risk. The demo links to them, stores none, and its footer says how to have one removed.
- **Cover speed.** Archive covers may load slower than Deezer's.
- **Mood scores.** Checked Dec 28: ReccoBeats' terms allow free use, personal or commercial.
- **Spotify links.** Checked Dec 28: links are fine, but Spotify's terms don't allow keeping what its API returns, or a look-alike of its logo. So the links come from MusicBrainz (public domain, `server/demo/links.json`), and the demo's Spotify buttons show a plain arrow.
- **Railway price** for a second service and database.

## The 100 albums

All have a cover in the archive, mood scores and a Wikipedia article; 89 have an exact Spotify link. Swap any you like.

**1950s and 60s** (7): Chet Baker, *Chet Baker Sings*; Charles Mingus, *The Black Saint And The Sinner Lady*; Nat King Cole, *I Don't Want To Be Hurt Anymore*; Johnny Cash, *At Folsom Prison*; The Kinks, *The Kinks Are the Village Green Preservation Society*; The Millennium, *Begin*; The Velvet Underground, *The Velvet Underground*

**1970s** (11): Carpenters, *Close To You*; Carole King, *Tapestry*; Grant Green, *Visions*; Lou Reed, *Transformer*; Nick Drake, *Pink Moon*; Brian Eno, *Here Come The Warm Jets*; Bob Dylan, *Blood On The Tracks*; Mort Garson, *Mother Earth's Plantasia*; Elvis Costello, *My Aim Is True*; Brian Eno, *Music For Films*; XTC, *Drums And Wires*

**1980s** (12): Seru Giran, *Peperina*; Brian Eno, *Ambient 4: On Land*; The The, *Soul Mining*; Cocteau Twins, *Treasure*; Minutemen, *Double Nickels on the Dime*; The Replacements, *Tim*; The Smiths, *The Queen Is Dead*; Dinosaur Jr., *Bug*; Galaxie 500, *On Fire*; The Sugarcubes, *Life's Too Good*; Fugazi, *13 Songs*; The Cure, *Disintegration*

**1990s** (26): Cocteau Twins, *Heaven or Las Vegas*; Nirvana, *Nevermind*; Slowdive, *Just For A Day*; The Jesus Lizard, *Goat*; Aphex Twin, *Selected Ambient Works 85-92*; Pavement, *Slanted & Enchanted*; Thomas Köner, *Permafrost*; Vangelis, *Blade Runner (Music From The Original Soundtrack)*; Blur, *Parklife*; Global Communication, *76:14*; Jeff Buckley, *Grace*; Portishead, *Dummy*; Autechre, *Tri Repetae*; Björk, *Telegram*; Nusrat Fateh Ali Khan, *Night Song*; Браво, *На перекрёстках весны*; Weezer, *Pinkerton*; Cornelius, *Fantasma*; Janet Jackson, *The Velvet Rope*; Radiohead, *OK Computer*; Yo La Tengo, *I Can Hear The Heart Beating As One*; µ-Ziq, *Lunatic Harness*; Boards Of Canada, *Music Has The Right To Children*; Elliott Smith, *XO*; Massive Attack, *Mezzanine*; Tortoise, *TNT*

**2000s** (22): Radiohead, *Kid A*; The Microphones, *The Glow, Pt. 2*; The Strokes, *Is This It*; Norah Jones, *Come Away With Me*; Wilco, *Yankee Hotel Foxtrot*; William Basinski, *The Disintegration Loops IV*; Madvillain, *Madvillainy*; My Chemical Romance, *Three Cheers for Sweet Revenge*; Bright Eyes, *I'm Wide Awake, It's Morning*; Broadcast, *Tender Buttons*; Sufjan Stevens, *Illinois*; J Dilla, *Donuts*; Tim Hecker, *Harmony in Ultraviolet*; Arctic Monkeys, *Favourite Worst Nightmare*; Burial, *Untrue*; Grouper, *Dragging a Dead Deer Up a Hill*; Panda Bear, *Person Pitch*; Radiohead, *In Rainbows*; Stars of the Lid, *And Their Refinement of the Decline*; Fleet Foxes, *Fleet Foxes*; Girl Talk, *Feed the Animals*; Animal Collective, *Merriweather Post Pavilion*

**2010s** (15): Flying Lotus, *Cosmogramma*; Janelle Monáe, *The ArchAndroid*; Kanye West, *My Beautiful Dark Twisted Fantasy*; Oneohtrix Point Never, *Replica*; Beach House, *Bloom*; Frank Ocean, *channel ORANGE*; Tame Impala, *Lonerism*; Cage The Elephant, *Melophobia*; Angel Olsen, *MY WOMAN*; Frank Ocean, *Blonde*; Sufjan Stevens, *Carrie & Lowell*; Thundercat, *Drunk*; Tyler, The Creator, *Flower Boy*; The Internet, *Hive Mind*; Weyes Blood, *Titanic Rising*

**2020s** (7): Mac Miller, *Circles*; Yves Tumor, *Heaven To A Tortured Mind*; Kendrick Lamar, *Mr. Morale & The Big Steppers*; Steve Lacy, *Gemini Rights*; Kendrick Lamar, *GNX*; Tyler, The Creator, *CHROMAKOPIA*; Blood Orange, *Essex Honey*
