// Run by hand, not by the demo: writes demo/links.json, the Spotify album each
// "Play on Spotify" button opens.
//
//   node demo/collect-links.js
//
// The links come from MusicBrainz, whose core data is public domain (CC0).
// Nothing comes from Spotify's API: its terms don't allow keeping what it
// returns. null means MusicBrainz has no link, so the button searches instead.
// About four seconds an album; a second run only asks for what's missing.
const fs = require('node:fs');
const path = require('node:path');
const { mbGet } = require('../lib/musicbrainz');
const { toKey } = require('../lib/normalize');

const LINKS = path.join(__dirname, 'links.json');
const PAGE = 100;
const MAX_PAGES = 4;
const PASSES = 3; // MusicBrainz is often busy

function spotifyIds(release) {
  return (release.relations || [])
    .filter(r => !r.ended)
    .map(r => r.url?.resource?.match(/^https?:\/\/open\.spotify\.com\/album\/([A-Za-z0-9]{22})\b/)?.[1])
    .filter(Boolean);
}

// The plain edition's link: the usual number of tracks first, then the album's
// own title with no note such as "deluxe", then the earliest.
function pickLink(releases, { title, tracks }) {
  const count = r => (r.media || []).reduce((n, m) => n + (m['track-count'] || 0), 0);
  const rank = r => [
    tracks && count(r) === tracks ? 0 : 1,
    toKey(r.title) === toKey(title) && !r.disambiguation ? 0 : 1,
    r.date || '9999',
  ];
  const linked = releases.filter(r => spotifyIds(r).length).map(r => ({ id: spotifyIds(r)[0], rank: rank(r) }));
  linked.sort((a, b) => a.rank[0] - b.rank[0] || a.rank[1] - b.rank[1] || a.rank[2].localeCompare(b.rank[2]));
  return linked[0]?.id ?? null;
}

async function findLink({ mbid, title, tracks }) {
  const releases = [];
  for (let page = 0; page < MAX_PAGES; page++) {
    const found = await mbGet('/release', {
      'release-group': mbid, status: 'official', inc: 'url-rels+media', limit: PAGE, offset: page * PAGE,
    });
    releases.push(...(found.releases || []));
    if (releases.length >= (found['release-count'] || 0)) break;
  }
  return pickLink(releases, { title, tracks });
}

async function main() {
  const { albums } = JSON.parse(fs.readFileSync(path.join(__dirname, 'facts.json'), 'utf8'));
  const links = fs.existsSync(LINKS) ? JSON.parse(fs.readFileSync(LINKS, 'utf8')) : {};
  const left = () => albums.filter(a => links[a.mbid] === undefined);
  for (let pass = 0; pass < PASSES && left().length; pass++) {
    for (const album of left()) {
      try {
        links[album.mbid] = await findLink({ mbid: album.mbid, title: album.title, tracks: album.tracklist?.length });
      } catch (error) {
        console.warn(`${album.title}: ${error.message}`);
        continue;
      }
      fs.writeFileSync(LINKS, `${JSON.stringify(links, null, 1)}\n`);
    }
  }
  const linked = albums.filter(a => links[a.mbid]).length;
  console.log(`${linked} of ${albums.length} albums have a link; ${left().length} not looked up.`);
}

if (require.main === module) main().catch(error => { console.error(error); process.exit(1); });

module.exports = { findLink, main, pickLink };
