// Which albums are on a shelf, in the shelf's order: the same rules the
// Collection page uses (shared/shelf-rules.mjs), run on the same albums
// (listCollection). Phase 3 (S3) syncs these lists to Spotify playlists.
//
// Shelf keys are stable: the built-in ids (queue, top, recent, rated,
// reviewed, stale, partial) and saved:<id>. Style shelves have no key: they
// change with your top styles, so they don't sync (parked Dec 25).
const path = require('path');
const { pathToFileURL } = require('url');
const { listCollection } = require('./collection');

const RULES_URL = pathToFileURL(path.join(__dirname, '..', '..', 'shared', 'shelf-rules.mjs')).href;

let rulesPromise = null;
// The shared module is ES; CommonJS loads it with import(), once.
function loadRules() {
  if (!rulesPromise) rulesPromise = import(RULES_URL);
  return rulesPromise;
}

// Every syncable shelf, in page order: [{ key, title, builtIn, available }].
// available is false for a scrobble shelf before the scrobble history is in.
function syncableShelves(rules, collection) {
  const saved = collection.savedShelves.map(rules.savedShelfRules);
  return rules.allShelves(collection.albums, saved)
    .filter(shelf => rules.isSyncableKey(shelf.id))
    .map(shelf => ({
      key: shelf.id,
      title: shelf.title,
      builtIn: !shelf.id.startsWith('saved:'),
      available: !shelf.needsScrobbles || collection.scrobblesReady,
    }));
}

// { key, title, albums } for one shelf, or null for an unknown or
// unsyncable key. A scrobble shelf before the history is in has no albums,
// as on the page.
function membershipFrom(rules, collection, key, now = new Date()) {
  if (!rules.isSyncableKey(key)) return null;
  const saved = collection.savedShelves.map(rules.savedShelfRules);
  const shelf = rules.shelfById(collection.albums, key, saved);
  if (!shelf) return null;
  const albums = shelf.needsScrobbles && !collection.scrobblesReady
    ? []
    : rules.shelfAlbums(shelf, collection.albums, now);
  return { key, title: shelf.title, albums };
}

function createShelfMembership({ db }) {
  async function albumsFor(key, { now = new Date() } = {}) {
    const [rules, collection] = await Promise.all([loadRules(), listCollection(db)]);
    return membershipFrom(rules, collection, key, now);
  }

  // Several shelves from one read of the Collection: { [key]: membership | null }.
  async function albumsForMany(keys, { now = new Date() } = {}) {
    const [rules, collection] = await Promise.all([loadRules(), listCollection(db)]);
    return Object.fromEntries(keys.map(key => [key, membershipFrom(rules, collection, key, now)]));
  }

  async function shelves() {
    const [rules, collection] = await Promise.all([loadRules(), listCollection(db)]);
    return syncableShelves(rules, collection);
  }

  return { albumsFor, albumsForMany, shelves };
}

module.exports = { createShelfMembership, membershipFrom, syncableShelves, loadRules };
