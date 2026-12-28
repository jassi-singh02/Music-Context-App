// Run by hand on my own machine, not by the demo: turns Claude's answers
// (demo/answers.json, from make-examples.js) into demo/recs.json. Free: it calls
// only MusicBrainz, many albums per request, and the Cover Art Archive.
//
//   node demo/match-examples.js
//
// Every card must be a real album with a cover. Left out: albums it can't find,
// albums already on the demo's shelf, and reasons with a mistake in them.
// Lookups are kept in answers.json, so running it again only does what's missing.
const fs = require('node:fs');
const path = require('node:path');
const musicbrainz = require('../lib/musicbrainz');
const { stripEdition, toKey } = require('../lib/normalize');
const { keyOf } = require('../lib/recs');
const story = require('./story');

const ANSWERS = path.join(__dirname, 'answers.json');
const RECS = path.join(__dirname, 'recs.json');
const PER_REQUEST = 15;
const COVERS_AT_ONCE = 5;
const SHOWN = 5; // cards the page shows at once; the rest replace dismissed ones
// Claude thinking aloud about the pick instead of giving the reason.
const SECOND_THOUGHTS = /^(wait|hmm|not |actually|sorry|not a repeat|not needed|skip)|\b(not needed|repeat artist|repeat of|(one|only|allowed) [\w ]{0,20}pick|pick (here|from)|already recommended|as requested|instead of repeating|reconsider|skipped|in favou?r of|not valid|not used|is excluded|one-album|so it is not|is an ep|is a compilation|you rated)\b/i;
const SHORTEST_REASON = 40;

// Wrong facts I found by reading: [the album recommended from, the one recommended].
const MISTAKES = new Set([
  ['Begin', 'Present Tense'], ['Just For A Day', 'Shot Forth Self Living'], ['My Aim Is True', 'Argybargy'],
  ['My Aim Is True', 'Repeat When Necessary'], ['On Fire', 'Painful'], ['Slanted & Enchanted', 'Starlite Walker'],
  ['Madvillainy', 'Pray for Haiti'], ['I\'m Wide Awake, It\'s Morning', 'Post-War'], ['Melophobia', '180'],
  ['The ArchAndroid', 'Speakerboxxx/The Love Below'], ['Mezzanine', 'Metal Box'], ['Inbox', 'Blue Bell Knoll'],
  ['На перекрёстках весны', 'Жанна'], ['На перекрёстках весны', 'Ты и я'],
].map(([from, title]) => `${toKey(from)}\t${toKey(title)}`));

const chunks = (list, size) => Array.from({ length: Math.ceil(list.length / size) }, (_, i) => list.slice(i * size, (i + 1) * size));
const titleKey = title => toKey(stripEdition(title)).replace(/^the /, '').replace(/ /g, '');
const JOINERS = new Set(['and', 'with', 'the', 'feat', 'featuring', 'x']);
const artistKey = name => [...new Set(toKey(name).split(' ').filter(word => !JOINERS.has(word)))].sort().join(' ') || toKey(name);

async function patiently(lookup) {
  for (let attempt = 1; ; attempt++) {
    try {
      return await lookup();
    } catch (error) {
      if (attempt >= 5) throw error;
      await new Promise(resolve => setTimeout(resolve, 5000));
    }
  }
}

// Bill Evans is on albums by the Bill Evans Trio: one name's words all in the other's.
function sharesArtist(a, b) {
  const [few, many] = [artistKey(a).split(' '), artistKey(b).split(' ')].sort((x, y) => x.length - y.length);
  return few.every(word => many.includes(word));
}

// The release group that is this album: same title, same artist, an Album before an EP, the earliest first.
function pick(groups, rec) {
  const credit = rg => (rg['artist-credit'] || []).map(c => c.name).join(' ');
  return groups
    .filter(rg => ['Album', 'EP'].includes(rg['primary-type']) && titleKey(rg.title) === titleKey(rec.title) && sharesArtist(credit(rg), rec.artist))
    .sort((a, b) => (artistKey(credit(a)) !== artistKey(rec.artist)) - (artistKey(credit(b)) !== artistKey(rec.artist))
      || (a['primary-type'] === 'EP') - (b['primary-type'] === 'EP')
      || String(a['first-release-date'] || '9999').localeCompare(String(b['first-release-date'] || '9999')))[0];
}

async function findAlbums(recs, matches, save) {
  for (const group of chunks(recs, PER_REQUEST)) {
    const query = group.map(r => `(releasegroup:${musicbrainz.quote(stripEdition(r.title))} AND artist:${musicbrainz.quote(r.artist)})`).join(' OR ');
    const data = await patiently(() => musicbrainz.mbGet('/release-group/', { query, limit: '100' }));
    for (const rec of group) {
      const rg = pick(data['release-groups'] || [], rec);
      matches[keyOf(rec.artist, rec.title)] = rg
        ? { mbid: rg.id, year: Number(String(rg['first-release-date'] || '').slice(0, 4)) || null, artistMbid: rg['artist-credit'][0].artist.id }
        : null;
    }
    save();
  }
}

async function findCountries(matches, save) {
  const missing = Object.values(matches).filter(m => m && m.country === undefined);
  for (const ids of chunks([...new Set(missing.map(m => m.artistMbid))], 50)) {
    const data = await patiently(() => musicbrainz.mbGet('/artist/', { query: ids.map(id => `arid:${id}`).join(' OR '), limit: '100' }));
    const byId = new Map((data.artists || []).map(a => [a.id, a.country ?? null]));
    for (const m of missing) if (ids.includes(m.artistMbid)) m.country = byId.get(m.artistMbid) ?? null;
    save();
  }
}

// The archive answers a cover's address with a redirect when it has one, 404 when it doesn't.
async function findCovers(matches, save) {
  const missing = Object.values(matches).filter(m => m && m.cover === undefined);
  await Promise.all(Array.from({ length: COVERS_AT_ONCE }, async () => {
    for (let m = missing.shift(); m; m = missing.shift()) {
      const { status } = await patiently(() => fetch(`https://coverartarchive.org/release-group/${m.mbid}/front-500`, { method: 'HEAD', redirect: 'manual', signal: AbortSignal.timeout(15_000) }));
      if (status < 400 || status === 404) m.cover = status < 400;
    }
  }));
  save();
}

// "This 1966 album" about a record from 1957: the reason can't be trusted.
function wrongYear(reason, year, seedYear) {
  const claims = [...reason.matchAll(/\b(?:this|a|an|the|his|her|their|its)\s+(?:\w+\s+)?((?:19|20)\d\d)\s+(?:\w+\s+)?(?:album|record|debut|release|session|set|lp)\b|^(?:released|recorded|made) in ((?:19|20)\d\d)\b/gi)];
  if (year === null) return false;
  if (claims.some(c => Math.abs(Number(c[1] ?? c[2]) - year) > 2)) return true;
  // "The follow-up" to an album it came before, or "the previous one" from after it.
  return Boolean(seedYear) && ((/\b(follow-?up|follows|successor|next album)\b/i.test(reason) && year < seedYear)
    || (/\b(predecessor|previous|preceding|earlier)\b/i.test(reason) && year > seedYear));
}

async function main() {
  const answers = JSON.parse(fs.readFileSync(ANSWERS, 'utf8'));
  const matches = answers.matches ??= {};
  const save = () => fs.writeFileSync(ANSWERS, `${JSON.stringify(answers, null, 1)}\n`);
  const all = [...Object.values(answers.albums).flat(), ...answers.inbox].flatMap(s => s.recs);
  const unknown = new Map(all.map(r => [keyOf(r.artist, r.title), r]).filter(([key]) => matches[key] === undefined));
  await findAlbums([...unknown.values()], matches, save);
  await findCountries(matches, save);
  await findCovers(matches, save);

  const { shelf, others } = require('./albums.json');
  const seeds = new Map(require('./facts.json').albums.map(a => [a.mbid, a]));
  const played = new Set(story.PILE.map(([title]) => titleKey(title)));
  const shelved = new Set(shelf.map(a => a.mbid).concat(others.filter(a => played.has(titleKey(a.title))).map(a => a.mbid)));
  const left = { 'not found': 0, 'no cover': 0, 'already on the shelf or played a lot': 0, 'second thoughts': 0, 'wrong year': 0, repeated: 0 };

  function finished(sets, seed) {
    const seen = new Set();
    return sets.map(set => ({ ...set, recs: set.recs.flatMap(rec => {
      const m = matches[keyOf(rec.artist, rec.title)];
      const why = !m ? 'not found' : !m.cover ? 'no cover' : shelved.has(m.mbid) ? 'already on the shelf or played a lot'
        : rec.reason.length < SHORTEST_REASON || SECOND_THOUGHTS.test(rec.reason) ? 'second thoughts' : MISTAKES.has(`${toKey(seed.title)}\t${toKey(rec.title)}`) || wrongYear(rec.reason, m.year, seed.year) ? 'wrong year' : seen.has(m.mbid) ? 'repeated' : null;
      if (why) { left[why]++; return []; }
      seen.add(m.mbid);
      return [{ ...rec, mbid: m.mbid, year: m.year, country: m.country }];
    }) })).filter(set => set.recs.length);
  }

  // An album's usable picks, shared out so both its sets are a good size. "The
  // seed" is the prompt's word for the album, so those picks go last, as spares.
  function twoSets(sets) {
    const saysSeed = rec => /\bseed\b/i.test(rec.reason);
    const pool = sets.flatMap(set => set.recs);
    const cards = [...pool.filter(rec => !saysSeed(rec)), ...pool.filter(saysSeed)];
    const first = Math.max(Math.ceil(cards.length / 2), Math.min(SHOWN, cards.length - 3));
    if (cards.length < 2 * SHOWN) return [cards.slice(0, first), cards.slice(first)];
    const spares = cards.slice(2 * SHOWN);
    return [0, 1].map(n => [...cards.slice(n * SHOWN, (n + 1) * SHOWN), ...spares.filter((_, i) => i % 2 === n)]);
  }

  const recs = {
    albums: Object.fromEntries(Object.entries(answers.albums).map(([mbid, sets]) => [mbid, twoSets(finished(sets, seeds.get(mbid)))])),
    inbox: finished(answers.inbox, { title: 'Inbox', year: null }),
  };
  fs.writeFileSync(RECS, `${JSON.stringify(recs, null, 1)}\n`);
  const sizes = Object.values(recs.albums).flat().map(s => s.length);
  console.log(`${all.length} recommendations, ${sizes.reduce((a, b) => a + b, 0) + recs.inbox.reduce((n, b) => n + b.recs.length, 0)} kept. Left out:`, left);
  console.log(`Album sets: ${sizes.length}, smallest ${Math.min(...sizes)}, under five: ${sizes.filter(n => n < 5).length}. Inbox: ${recs.inbox.map(b => b.recs.length)}`);
}

main().catch(error => { console.error(error); process.exit(1); });
