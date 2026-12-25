const test = require('node:test');
const assert = require('node:assert/strict');
const { collectCircle } = require('../lib/writeups/circle');
const { circleNeedsRun, CIRCLE_VERSION } = require('../lib/writeups');

const rel = (type, direction, mbid, name) => ({ type, direction, mbid, name });

// Shapes as MusicBrainz returns them (trimmed): Madvillain and its members.
const ARTISTS = {
  madvillain: { name: 'Madvillain', type: 'Group', relations: [
    rel('member of band', 'backward', 'madlib', 'Madlib'),
    rel('member of band', 'backward', 'doom', 'MF DOOM'),
  ] },
  madlib: { name: 'Madlib', type: 'Person', relations: [
    rel('is person', 'backward', 'otis', 'Otis Jackson Jr.'),
    rel('member of band', 'forward', 'jaylib', 'Jaylib'),
    rel('member of band', 'forward', 'madvillain', 'Madvillain'),
    rel('collaboration', 'forward', 'someone', 'Someone Else'),
  ] },
  otis: { name: 'Otis Jackson Jr.', type: 'Person', relations: [
    rel('is person', 'forward', 'madlib', 'Madlib'),
    rel('is person', 'forward', 'beat-konducta', 'Beat Konducta'),
    rel('voice actor', 'forward', 'quasimoto', 'Quasimoto'),
  ] },
  doom: { name: 'MF DOOM', type: 'Person', relations: [
    rel('is person', 'backward', 'dumile', 'Daniel Dumile'),
    rel('member of band', 'forward', 'madvillain', 'Madvillain'),
    rel('member of band', 'forward', 'jjdoom', 'JJ DOOM'),
    rel('named after artist', 'backward', 'mft', 'Metal Face Terrorists'),
  ] },
  dumile: { name: 'Daniel Dumile', type: 'Person', relations: [
    rel('is person', 'forward', 'doom', 'MF DOOM'),
    rel('is person', 'forward', 'geedorah', 'King Geedorah'),
    rel('is person', 'forward', 'viktor', 'Viktor Vaughn'),
  ] },
};

function fakeLookup(failing = new Set()) {
  const calls = [];
  const get = async mbid => {
    calls.push(mbid);
    if (failing.has(mbid) || !ARTISTS[mbid]) throw new Error(`lookup failed: ${mbid}`);
    return { id: mbid, ...ARTISTS[mbid] };
  };
  return { get, calls };
}

test('a band: itself, its members, their bands, aliases and characters, each once', async () => {
  const { get, calls } = fakeLookup();
  const { names: circle, complete } = await collectCircle('madvillain', get);
  assert.equal(complete, true);
  assert.deepEqual(circle[0], { mbid: 'madvillain', name: 'Madvillain', role: 'self' });
  const byName = Object.fromEntries(circle.map(c => [c.name, c.role]));
  assert.deepEqual(byName, {
    Madvillain: 'self', Madlib: 'member', 'MF DOOM': 'member', Jaylib: 'group', 'JJ DOOM': 'group',
    'Otis Jackson Jr.': 'alias', 'Beat Konducta': 'alias', Quasimoto: 'alias',
    'Daniel Dumile': 'alias', 'King Geedorah': 'alias', 'Viktor Vaughn': 'alias',
  });
  assert.equal(circle.filter(c => c.name === 'Madvillain').length, 1);
  assert.ok(!byName['Someone Else'] && !byName['Metal Face Terrorists'], 'collaborations and tributes are not names');
  assert.deepEqual(calls, ['madvillain', 'madlib', 'otis', 'doom', 'dumile']);
});

test('a person: their bands and other names, no extra lookup for themselves', async () => {
  const { get, calls } = fakeLookup();
  const { names: circle } = await collectCircle('doom', get);
  assert.deepEqual(circle.map(c => c.name), ['MF DOOM', 'Madvillain', 'JJ DOOM', 'Daniel Dumile', 'King Geedorah', 'Viktor Vaughn']);
  assert.equal(circle[0].role, 'self');
  assert.deepEqual(calls, ['doom', 'dumile']);
});

test('a member whose lookup fails still counts by name; the rest carry on', async () => {
  const { get } = fakeLookup(new Set(['madlib', 'dumile']));
  const { names, complete } = await collectCircle('madvillain', get);
  assert.deepEqual(names.map(c => c.name), ['Madvillain', 'Madlib', 'MF DOOM', 'JJ DOOM', 'Daniel Dumile']);
  assert.equal(complete, false);
});

test('the artist\'s own lookup failing throws (so it is tried again later)', async () => {
  const { get } = fakeLookup(new Set(['madvillain']));
  await assert.rejects(collectCircle('madvillain', get), /lookup failed/);
});

test('an artist with no links is just itself', async () => {
  const result = await collectCircle('solo', async () => ({ id: 'solo', name: 'Solo', type: 'Person', relations: [] }));
  assert.deepEqual(result, { names: [{ mbid: 'solo', name: 'Solo', role: 'self' }], complete: true });
});

test('a member with dozens of side bands doesn\'t crowd out the next member\'s names', async () => {
  const sideBands = Array.from({ length: 200 }, (_, i) => rel('member of band', 'forward', `band-${i}`, `Band ${i}`));
  const artists = {
    duo: { name: 'Duo', type: 'Group', relations: [rel('member of band', 'backward', 'busy', 'Busy'), rel('member of band', 'backward', 'quiet', 'Quiet')] },
    busy: { name: 'Busy', type: 'Person', relations: sideBands },
    quiet: { name: 'Quiet', type: 'Person', relations: [] },
  };
  const { names } = await collectCircle('duo', async id => ({ id, ...artists[id] }));
  assert.deepEqual(names.slice(0, 3).map(c => [c.name, c.role]), [['Duo', 'self'], ['Busy', 'member'], ['Quiet', 'member']]);
  assert.equal(names.length, 150);
});

test('names are gathered once per collector version, only for artists found', () => {
  assert.equal(circleNeedsRun({ status: 'ok', circle_version: 0 }), true);
  assert.equal(circleNeedsRun({ status: 'ok', circle_version: CIRCLE_VERSION }), false);
  assert.equal(circleNeedsRun({ status: 'error', circle_version: 0 }), false);
  assert.equal(circleNeedsRun(undefined), false);
});
