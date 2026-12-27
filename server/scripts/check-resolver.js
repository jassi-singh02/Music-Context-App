// Checks album matching without touching the database.
//
//   npm run check-resolver                      your Last.fm top albums + known-hard cases
//   npm run check-resolver -- my-albums.txt     just your list, one "Artist - Title" per line
//   SKIP_MB=1 npm run check-resolver            skip MusicBrainz (year/country) when it's overloaded
//
// For each album it runs the Listening tab's automatic match, the enrichment the
// app does afterwards (MusicBrainz release group, original year, country), and
// where the right album ranks in the Add-page search. Prints a report; writes
// full details to resolver-check.json.
const path = require('node:path');
const fs = require('node:fs');
require('dotenv').config({ path: path.join(__dirname, '..', '.env'), quiet: true });
const { prepareAlbum } = require('../lib/resolver');
const deezer = require('../lib/deezer');
const musicbrainz = require('../lib/musicbrainz');
const { stripEdition, toKey } = require('../lib/normalize');
const { createLastfmClient } = require('../lib/lastfm');

const extraFile = process.argv[2];
const outFile = path.join(process.cwd(), 'resolver-check.json');

const sleep = ms => new Promise(r => setTimeout(r, ms));

// Known-hard cases: editions, self-titled, non-Latin, diacritics, punctuation,
// classical, soundtracks, compilations, obscure releases.
const HARD = [
  ['Radiohead', 'OK Computer OKNOTOK 1997 2017', 'edition'],
  ['Fleetwood Mac', 'Rumours (Super Deluxe)', 'edition'],
  ['Pink Floyd', 'The Dark Side of the Moon (50th Anniversary) [2023 Remaster]', 'edition'],
  ['The Beatles', "Sgt. Pepper's Lonely Hearts Club Band (Remastered 2009)", 'edition'],
  ['Weezer', 'Weezer', 'self-titled (many)'],
  ['Peter Gabriel', 'Peter Gabriel', 'self-titled (four)'],
  ['Led Zeppelin', 'Led Zeppelin', 'self-titled'],
  ['Браво', 'Жанна Агузарова и Браво', 'Cyrillic'],
  ['荒井由実', 'ひこうき雲', 'Japanese'],
  ['RADWIMPS', '君の名は。', 'Japanese + soundtrack'],
  ['Sigur Rós', 'Ágætis byrjun', 'diacritics'],
  ['Beyoncé', 'Lemonade', 'diacritic artist'],
  ['Kendrick Lamar', 'good kid, m.A.A.d city', 'punctuation'],
  ['Simon & Garfunkel', 'Bookends', 'ampersand'],
  ['Kendrick Lamar', 'Mr. Morale & The Big Steppers', 'ampersand title'],
  ['Glenn Gould', 'Bach: The Goldberg Variations', 'classical'],
  ['Hans Zimmer', 'Interstellar (Original Motion Picture Soundtrack)', 'soundtrack'],
  ['Various Artists', 'Wall of Sound: The Very Best of Phil Spector 1961-1966', 'compilation'],
  ['Hailu Mergia', 'Tezeta', 'obscure'],
  ['Ata Kak', 'Obaa Sima', 'obscure'],
  ['Kraftwerk', 'Trans-Europe Express', 'MB title differs'],
  ['my bloody valentine', 'loveless', 'lowercase'],
  ['Bravo', 'Жанна Агузарова и Браво', 'transliterated artist'],
  ['Madvillain', 'Madvillainy', 'plain'],
  ['Fela Kuti', 'Expensive Shit', 'artist name variant'],
];

async function lastfmList() {
  const lastfm = createLastfmClient({ apiKey: process.env.LASTFM_API_KEY, username: process.env.LASTFM_USERNAME });
  const seen = new Set();
  const out = [];
  for (const [period, n] of [['overall', 50], ['12month', 30], ['7day', 10]]) {
    for (const a of await lastfm.getTopAlbums(period, n)) {
      const k = `${toKey(a.artist.name)}::${toKey(a.name)}`;
      if (seen.has(k)) continue;
      seen.add(k);
      out.push([a.artist.name, a.name, `last.fm ${period}`]);
    }
  }
  return out;
}

async function checkOne([artist, title, tag]) {
  const row = { artist, title, tag };
  const wantKey = toKey(stripEdition(title));
  try {
    const data = await prepareAlbum({ source: 'lastfm', artist, title });
    row.verified = data.verified;
    row.got = data.verified ? `${data.artist} / ${data.title}` : '';
    row.deezerYear = data.deezerYear;
    row.tracks = data.tracklist?.length ?? null;
    row.classical = data.isClassical;
    row.candidates = (data.matchCandidates || []).map(c => `${c.artist} / ${c.title}`);
    row.candidateHasRight = (data.matchCandidates || []).some(c => toKey(stripEdition(c.title)) === wantKey);

    // Enrichment, as the app runs it after saving. SKIP_MB=1 leaves it for a later pass.
    if (process.env.SKIP_MB) { row.mbSkipped = true; row.finalYear = null; return finishSearch(row, artist, title, wantKey); }
    const mbArtist = data.artist;
    const mbTitle = stripEdition(data.title);
    try {
      const rg = await musicbrainz.findReleaseGroup(mbArtist, mbTitle, { titleKey: t => toKey(stripEdition(t)) });
      row.mb = rg ? `${rg.title} (${rg.recordType}, ${rg.year ?? '?'})` : null;
      row.mbYear = rg?.year ?? null;
      row.country = rg ? await musicbrainz.getArtistCountry(rg.artistId) : null;
    } catch (e) {
      row.mbError = e.message;
    }
    // The app shows the Wikipedia article's year (not checked here), else MusicBrainz's, never Deezer's (D3).
    row.finalYear = row.mbYear ?? null;
  } catch (e) {
    row.error = e.message;
  }

  return finishSearch(row, artist, title, wantKey);
}

// Add page: where does the right album rank in a plain search?
async function finishSearch(row, artist, title, wantKey) {
  try {
    const results = await deezer.searchAlbums(`${artist} ${stripEdition(title)}`, 10);
    const i = results.findIndex(c => toKey(stripEdition(c.title)) === wantKey);
    row.searchRank = i === -1 ? null : i + 1;
    row.searchTop = results[0] ? `${results[0].artist} / ${results[0].title}` : '(no results)';
  } catch (e) {
    row.searchError = e.message;
  }
  return row;
}

function flags(r) {
  const f = [];
  if (r.error) f.push(`ERROR ${r.error}`);
  if (!r.verified) f.push(r.candidateHasRight ? 'unverified, right album in candidates' : 'unverified, right album NOT in candidates');
  if (r.verified && !r.mb && !r.mbError && !r.mbSkipped) f.push('no MusicBrainz match (no country)');
  if (r.mbError) f.push(`MB error: ${r.mbError}`);
  if (r.verified && r.mbYear && r.deezerYear && r.deezerYear - r.mbYear > 1) f.push(`Deezer year ${r.deezerYear} vs MB ${r.mbYear}`);
  if (r.verified && !r.finalYear && !r.mbSkipped) f.push('no year');
  if (r.searchRank === null) f.push('search: right album not in top 10');
  else if (r.searchRank > 3) f.push(`search: right album at #${r.searchRank}`);
  return f;
}

(async () => {
  const extra = extraFile
    ? fs.readFileSync(extraFile, 'utf8').split('\n').map(l => l.trim()).filter(Boolean).map(l => {
        const [a, t] = l.split(' - '); return [a.trim(), (t || '').trim(), 'your list'];
      })
    : [];
  const list = extra.length ? extra : [...(await lastfmList()), ...HARD];
  console.error(`Checking ${list.length} albums (about 2 s each, longer with MusicBrainz)…`);
  const rows = [];
  for (const [i, item] of list.entries()) {
    rows.push(await checkOne(item));
    process.stderr.write(`\r${i + 1}/${list.length}`);
    await sleep(250); // stay well under Deezer's 50 requests / 5 s
  }
  const withFlags = rows.map(r => ({ ...r, flags: flags(r) }));
  fs.writeFileSync(outFile, JSON.stringify(withFlags, null, 2));
  const verified = rows.filter(r => r.verified).length;
  console.log(`\n${rows.length} albums: ${verified} verified automatically, ${rows.length - verified} unverified.\n`);
  for (const r of withFlags) {
    const head = `${r.verified ? 'OK ' : '-- '} ${r.artist} / ${r.title}`;
    const got = r.verified ? `  ->  ${r.got} (${r.finalYear ?? 'no year'}${r.country ? `, ${r.country}` : ''})` : '';
    console.log(head + got);
    for (const f of r.flags) console.log(`      ! ${f}`);
    if (!r.verified && r.candidates?.length) console.log(`      candidates: ${r.candidates.slice(0, 3).join(' ; ')}`);
  }
  console.log(`\nDetails: ${outFile}`);
})();
