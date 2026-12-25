// The writeups pipeline's network half: what MusicBrainz, Wikidata and
// Wikipedia say about an album and its artists. Never touches the database,
// so `npm run check-writeups` can run it as is. Every result carries a
// status: ok, none (the source answered and has nothing) or error.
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

// Title search, used only when MusicBrainz has no Wikidata or Wikipedia link.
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

// The album's article: lead summary, reception section, ratings box, infobox
// genres. album.country (ISO code) picks the language when there's no English article. `mb` is collectMusicbrainz's result, or { status: 'none' } when the
// album has no release group, or { status: 'error' } when MusicBrainz didn't answer.
async function collectWikipedia(album, mb) {
  if (mb.status === 'error') return { status: 'error', error: 'MusicBrainz didn’t answer, so the article couldn’t be found' };
  try {
    const links = mb.links || {};
    let title = null;
    let matchedBy = null;
    let discogsMasterId = null;
    let page = null;
    let sitelinks = {};

    if (links.wikidata) {
      const entity = await wikidata.getEntity(links.wikidata);
      discogsMasterId = entity.discogsMasterId;
      title = entity.enwikiTitle;
      sitelinks = entity.sitelinks;
      matchedBy = 'wikidata';
    } else if (links.wikipediaTitle) {
      title = links.wikipediaTitle;
      matchedBy = 'musicbrainz';
    } else {
      page = await searchAlbumArticle(album);
      title = page?.title ?? null;
      matchedBy = 'search';
    }
    if (!title) {
      const intro = await foreignIntro(sitelinks, album.country);
      if (!intro) return { status: 'none', discogsMasterId };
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
        discogsMasterId,
        licenseNote: LICENSE,
      };
    }

    page = page || await wikipedia.getPage(title);
    if (!page) return { status: 'none', discogsMasterId };
    if (!articleMatches(page, [album.title, mb.title])) {
      return { status: 'none', discogsMasterId, rejected: `"${page.title}" doesn’t match the album’s title` };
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
      discogsMasterId,
      licenseNote: LICENSE,
    };
    if (!result.summary && !result.reception && result.ratings.length === 0 && result.genres.length === 0) {
      return { status: 'none', discogsMasterId };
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

// "Bristol, England" from MusicBrainz areas, when Wikipedia has no origin.
function mbOrigin(beginArea, area) {
  const parts = [beginArea, area].filter(Boolean);
  if (parts.length === 2 && parts[0] === parts[1]) parts.pop();
  return parts.length ? shortPlace(parts.join(', ')) : null;
}

// An artist: Wikipedia summary and origin (infobox first, MusicBrainz areas second).
async function collectArtist(mbid) {
  try {
    const artist = await musicbrainz.getArtistDetails(mbid);
    let title = artist.links.wikipediaTitle || null;
    let sitelinks = {};
    if (artist.links.wikidata) {
      const entity = await wikidata.getEntity(artist.links.wikidata);
      title = entity.enwikiTitle || title;
      sitelinks = entity.sitelinks;
    }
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
    if (!origin) {
      origin = mbOrigin(artist.beginArea, artist.area);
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

module.exports = { collectRecord, foreignIntro, articleMatches, collectMusicbrainz, collectWikipedia, collectArtist, findPerformer, searchAlbumArticle, mbOrigin };
