// The writeups pipeline's network half: what Wikidata, Wikipedia, Deezer and
// MusicBrainz say about an album and its artists. Wikidata and Wikipedia lead;
// MusicBrainz is often too busy to answer, so nothing here waits for it unless
// it's asked by name (collectMusicbrainz, or collectArtist's fallback). Never touches the database,
// so `npm run check-writeups` can run it as is. Every result carries a
// status: ok, none (the source answered and has nothing) or error.
const deezer = require('../deezer');
const musicbrainz = require('../musicbrainz');
const wikipedia = require('./wikipedia');
const wikidata = require('./wikidata');
const { albumInfobox, albumRecord, artistOrigin, musicRatings, sectionText, receptionSection, shortPlace } = require('./wikitext');
const { matchKey } = require('../resolver');
const { pickForeign } = require('./languages');
const { stripEdition } = require('../normalize');

const LICENSE = 'CC BY-SA 4.0';

function failed(error) {
  return { status: 'error', error: String(error?.message || error).slice(0, 300) };
}

// The release group's genres, links (Wikidata, Discogs, AllMusic, RYM),
// first release date and first credited artist.
async function collectMusicbrainz(musicbrainzId) {
  try {
    const rg = await musicbrainz.getReleaseGroupDetails(musicbrainzId);
    return {
      status: 'ok',
      sourceUrl: `https://musicbrainz.org/release-group/${rg.id}`,
      genres: rg.genres,
      links: rg.links,
      firstReleaseDate: rg.firstReleaseDate,
      artistMbid: rg.artistMbid,
      artistName: rg.artistName,
      title: rg.title,
    };
  } catch (error) {
    return failed(error);
  }
}

// Whether an article is about this album: its infobox name (alone or followed
// by the artist), or its title without a "(… album)" suffix, matches one of
// the album's known titles exactly.
// Guards even linked articles: a release group can point at a reissue's page.
function articleMatches(page, titles) {
  const box = albumInfobox(page.wikitext);
  const names = [
    box?.name,
    page.title.replace(/\s*\([^)]*\)\s*$/, ''),
    // Titles finished by the artist's name: "The Tired Sounds Of" + "Stars of the Lid".
    box?.name && box?.artist ? `${box.name} ${box.artist}` : null,
  ].filter(Boolean).map(matchKey);
  return titles.filter(Boolean).some(t => names.includes(matchKey(stripEdition(t))));
}

// Title search, used when Wikidata has no entry for the album, or one without an English article.
// A result counts only if it's an album article whose infobox artist and
// name both match. A missing article beats a wrong one.
async function searchAlbumArticle(album) {
  const wantedArtist = matchKey(album.artist);
  const wantedTitle = matchKey(stripEdition(album.title));
  // Self-titled albums are ambiguous by name (Weezer has several "Weezer"s): never guess.
  if (wantedTitle === wantedArtist) return null;
  const titles = await wikipedia.search(`${stripEdition(album.title)} ${album.artist} album`, 5);
  for (const title of titles.slice(0, 3)) {
    const page = await wikipedia.getPage(title);
    const box = page && albumInfobox(page.wikitext);
    if (!box?.artist) continue;
    const name = box.name || page.title.replace(/\s*\([^)]*\)\s*$/, '');
    const artists = [box.artist, ...box.artistLinks].map(matchKey);
    if (artists.includes(wantedArtist) && matchKey(name) === wantedTitle) return page;
  }
  return null;
}

// Another language's intro, when the Wikidata entry links no English article
// but does link one in another language. Intro only: infoboxes and section
// names differ per language, so genres and ratings stay English-only.
async function foreignIntro(sitelinks, country) {
  const pick = pickForeign(sitelinks, country);
  if (!pick) return null;
  const intro = await wikipedia.getIntro(pick.title, { lang: pick.lang });
  return intro?.extract ? intro : null;
}

// Everything the album page needs without MusicBrainz: the Wikidata entry
// (ids, label, date, performer) and the article (lead summary, reception
// section, ratings box, infobox genres). album: { artist, title, country,
// deezerId, spotifyId, musicbrainzId }. country (ISO code) picks the language
// when there's no English article. mb is collectMusicbrainz's result, for the
// second look at an album Wikidata couldn't find by itself.
// Returns the article's fields plus `entry` (wikidata.albumFacts, or null).
async function collectAlbum(album, mb = null) {
  let entity = null;
  let entry = null;
  let entityError = null; // Wikipedia's own search may still find the article
  try {
    entity = mb?.links?.wikidata ? await wikidata.getEntity(mb.links.wikidata) : await wikidata.findAlbum(album);
    if (entity) entry = await wikidata.albumFacts(entity);
  } catch (error) {
    entityError = error;
  }
  const result = await collectArticle({ ...album, country: album.country ?? entry?.country }, entity, mb);
  if (!entity && result.status === 'ok' && result.lang === 'en') {
    try {
      entity = await wikidata.entityForArticle(result.title);
      if (entity) entry = await wikidata.albumFacts(entity);
    } catch {
      // The article is what matters; the extras fill in the label.
    }
  }
  // Nothing found while Wikidata was down isn't an answer: try again later.
  if (entityError && result.status === 'none') return { ...failed(entityError), entry };
  return { ...result, entry };
}

// Broad genres from Deezer, for an album no better source describes. Never fails.
async function deezerGenres(deezerId) {
  if (!deezerId) return [];
  try {
    return await deezer.getGenres(deezerId);
  } catch {
    return [];
  }
}

async function collectArticle(album, entity, mb) {
  try {
    const { enwikiTitle, sitelinks } = wikidata.articlesOf(entity);
    let title = enwikiTitle || mb?.links?.wikipediaTitle || null;
    let matchedBy = enwikiTitle ? 'wikidata' : 'musicbrainz';
    let page = null;
    if (!title) {
      page = await searchAlbumArticle(album);
      title = page?.title ?? null;
      matchedBy = 'search';
    }
    if (!title) {
      const intro = await foreignIntro(sitelinks, album.country);
      if (!intro) return { status: 'none' };
      return {
        status: 'ok',
        title: intro.title,
        lang: intro.lang,
        sourceUrl: intro.url,
        revision: intro.revision,
        summary: intro.extract,
        reception: null,
        receptionHeading: null,
        ratings: [],
        genres: [],
        record: null, // intros only: no infobox, charts or certifications
        matchedBy: 'wikidata',
        licenseNote: LICENSE,
      };
    }

    page = page || await wikipedia.getPage(title);
    if (!page) return { status: 'none' };
    if (!articleMatches(page, [album.title, mb?.title])) {
      return { status: 'none', rejected: `"${page.title}" doesn’t match the album’s title` };
    }
    const intro = await wikipedia.getIntro(page.title);
    const section = receptionSection(page.sections);
    const reception = section ? sectionText(await wikipedia.getSectionHtml(page.title, section.index)) : '';
    const box = albumInfobox(page.wikitext);
    const result = {
      status: 'ok',
      title: page.title,
      lang: 'en',
      sourceUrl: wikipedia.articleUrl(page.title),
      revision: page.revision,
      summary: intro?.extract || null,
      reception: reception || null,
      receptionHeading: section?.line ?? null,
      ratings: musicRatings(page.wikitext),
      genres: box?.genres || [],
      record: albumRecord(page.wikitext),
      matchedBy,
      licenseNote: LICENSE,
    };
    if (!result.summary && !result.reception && result.ratings.length === 0 && result.genres.length === 0) {
      return { status: 'none' };
    }
    return result;
  } catch (error) {
    return failed(error);
  }
}

// The record facts alone (recorded, studios, producers, chart peaks,
// certifications) for an English article stored before they were collected.
// Null if the article is gone; errors propagate.
async function collectRecord(title) {
  const page = await wikipedia.getPage(title);
  return page ? albumRecord(page.wikitext) : null;
}

// "Bristol, England" from two place names, when Wikipedia has no origin.
function placeName(beginArea, area) {
  const parts = [beginArea, area].filter(Boolean);
  if (parts.length === 2 && parts[0] === parts[1]) parts.pop();
  return parts.length ? shortPlace(parts.join(', ')) : null;
}

// An artist on Wikidata, else (when allowed) on MusicBrainz, in one shape. Null if neither has them.
async function findArtist(mbid, { qid = null, askMusicbrainz = false } = {}) {
  const entity = qid ? await wikidata.getEntity(qid) : await wikidata.artistByMbid(mbid);
  const { enwikiTitle, sitelinks } = wikidata.articlesOf(entity);
  if (entity && (enwikiTitle || Object.keys(sitelinks).length)) {
    return {
      id: mbid, name: wikidata.nameOf(entity), type: wikidata.isPerson(entity) ? 'Person' : 'Group',
      title: enwikiTitle, sitelinks, country: await wikidata.countryOf(entity), entity,
    };
  }
  if (!askMusicbrainz) return null;
  const artist = await musicbrainz.getArtistDetails(mbid);
  const linked = wikidata.articlesOf(artist.links.wikidata ? await wikidata.getEntity(artist.links.wikidata) : null);
  return { ...artist, title: linked.enwikiTitle || artist.links.wikipediaTitle || null, sitelinks: linked.sitelinks };
}

// An artist: Wikipedia summary and origin (infobox first, then Wikidata's or
// MusicBrainz's places). Null when Wikidata has no article for them and MusicBrainz wasn't to be asked.
async function collectArtist(mbid, options) {
  try {
    const artist = await findArtist(mbid, options);
    if (!artist) return null;
    const { title, sitelinks } = artist;
    let summary = null;
    let summaryLang = null;
    let sourceUrl = null;
    let revision = null;
    let origin = null;
    let originSource = null;
    if (title) {
      const [intro, page] = [await wikipedia.getIntro(title), await wikipedia.getPage(title)];
      if (intro?.extract) {
        summary = intro.extract;
        summaryLang = 'en';
        sourceUrl = intro.url;
        revision = intro.revision;
      }
      origin = page ? artistOrigin(page.wikitext, { isPerson: artist.type === 'Person' }) : null;
      if (origin) originSource = 'wikipedia';
    } else {
      const intro = await foreignIntro(sitelinks, artist.country);
      if (intro) {
        summary = intro.extract;
        summaryLang = intro.lang;
        sourceUrl = intro.url;
        revision = intro.revision;
      }
    }
    if (!origin && artist.entity) {
      const home = await wikidata.homeOf(artist.entity);
      origin = placeName(home?.place, home?.country);
      if (origin) originSource = 'wikipedia'; // its sister site
    } else if (!origin) {
      origin = placeName(artist.beginArea, artist.area);
      if (origin) originSource = 'musicbrainz';
    }
    return {
      status: summary || origin ? 'ok' : 'none',
      mbid: artist.id,
      name: artist.name,
      type: artist.type,
      origin,
      originSource,
      summary,
      summaryLang,
      sourceUrl,
      revision,
    };
  } catch (error) {
    return { ...failed(error), mbid };
  }
}

// The first performer of a classical album, matched on MusicBrainz by name.
// Only a confident match counts: { status: 'ok', mbid } or { status: 'none' }.
async function findPerformer(performers) {
  const name = String(performers || '').split(/,|;|\/|\s&\s|\sand\s/i)[0].trim();
  if (!name) return { status: 'none' };
  try {
    const results = await musicbrainz.searchArtists(name, 5);
    const same = results.filter(r => r.score >= 95 && matchKey(r.name) === matchKey(name));
    return same.length === 1 ? { status: 'ok', mbid: same[0].id, name } : { status: 'none', name };
  } catch (error) {
    return { ...failed(error), name };
  }
}

module.exports = { collectRecord, foreignIntro, articleMatches, collectMusicbrainz, collectAlbum, collectArtist, deezerGenres, findPerformer, searchAlbumArticle };
