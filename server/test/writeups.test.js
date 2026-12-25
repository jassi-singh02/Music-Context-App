const test = require('node:test');
const assert = require('node:assert/strict');
const { albumInfobox, artistOrigin, musicRatings, sectionText, receptionSection, toPlain, shortPlace } = require('../lib/writeups/wikitext');
const { normalizeGenre, dropContained, genreChain, deriveFacts, decadeOf, buildScene } = require('../lib/writeups/derive');
const { cleanNotes } = require('../lib/writeups/discogs');
const { linksFrom, genresFrom } = require('../lib/musicbrainz');
const { lastfmUrl, needsRun, artistNeedsRun, WRITEUPS_VERSION } = require('../lib/writeups');
const { wikipediaSitelinks, pickForeign } = require('../lib/writeups/languages');
const { articleUrl } = require('../lib/writeups/wikipedia');
const { cleanExtract } = require('../lib/writeups/wikipedia');
const { articleMatches } = require('../lib/writeups/collect');

const ALBUM_PAGE = `{{Short description|1998 album}}
{{Infobox album
| name       = Mezzanine
| type       = studio
| artist     = [[Massive Attack]]
| released   = {{Start date|1998|4|20|df=y}}
| genre      = {{hlist|[[Trip hop]]|[[electronica]]<ref name="x">{{cite web|url=https://example.com}}</ref>}}
| producer   = Massive Attack
}}
'''''Mezzanine''''' is the third album.
== Critical reception ==
{{Music ratings
| rev1 = [[AllMusic]]
| rev1Score = {{Rating|5|5}}<ref>{{cite web |url=https://www.allmusic.com/album/mezzanine |title=Mezzanine}}</ref>
| rev2 = ''[[Entertainment Weekly]]''
| rev2score = A−<ref name="ew"/>
| rev3 = [[Pitchfork (website)|Pitchfork]]
| rev3score = 9.6/10
| MC = 76/100
}}`;

test('album infobox: name, artist, type, genres in order without refs', () => {
  const box = albumInfobox(ALBUM_PAGE);
  assert.equal(box.name, 'Mezzanine');
  assert.equal(box.artist, 'Massive Attack');
  assert.equal(box.type, 'studio');
  assert.deepEqual(box.genres, ['Trip hop', 'electronica']);
  assert.deepEqual(box.artistLinks, ['Massive Attack']);
  assert.deepEqual(albumInfobox('{{Infobox album\n| name = Another Green World\n| artist = [[Brian Eno|Eno]]\n}}').artistLinks, ['Brian Eno']);
  assert.equal(albumInfobox('{{Infobox musical artist|name=X}}'), null);
});

test('music ratings: aggregates first, numbered pairs in order, Rating template, letter grades, review links', () => {
  const ratings = musicRatings(ALBUM_PAGE);
  assert.deepEqual(ratings.map(r => r.publication), ['Metacritic', 'AllMusic', 'Entertainment Weekly', 'Pitchfork']);
  assert.deepEqual(ratings[1], { publication: 'AllMusic', score_text: '5/5', score_value: 5, score_max: 5, url: 'https://www.allmusic.com/album/mezzanine' });
  assert.equal(ratings[2].score_text, 'A−');
  assert.equal(ratings[2].score_value, null);
  assert.equal(ratings[3].score_value, 9.6);
  assert.equal(ratings[3].score_max, 10);
  assert.deepEqual(musicRatings('no box here'), []);
});

test('artist origin: first place, first two parts, links and flags stripped', () => {
  assert.equal(artistOrigin('{{Infobox musical artist\n| origin = [[Athens, Georgia]], U.S.\n}}'), 'Athens, Georgia');
  assert.equal(artistOrigin('{{Infobox musical artist\n| origin = {{flagicon|UK}} [[Bristol]], England<br />London, England\n}}'), 'Bristol, England');
  assert.equal(artistOrigin('{{Infobox musical artist\n| birth_place = [[Toronto]], Ontario, Canada\n| origin = Montreal\n}}', { isPerson: true }), 'Toronto, Ontario');
  assert.equal(artistOrigin('{{Infobox musical artist\n| origin = {{ubl|[[Dublin]], Ireland|London}}\n}}'), 'Dublin, Ireland');
  assert.equal(artistOrigin('no infobox'), null);
  assert.equal(shortPlace(''), null);
});

test('Christgau grades and pronunciation leftovers', () => {
  assert.equal(toPlain('{{Rating-Christgau|hm3}}'), '★★★ (honorable mention)');
  assert.equal(toPlain('{{Rating-Christgau|A-}}'), 'A-');
  assert.equal(cleanExtract('Tyler Okonma (; born March 6, 1991) is a rapper ().'), 'Tyler Okonma (born March 6, 1991) is a rapper.');
});

test('linked articles must match the album title: a reissue page is rejected', () => {
  const page = (title, name) => ({ title, wikitext: `{{Infobox album\n| name = ${name}\n| artist = [[Pavement (band)|Pavement]]\n}}` });
  assert.equal(articleMatches(page("Crooked Rain, Crooked Rain: LA's Desert Origins", "Crooked Rain, Crooked Rain: L.A.'s Desert Origins"), ['Crooked Rain, Crooked Rain']), false);
  assert.equal(articleMatches(page('Igor (album)', 'Igor'), ['IGOR']), true);
  const tired = { title: 'The Tired Sounds Of', wikitext: '{{Infobox album\n| name = The Tired Sounds Of\n| artist = [[Stars of the Lid]]\n}}' };
  assert.equal(articleMatches(tired, ['The Tired Sounds of Stars of the Lid']), true);
  assert.equal(articleMatches(page('Selected Ambient Works 85–92', 'Selected Ambient Works 85–92'), ['Selected Ambient Works 85-92']), true);
});

test('toPlain renders links, lists and drops templates it does not know', () => {
  assert.equal(toPlain("[[Hip hop music|Hip hop]] and ''italic''"), 'Hip hop and italic');
  assert.equal(toPlain('{{nowrap|A−}}'), 'A−');
  assert.equal(toPlain('x{{citation needed|date=May 2020}}'), 'x');
});

test('reception: first matching heading; section HTML to paragraphs without footnotes or tables', () => {
  assert.deepEqual(receptionSection([{ line: 'Background', index: '1' }, { line: 'Critical <i>reception</i>', index: '4' }]), { index: '4', line: 'Critical reception' });
  assert.equal(receptionSection([{ line: 'Legacy', index: '1' }]), null);
  const html = '<div><h2>Reception<span class="mw-editsection"><span>[</span>edit<span>]</span></span></h2>'
    + '<table class="wikitable"><tr><td>AllMusic</td></tr></table>'
    + '<p>Critics praised it.<sup class="reference">[1]</sup> Some found it cold.<sup>[citation needed]</sup></p>'
    + '<p>It sold &amp; charted.</p></div>';
  assert.equal(sectionText(html), 'Critics praised it. Some found it cold.\n\nIt sold & charted.');
  const long = Array.from({ length: 5 }, (_, i) => `<p>${String(i).repeat(1500)}</p>`).join('');
  const capped = sectionText(long, 4000);
  assert.equal(capped.split('\n\n').length, 2);
});

test('normalizeGenre hyphenates prefixes and lowercases', () => {
  assert.equal(normalizeGenre('Post Rock'), 'post-rock');
  assert.equal(normalizeGenre('trip–hop'), 'trip-hop');
  assert.equal(normalizeGenre('Underground Hip Hop'), 'underground hip-hop');
  assert.equal(normalizeGenre('Dream  Pop'), 'dream pop');
  assert.equal(normalizeGenre(''), null);
});

test('dropContained removes whole-word genres inside others, keeps prefixes of longer words', () => {
  assert.deepEqual(dropContained(['rock', 'alternative rock', 'rockabilly']), ['alternative rock', 'rockabilly']);
  assert.deepEqual(dropContained(['pop', 'dream pop', 'shoegaze']), ['dream pop', 'shoegaze']);
  assert.deepEqual(dropContained(['rock', 'post-rock']), ['post-rock']);
});

test('genre chain: first source with genres wins, own order, drop then cap at 3', () => {
  assert.deepEqual(genreChain({ wikipedia: ['Rock', 'Alternative rock', 'Grunge', 'Noise pop', 'Indie'], musicbrainz: ['punk'] }).genres,
    ['alternative rock', 'grunge', 'noise pop']);
  assert.deepEqual(genreChain({ wikipedia: [], musicbrainz: ['trip hop', 'electronic'] }).genres, ['trip-hop', 'electronic']);
  assert.deepEqual(genreChain({}).genres, []);
});

test('scene from facts; classical gets none', () => {
  assert.equal(decadeOf('1998-04-17'), '1990s');
  assert.equal(decadeOf(null), null);
  assert.equal(buildScene({ origin: 'Bristol, England', firstReleaseDate: '1998', topStyle: 'trip-hop' }), 'Bristol, England · 1990s · trip-hop');
  assert.equal(buildScene({ topStyle: 'trip-hop' }), 'trip-hop');
  assert.equal(buildScene({}), null);
  const classical = deriveFacts({ wikipediaGenres: ['Classical', 'Baroque'], firstReleaseDate: '1956', artistOrigin: 'Eisenach' });
  assert.equal(classical.isClassical, true);
  assert.equal(classical.scene, null);
  assert.equal(deriveFacts({ musicbrainzGenres: ['jazz'], performers: 'Glenn Gould' }).isClassical, true);
});

test('Discogs notes lose their markup', () => {
  assert.equal(cleanNotes('Recorded by [a=Kevin Shields] at [l=Creation]. [url=https://x.y]Liner[/url] [b]notes[/b] [r123]'),
    'Recorded by Kevin Shields at Creation. Liner notes');
  assert.equal(cleanNotes(''), null);
});

test('MusicBrainz links by type, RYM by host; genres by votes', () => {
  const links = linksFrom([
    { type: 'wikidata', url: { resource: 'https://www.wikidata.org/wiki/Q202996' } },
    { type: 'discogs', url: { resource: 'https://www.discogs.com/master/21491' } },
    { type: 'allmusic', url: { resource: 'https://www.allmusic.com/album/mw0000024289' } },
    { type: 'other databases', url: { resource: 'https://rateyourmusic.com/release/album/radiohead/ok_computer/' } },
    { type: 'other databases', url: { resource: 'https://www.progarchives.com/album.asp?id=1' } },
    { type: 'allmusic', url: { resource: 'javascript:alert(1)' } },
  ]);
  assert.deepEqual(links, {
    wikidata: 'Q202996', discogsMasterId: '21491',
    allmusic: 'https://www.allmusic.com/album/mw0000024289',
    rym: 'https://rateyourmusic.com/release/album/radiohead/ok_computer/',
  });
  assert.deepEqual(genresFrom([{ name: 'rock', count: 2 }, { name: 'art rock', count: 5 }, { name: 'x', count: 0 }]), ['art rock', 'rock']);
});

test('Last.fm album links use + for spaces', () => {
  assert.equal(lastfmUrl('My Bloody Valentine', 'Loveless'), 'https://www.last.fm/music/My+Bloody+Valentine/Loveless');
});

test('what gets fetched again: missing, error, or none from an older matcher; never ok', () => {
  assert.equal(needsRun(undefined), true);
  assert.equal(needsRun({ status: 'error', facts: {} }), true);
  assert.equal(needsRun({ status: 'none', facts: {} }), true); // before versions existed
  assert.equal(needsRun({ status: 'none', facts: { version: WRITEUPS_VERSION } }), false);
  assert.equal(needsRun({ status: 'ok', facts: {} }), false);
});

test('artists without a summary are checked again when the matcher improves', () => {
  assert.equal(artistNeedsRun(undefined), true);
  assert.equal(artistNeedsRun({ status: 'error' }), true);
  assert.equal(artistNeedsRun({ status: 'ok', summary: null, checked_version: 1 }), true);
  assert.equal(artistNeedsRun({ status: 'ok', summary: null, checked_version: WRITEUPS_VERSION }), false);
  assert.equal(artistNeedsRun({ status: 'ok', summary: 'A band.', checked_version: 1 }), false);
});

test('Wikidata sitelinks keep language Wikipedias only', () => {
  assert.deepEqual(wikipediaSitelinks({
    enwiki: { title: 'A' }, jawiki: { title: 'B' }, zh_yuewiki: { title: 'C' },
    commonswiki: { title: 'D' }, jawikiquote: { title: 'E' }, specieswiki: { title: 'F' },
  }), { en: 'A', ja: 'B', 'zh-yue': 'C' });
});

test('another language: the artist country first, then the biggest Wikipedias', () => {
  const links = { fr: 'Fr', ja: 'Ja', ru: 'Ru' };
  assert.deepEqual(pickForeign(links, 'JP'), { lang: 'ja', title: 'Ja' });
  assert.deepEqual(pickForeign(links, 'BR'), { lang: 'fr', title: 'Fr' }); // no pt article
  assert.deepEqual(pickForeign(links, null), { lang: 'fr', title: 'Fr' });
  assert.deepEqual(pickForeign({ xh: 'Xh' }, 'ZA'), { lang: 'xh', title: 'Xh' });
  assert.equal(pickForeign({ en: 'En' }, 'US'), null);
  assert.equal(pickForeign({}, 'JP'), null);
});

test('Wikipedia language codes are checked before they go into a URL', () => {
  assert.equal(articleUrl('ひこうき雲', 'ja'), `https://ja.wikipedia.org/wiki/${encodeURIComponent('ひこうき雲')}`);
  assert.throws(() => articleUrl('X', 'evil.com/'), /Invalid Wikipedia language/);
});

// ---------- The record: infobox facts, chart peaks, certifications ----------
const { albumRecord, albumCharts, certifications, findTemplates } = require('../lib/writeups/wikitext');

const RECORD_PAGE = `{{Infobox album
| name     = Madvillainy
| recorded = 2002–2004
| studio   = {{plainlist|
* Bionic ([[Los Angeles, California]])
* The Bomb Shelter ([[Glendale, California]])
}}
| producer = {{hlist|[[MF Doom]]|[[Madlib]]}}
}}
== Charts ==
=== Album ===
{| class="wikitable"
|+ Original release
! Chart (2004) !! Peak
|-
! scope="row"| US ''[[Billboard 200|Billboard]]'' 200<ref>{{cite web|url=https://example.com}}</ref>
| 179
|-
! scope="row"| US Top R&B/Hip-Hop Albums
| 80
|}
{| class="wikitable"
|+ Later entries
{{Album chart|UK2|58|artist=Madvillain|rowheader=true}}
{{Album chart|Billboard200|73|artist=Madvillain|rowheader=true}}
{{album chart|BillboardRandBHipHop|12}}
|}
=== Year-end charts ===
{| class="wikitable"
|-
! scope="row"| UK Albums (OCC)
| 3
|}
== Accolades ==
{| class="wikitable"
|-
! scope="row"| US Billboard 200 critics list
| 1
|}
== Certifications ==
{{Certification Table Top}}
{{Certification Table Entry|region=United Kingdom|type=album|award=Gold|artist=Madvillain}}
{{Certification Table Entry|region=United States|type=album|award=Platinum|number=2|artist=Madvillain}}
{{Certification Table Entry|region=Europe|type=album|award=Platinum+Gold}}
{{Certification Table Bottom}}`;

test('findTemplates: every matching template, in order', () => {
  assert.equal(findTemplates(RECORD_PAGE, /^album chart$/i).length, 3);
  assert.equal(findTemplates('no templates', /^album chart$/i).length, 0);
});

test('chart peaks: main national charts only, best peak per chart, best first', () => {
  assert.deepEqual(albumCharts(RECORD_PAGE), [
    { country: 'GB', chart: 'UK Albums', peak: 58 },
    { country: 'US', chart: 'Billboard 200', peak: 73 },
  ]);
});

test('chart peaks: hand-written rows count, year-end and accolade tables do not', () => {
  const handOnly = RECORD_PAGE.replace(/\{\{Album chart\|Billboard200\|73[^}]*\}\}/, '');
  const us = albumCharts(handOnly).find(c => c.country === 'US');
  assert.deepEqual(us, { country: 'US', chart: 'Billboard 200', peak: 179 });
  assert.equal(albumCharts(handOnly).find(c => c.country === 'GB').peak, 58); // not the year-end 3
});

test('certifications: plain awards only, with multipliers, highest first', () => {
  assert.deepEqual(certifications(RECORD_PAGE), [
    { region: 'United States', code: 'US', award: 'Platinum', multiplier: 2 },
    { region: 'United Kingdom', code: 'GB', award: 'Gold', multiplier: 1 },
  ]);
});

test('the record: recorded, studios split into name and city, producers', () => {
  const r = albumRecord(RECORD_PAGE);
  assert.equal(r.recorded, '2002–2004');
  assert.deepEqual(r.studios, [{ name: 'Bionic', place: 'Los Angeles' }, { name: 'The Bomb Shelter', place: 'Glendale' }]);
  assert.deepEqual(r.producers, ['MF Doom', 'Madlib']);
  assert.equal(r.charts.length, 2);
  assert.equal(r.certifications.length, 2);
});

test('the record: an article without an infobox still gives charts, and nothing invented', () => {
  const r = albumRecord('Just prose.');
  assert.deepEqual(r, { released: null, recorded: null, studios: [], producers: [], charts: [], certifications: [] });
});

// ---------- Discogs: labels, sleeve credits, owners ----------
const { releaseExtras, catalogueFor } = require('../lib/writeups/discogs');
const { needsRecord, RECORD_VERSION } = require('../lib/writeups');

test('Discogs release: labels with catalogue numbers, sleeve credits for the whole release, owners', () => {
  const extras = releaseExtras({
    labels: [
      { name: 'Stones Throw Records', catno: 'STH2065' },
      { name: 'Stones Throw Records', catno: 'STH2065' },
      { name: 'Madlib (2)', catno: 'none' },
    ],
    extraartists: [
      { name: 'Eric Coleman (3)', role: 'Photography By', tracks: '' },
      { name: 'Jeff Jank', anv: 'Jeff Jank*', role: 'Design', tracks: '' },
      { name: 'MED', role: 'Featuring', tracks: '5' },
      { name: 'Someone', role: 'Design', tracks: '3' },
      { name: 'Peanut Butter Wolf', role: 'Executive-Producer', tracks: '' },
    ],
    community: { have: 31470, want: 20208 },
  });
  assert.deepEqual(extras.labels, [{ name: 'Stones Throw Records', catno: 'STH2065' }, { name: 'Madlib', catno: null }]);
  assert.deepEqual(extras.sleeve, [{ role: 'design', name: 'Jeff Jank' }, { role: 'photo', name: 'Eric Coleman' }]);
  assert.deepEqual(extras.community, { have: 31470, want: 20208 });
});

test('Discogs release: nothing there gives empty lists, not guesses', () => {
  assert.deepEqual(releaseExtras(null), { labels: [], sleeve: [], community: null });
  assert.equal(releaseExtras({ community: { have: 0, want: 0 } }).community, null);
});

test('catalogue number: the label MusicBrainz gave, matched loosely, else Discogs’ first', () => {
  const labels = [{ name: 'Warp Records', catno: 'WARP1' }, { name: 'Stones Throw Records', catno: 'STH2065' }];
  assert.deepEqual(catalogueFor(labels, 'Stones Throw'), labels[1]);
  assert.deepEqual(catalogueFor(labels, 'Some Other Label'), labels[0]);
  assert.deepEqual(catalogueFor(labels, null), labels[0]);
  assert.equal(catalogueFor([], 'Warp'), null);
});

test('record backfill: only English articles stored before the record facts', () => {
  assert.equal(needsRecord({ status: 'ok', facts: { title: 'Madvillainy', lang: 'en' } }), true);
  assert.equal(needsRecord({ status: 'ok', facts: { title: 'Madvillainy', recordVersion: RECORD_VERSION } }), false);
  assert.equal(needsRecord({ status: 'ok', facts: { title: 'Mezzanine', lang: 'fr' } }), false);
  assert.equal(needsRecord({ status: 'none', facts: {} }), false);
  assert.equal(needsRecord(null), false);
});

const { releasedOn } = require('../lib/writeups/wikitext');

test('release date: the Start date template, or the first date written out', () => {
  assert.equal(releasedOn('{{Start date|2004|03|23}}'), '2004-03-23');
  assert.equal(releasedOn('{{start date|1997|06}}'), '1997-06');
  assert.equal(releasedOn('March 23, 2004<ref>x</ref>'), '2004-03-23');
  assert.equal(releasedOn('{{plainlist|\n* 16 June 1997 (UK)\n* 1 July 1997 (US)\n}}'), '1997-06-16');
  assert.equal(releasedOn('October 2016'), '2016-10');
  assert.equal(releasedOn('1971'), '1971');
  assert.equal(releasedOn(''), null);
});
