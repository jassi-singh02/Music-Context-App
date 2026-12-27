// Years (D3): which source confirms an album's year, and the daily check for
// albums that have none.
const test = require('node:test');
const assert = require('node:assert/strict');
const { yearOf, confirmedYear, applyStoredYear, createAlbumYears, TO_CHECK_SQL } = require('../lib/album-years');

const quiet = { log() {}, error() {} };

test('a year is read from the start of a full, month or bare date', () => {
  assert.equal(yearOf('1991-11-04'), 1991);
  assert.equal(yearOf('1977-03'), 1977);
  assert.equal(yearOf('2005'), 2005);
  assert.equal(yearOf(null), null);
  assert.equal(yearOf(''), null);
  assert.equal(yearOf('19911'), null);
  assert.equal(yearOf('c. 1975'), null);
});

test('Wikipedia confirms first, MusicBrainz only when the article has no date', () => {
  assert.deepEqual(confirmedYear({ musicbrainzDate: '1965', wikipediaDate: '1966-08' }), { year: 1966, source: 'wikipedia' });
  assert.deepEqual(confirmedYear({ musicbrainzDate: '1990-04-19', wikipediaDate: null }), { year: 1990, source: 'musicbrainz' });
  assert.deepEqual(confirmedYear({ musicbrainzDate: '1995-06', wikipediaDate: '' }), { year: 1995, source: 'musicbrainz' });
  assert.deepEqual(confirmedYear({}), { year: null, source: null });
});

// A fake database: albums by id, writeups rows, and every UPDATE seen.
function fakeDb({ albums = {}, writeups = [], toCheck = [] } = {}) {
  const updates = [];
  return {
    albums,
    updates,
    async query(sql, params = []) {
      if (sql.includes('FROM album_writeups')) return { rows: writeups.filter(w => w.album_id === params[0]) };
      if (sql === TO_CHECK_SQL) { assert.deepEqual(params, [30]); return { rows: toCheck.map(id => ({ id: String(id) })) }; }
      if (sql.includes('SET year_checked_at')) {
        const a = albums[params[0]];
        if (a && !a.year_source) a.year_checked_at = 'now';
        return { rows: a ? [{ year: a.year }] : [] };
      }
      if (sql.startsWith('UPDATE albums SET year =')) {
        const [id, year, source] = params;
        updates.push({ id, year, source });
        const a = albums[id];
        // The same rule as the SQL: Wikipedia replaces anything, MusicBrainz never replaces Wikipedia.
        if (a && (source === 'wikipedia' || a.year_source !== 'wikipedia')) Object.assign(a, { year, year_source: source });
        return { rows: [] };
      }
      if (sql.startsWith('SELECT')) return { rows: albums[params[0]] ? [albums[params[0]]] : [] };
      throw new Error(`unexpected query: ${sql}`);
    },
  };
}

test('stored writeups set the year, Wikipedia over MusicBrainz, even over a MusicBrainz year already set', async () => {
  const db = fakeDb({
    albums: { 1: { id: 1, year: 1973, year_source: 'musicbrainz' } },
    writeups: [
      { album_id: 1, source: 'musicbrainz', facts: { firstReleaseDate: '1973-11' } },
      { album_id: 1, source: 'wikipedia', facts: { record: { released: '1974-02-08' } } },
    ],
  });
  assert.equal(await applyStoredYear(db, 1), 1974);
  assert.deepEqual(db.updates, [{ id: 1, year: 1974, source: 'wikipedia' }]);
  assert.equal(db.albums[1].year_source, 'wikipedia');
});

test('a MusicBrainz year never replaces a Wikipedia one', async () => {
  const db = fakeDb({ albums: { 14: { id: 14, year: 1966, year_source: 'wikipedia' } }, writeups: [{ album_id: 14, source: 'musicbrainz', facts: { firstReleaseDate: '1965' } }] });
  await applyStoredYear(db, 14);
  assert.equal(db.albums[14].year, 1966);
});

test('no stored date leaves the album alone', async () => {
  const db = fakeDb({ albums: { 2: { id: 2, year: null, year_source: null } }, writeups: [{ album_id: 2, source: 'musicbrainz', facts: {} }] });
  assert.equal(await applyStoredYear(db, 2), null);
  assert.deepEqual(db.updates, []);
});

test('a linked release group is asked for its date again', async () => {
  const db = fakeDb({ albums: { 3: { id: 3, musicbrainz_id: 'mb-3', verified: true, year: null, year_source: null } } });
  const asked = [];
  const years = createAlbumYears({ db, log: quiet, getReleaseGroup: async id => { asked.push(id); return { year: 1972 }; }, enrich: async () => assert.fail('no search') });
  assert.equal(await years.check(3), 1972);
  assert.deepEqual(asked, ['mb-3']);
  assert.equal(db.albums[3].year_source, 'musicbrainz');
});

test('with no release group, enrichment searches; a new link refetches the writeups', async () => {
  const db = fakeDb({ albums: { 4: { id: 4, musicbrainz_id: null, verified: true, year: null, year_source: null } } });
  const forced = [];
  const enrich = async (_db, id) => Object.assign(db.albums[id], { musicbrainz_id: 'mb-4', year: 1990, year_source: 'musicbrainz' });
  const writeups = { ensure: async (id, options) => { forced.push([id, options]); } };
  const years = createAlbumYears({ db, writeups, enrich, log: quiet });
  assert.equal(await years.check(4), 1990);
  assert.deepEqual(forced, [[4, { force: true }]]);
});

test('a search that finds nothing still takes the stored Wikipedia date, without refetching', async () => {
  const db = fakeDb({
    albums: { 5: { id: 5, musicbrainz_id: null, verified: true, year: null, year_source: null } },
    writeups: [{ album_id: 5, source: 'wikipedia', facts: { record: { released: '1990-04-19' } } }],
  });
  const writeups = { ensure: async () => assert.fail('nothing new was linked') };
  const years = createAlbumYears({ db, writeups, enrich: async () => {}, log: quiet });
  assert.equal(await years.check(5), 1990);
  assert.equal(db.albums[5].year_source, 'wikipedia');
});

test('a lookup that finds nothing is noted, so the daily check waits 30 days', async () => {
  const db = fakeDb({ albums: { 12: { id: 12, musicbrainz_id: null, verified: true, year: null, year_source: null } } });
  const years = createAlbumYears({ db, enrich: async () => {}, log: quiet });
  assert.equal(await years.check(12), null);
  assert.equal(db.albums[12].year_checked_at, 'now');
  assert.match(TO_CHECK_SQL, /a\.year_checked_at IS NULL OR a\.year_checked_at < now\(\) - make_interval\(days => \$1\)/);
});

test('a failed lookup is not noted, so it is tried the next night', async () => {
  const db = fakeDb({ albums: { 13: { id: 13, musicbrainz_id: null, verified: true, year: null, year_source: null } } });
  const years = createAlbumYears({ db, enrich: async () => { throw new Error('MusicBrainz busy'); }, log: quiet });
  await assert.rejects(years.check(13), /busy/);
  assert.equal(db.albums[13].year_checked_at, undefined);
});

test('unverified and already confirmed albums cost no lookups', async () => {
  const db = fakeDb({
    albums: {
      6: { id: 6, musicbrainz_id: null, verified: false, year: null, year_source: null },
      7: { id: 7, musicbrainz_id: 'mb-7', verified: true, year: 1967, year_source: 'musicbrainz' },
    },
  });
  const none = async () => assert.fail('no lookup');
  const years = createAlbumYears({ db, log: quiet, enrich: none, getReleaseGroup: none });
  assert.equal(await years.check(6), null);
  assert.equal(await years.check(7), 1967);
});

test('the daily run counts what it confirmed, and one failure does not stop the rest', async () => {
  const db = fakeDb({
    albums: {
      8: { id: 8, musicbrainz_id: 'mb-8', verified: true, year: null, year_source: null },
      9: { id: 9, musicbrainz_id: 'mb-9', verified: true, year: null, year_source: null },
      10: { id: 10, musicbrainz_id: 'mb-10', verified: true, year: null, year_source: null },
    },
    toCheck: [8, 9, 10],
  });
  const dates = { 'mb-8': { year: 1966 }, 'mb-10': { year: null } };
  const getReleaseGroup = async id => { if (id === 'mb-9') throw new Error('MusicBrainz busy'); return dates[id]; };
  const years = createAlbumYears({ db, log: quiet, getReleaseGroup });
  assert.deepEqual(await years.run(), { checked: 3, confirmed: 1, failed: 1 });
});

test('the daily check covers the Collection and rec cards still showing, verified and unconfirmed only', () => {
  assert.match(TO_CHECK_SQL, /s\.archived_at IS NULL/);
  assert.match(TO_CHECK_SQL, /r\.cleared_at IS NULL AND r\.feedback IN \('pending', 'saved'\)/);
  assert.match(TO_CHECK_SQL, /a\.verified AND a\.year_source IS NULL/);
});

test('a background check runs once per album in ten minutes', async () => {
  const db = fakeDb({ albums: { 11: { id: 11, musicbrainz_id: 'mb-11', verified: true, year: null, year_source: null } } });
  let asked = 0;
  const years = createAlbumYears({ db, log: quiet, getReleaseGroup: async () => { asked++; return { year: 2001 }; } });
  years.checkInBackground(11);
  years.checkInBackground(11);
  await new Promise(resolve => setImmediate(resolve));
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(asked, 1);
});
