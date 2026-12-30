// Checks the writeups pipeline without touching the database.
//
//   npm run check-writeups                      your top 30 Last.fm albums + known-hard cases
//   npm run check-writeups -- my-albums.txt     just your list, one "Artist - Title" per line
//
// For each album it resolves the album as the app does (Deezer), then runs
// every source in the app's order: Wikidata (ids, label, date), the Wikipedia
// article (summary, reception, ratings box, infobox genres), the artist, then
// MusicBrainz's extras (links, genres, the performer, for classical), and the
// derived genre chips and scene. Wikipedia matches found by title search are flagged: those
// are the ones to eyeball. Full details go to writeups-check.json.
const path = require('node:path');
const fs = require('node:fs');
require('dotenv').config({ path: path.join(__dirname, '..', '.env'), quiet: true });
const { prepareAlbum, findAlbumReleaseGroup } = require('../lib/resolver');
const { createLastfmClient } = require('../lib/lastfm');
const { collectAlbum, collectMusicbrainz, collectArtist, deezerGenres, findPerformer } = require('../lib/writeups/collect');
const { deriveFacts } = require('../lib/writeups/derive');

const extraFile = process.argv[2];
const outFile = path.join(process.cwd(), 'writeups-check.json');

const HARD = [
  ['Weezer', 'Weezer', 'self-titled (Blue Album)'],
  ['Brian Eno', 'Another Green World', 'EP vs album'],
  ['Kraftwerk', 'Trans-Europe Express', 'MB title differs'],
  ['Peter Gabriel', 'Peter Gabriel', 'self-titled (four)'],
  ['Peter Gabriel', 'Peter Gabriel 3: Melt', 'self-titled, numbered'],
  ['Ms. Lauryn Hill', 'The Miseducation of Lauryn Hill', 'artist name variant'],
  ['Glenn Gould', 'Bach: The Goldberg Variations', 'classical'],
  ['荒井由実', 'ひこうき雲', 'Japanese'],
  ['Ata Kak', 'Obaa Sima', 'obscure'],
  ['Mdou Moctar', 'Afrique Victime', 'recent, non-Western'],
];

async function lastfmList() {
  const lastfm = createLastfmClient({ apiKey: process.env.LASTFM_API_KEY, username: process.env.LASTFM_USERNAME });
  return (await lastfm.getTopAlbums('overall', 30)).map(a => [a.artist.name, a.name, 'last.fm top 30']);
}

// The release group the app would link: the same search enrichment runs.
async function releaseGroupFor(data) {
  if (!data.verified) return { status: 'none', why: 'unverified (enrichment skips these)' };
  try {
    const rg = await findAlbumReleaseGroup(data.artist, data.title, { allowEp: (data.tracklist?.length ?? 0) < 7 });
    return rg ? { status: 'ok', id: rg.id } : { status: 'none', why: 'no confident release group' };
  } catch (error) {
    return { status: 'error', error: error.message };
  }
}

async function checkOne([artist, title, tag]) {
  const row = { artist, title, tag };
  try {
    const data = await prepareAlbum({ source: 'lastfm', artist, title });
    row.album = `${data.artist} / ${data.title}`;
    row.verified = data.verified;
    row.performers = data.performers || null;
    row.wikipedia = await collectAlbum({ artist: data.artist, title: data.title, deezerId: data.deezerId });
    const entry = row.wikipedia.entry;
    const lookup = entry?.musicbrainzId ? { status: 'ok', id: entry.musicbrainzId } : await releaseGroupFor(data);
    const mb = lookup.status === 'ok' ? await collectMusicbrainz(lookup.id) : lookup;
    row.musicbrainz = mb;
    const artistMbid = entry?.artistMbid ?? mb.artistMbid;
    row.artistInfo = artistMbid ? await collectArtist(artistMbid, { qid: entry?.artistQid, askMusicbrainz: true }) : null;
    if (data.performers) {
      const performer = await findPerformer(data.performers);
      row.performer = performer.status === 'ok' ? { ...(await collectArtist(performer.mbid, { askMusicbrainz: true })), lookup: performer } : performer;
    }
    row.facts = deriveFacts({
      wikipediaGenres: row.wikipedia.genres,
      musicbrainzGenres: mb.genres,
      otherGenres: entry?.genres.length ? entry.genres : await deezerGenres(data.deezerId),
      firstReleaseDate: mb.firstReleaseDate ?? entry?.released,
      artistOrigin: row.artistInfo?.origin,
      performers: data.performers,
    });
  } catch (error) {
    row.error = error.message;
  }
  return row;
}

function short(text, n = 70) {
  const t = String(text || '').replace(/\s+/g, ' ');
  return t.length > n ? `${t.slice(0, n - 1)}…` : t;
}

(async () => {
  const extra = extraFile
    ? fs.readFileSync(extraFile, 'utf8').split('\n').map(l => l.trim()).filter(Boolean).map(l => {
        const [a, t] = l.split(' - '); return [a.trim(), (t || '').trim(), 'your list'];
      })
    : [];
  const list = extra.length ? extra : [...(await lastfmList()), ...HARD];
  console.error(`Checking ${list.length} albums (MusicBrainz allows 1 request a second, so about 5–10 s each)…`);
  const rows = [];
  for (const [i, item] of list.entries()) {
    rows.push(await checkOne(item));
    process.stderr.write(`\r${i + 1}/${list.length}`);
  }
  fs.writeFileSync(outFile, JSON.stringify(rows, null, 2));

  const count = (pick) => {
    const c = { ok: 0, none: 0, error: 0 };
    for (const r of rows) { const s = pick(r); if (s) c[s] = (c[s] || 0) + 1; }
    return `${c.ok} ok, ${c.none} none, ${c.error} error`;
  };
  console.log('\n');
  for (const r of rows) {
    console.log(`${r.artist} / ${r.title}  [${r.tag}]`);
    if (r.error) { console.log(`   ! ERROR ${r.error}`); continue; }
    if (!r.verified) console.log('   ! unverified on Deezer');
    const mb = r.musicbrainz;
    console.log(`   MusicBrainz: ${mb.status}${mb.why ? ` (${mb.why})` : ''}${mb.error ? ` (${mb.error})` : ''}` +
      (mb.status === 'ok' ? `  links: ${Object.keys(mb.links).join(', ') || 'none'}; date ${mb.firstReleaseDate || '?'}` : ''));
    const w = r.wikipedia;
    const flag = w.matchedBy === 'search' ? '  <<< TITLE SEARCH: check this article' : '';
    console.log(`   Wikipedia:   ${w.status}${w.error ? ` (${w.error})` : ''}${w.rejected ? ` (rejected: ${w.rejected})` : ''}${w.status === 'ok' ? `  "${w.title}"${w.lang && w.lang !== 'en' ? ` [${w.lang}]` : ''} via ${w.matchedBy}${flag}` : ''}`);
    if (w.status === 'ok') {
      console.log(`      summary ${w.summary?.length ?? 0} chars, reception ${w.reception?.length ?? 0} chars${w.receptionHeading ? ` ("${w.receptionHeading}")` : ''}, ${w.ratings.length} ratings`);
      if (w.ratings.length) console.log(`      ratings: ${w.ratings.slice(0, 5).map(x => `${x.publication} ${x.score_text}${x.score_value === null ? '' : ` [${x.score_value}/${x.score_max}]`}${x.url ? ' ↗' : ''}`).join(' · ')}`);
      if (w.genres.length) console.log(`      infobox genres: ${w.genres.join(', ')}`);
    }
    if (mb.genres?.length) console.log(`      MusicBrainz genres: ${mb.genres.slice(0, 6).join(', ')}`);
    const e = w.entry;
    console.log(`   Wikidata:    ${e ? `${e.qid}  label ${e.label || '?'}; date ${e.released || '?'}; country ${e.country || '?'}` : 'no entry'}`);
    if (e?.discogsMasterId || mb.links?.discogsMasterId) console.log(`      Discogs master: ${mb.links?.discogsMasterId || e.discogsMasterId}`);
    const ai = r.artistInfo;
    if (ai) console.log(`   Artist:      ${ai.status}${ai.error ? ` (${ai.error})` : ''} ${ai.name || ''}  origin: ${ai.origin || '—'}${ai.originSource ? ` (${ai.originSource})` : ''}  summary: ${short(ai.summary, 50) || '—'}`);
    if (r.performers) console.log(`   Performer:   ${r.performer?.status} ${r.performer?.name || r.performers}  summary: ${short(r.performer?.summary, 50) || '—'}`);
    console.log(`   Chips: ${r.facts.genres.join(' · ') || '—'}   Scene: ${r.facts.scene || '—'}${r.facts.isClassical ? '   (classical)' : ''}`);
  }
  console.log('\nCoverage');
  console.log(`  MusicBrainz: ${count(r => r.musicbrainz?.status)}`);
  console.log(`  Wikipedia:   ${count(r => r.wikipedia?.status)}  (by title search: ${rows.filter(r => r.wikipedia?.matchedBy === 'search' && r.wikipedia.status === 'ok').length})`);
  console.log(`  Ratings box: ${rows.filter(r => r.wikipedia?.ratings?.length).length}   Reception: ${rows.filter(r => r.wikipedia?.reception).length}`);
  console.log(`  Artist:      ${count(r => r.artistInfo?.status)}`);
  console.log(`  Chips:       ${rows.filter(r => r.facts?.genres.length).length} of ${rows.length}`);
  console.log(`\nDetails: ${outFile}`);
})();
