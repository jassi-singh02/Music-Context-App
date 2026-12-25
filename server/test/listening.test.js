const test = require('node:test');
const assert = require('node:assert/strict');
const { computeListening, validZone } = require('../lib/listening');

const NY = 'America/New_York';
// Times in UTC; New York is UTC-4 in summer, UTC-5 in winter.
const ROWS = [
  { played_at: '2019-08-05T04:18:00Z', track: 'Accordion' }, // Mon Aug 5, 12:18 AM in New York
  { played_at: '2020-05-09T03:36:00Z', track: 'Raid (feat. MED)' }, // Fri May 8, 11:36 PM
  { played_at: '2020-05-09T03:40:00Z', track: 'Raid' }, // same track, same sitting
  { played_at: '2020-05-09T03:45:00Z', track: 'Curls' },
  { played_at: '2020-05-09T04:10:00Z', track: 'Figaro' }, // 25 min later: still the same sitting
  { played_at: '2020-05-09T05:00:00Z', track: 'Bistro' }, // 50 min later: a new sitting
];

test('listening: totals, distinct local days, first and last plays', () => {
  const l = computeListening(ROWS, { tz: NY, trackCount: 5, now: new Date('2020-07-01T00:00:00Z') });
  assert.equal(l.total, 6);
  assert.equal(l.days, 3); // Aug 5 2019; May 8 and May 9 2020 in New York
  assert.equal(l.firstPlayedAt.toISOString(), '2019-08-05T04:18:00.000Z');
  assert.equal(l.lastPlayedAt.toISOString(), '2020-05-09T05:00:00.000Z');
  assert.deepEqual(l.years, [{ year: 2019, plays: 1 }, { year: 2020, plays: 5 }]);
});

test('listening: every month from the first play to now, empty months included', () => {
  const l = computeListening(ROWS, { tz: NY, now: new Date('2020-07-01T12:00:00Z') });
  assert.equal(l.months.length, 12); // Aug 2019 … Jul 2020
  assert.deepEqual(l.months[0], { month: '2019-08', plays: 1 });
  assert.deepEqual(l.months.find(m => m.month === '2020-05'), { month: '2020-05', plays: 5 });
  assert.equal(l.months.at(-1).month, '2020-07');
});

test('listening: hours and weekdays in the browser’s time zone, the week starting Monday', () => {
  const l = computeListening(ROWS, { tz: NY, now: new Date('2020-07-01T00:00:00Z') });
  assert.equal(l.hours[0], 2); // 12:18 AM and 12:10 AM
  assert.equal(l.hours[23], 3);
  assert.equal(l.hours[1], 1);
  assert.deepEqual(l.weekdays, [1, 0, 0, 0, 3, 2, 0]); // Mon 1, Fri 3, Sat 2
});

test('listening: the longest gap counts calendar days between plays', () => {
  const l = computeListening(ROWS, { tz: NY, now: new Date('2020-07-01T00:00:00Z') });
  assert.equal(l.gap.days, 277); // Aug 5 2019 → May 8 2020
  assert.equal(l.gap.from.toISOString(), '2019-08-05T04:18:00.000Z');
});

test('listening: sittings are plays under 30 minutes apart, counted by distinct track', () => {
  const l = computeListening(ROWS, { tz: NY, trackCount: 5, now: new Date('2020-07-01T00:00:00Z') });
  assert.equal(l.sittings.total, 3);
  assert.equal(l.sittings.single, 2);
  assert.equal(l.sittings.whole, 0); // 3 of 5 tracks is under 80%
  assert.deepEqual(l.sittings.longest, { startedAt: new Date('2020-05-09T03:36:00Z'), tracks: 3, plays: 4 });
  assert.equal(l.sittings.recent.length, 3);
});

test('listening: a sitting covering 80% of the tracklist plays the album', () => {
  const rows = ['A', 'B', 'C', 'D'].map((track, i) => ({ played_at: new Date(Date.UTC(2024, 0, 1, 20, i * 4)).toISOString(), track }));
  assert.equal(computeListening(rows, { trackCount: 5 }).sittings.whole, 1);
});

test('listening: nothing scrobbled gives empty charts; an unknown time zone reads as UTC', () => {
  const l = computeListening([], { tz: 'Not/AZone' });
  assert.equal(l.timeZone, 'UTC');
  assert.equal(l.total, 0);
  assert.deepEqual(l.months, []);
  assert.equal(l.gap, null);
  assert.equal(l.sittings.longest, null);
  assert.equal(validZone('America/New_York'), 'America/New_York');
  assert.equal(validZone(42), 'UTC');
});
