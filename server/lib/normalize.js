// Title/artist normalization for de-duplicating editions into one album row.

const EDITION_WORDS =
  /\b(remaster(ed)?|deluxe|expanded|anniversary|edition|version|reissue|bonus|mono|stereo|special|collector'?s|legacy|super|definitive)\b/i;

// A bare "(Complete)" is an edition; "(The Complete Soundtrack Recording)" is not.
const isEdition = text => EDITION_WORDS.test(text) || /^\s*complete\s*$/i.test(text);

// "Trans-Europe Express (2009 Remaster)" -> "Trans-Europe Express"
// "Heaven or Las Vegas (Remastered)"    -> "Heaven or Las Vegas"
// "OK Computer - Deluxe Edition"         -> "OK Computer"
function stripEdition(title) {
  let result = String(title || '').trim();
  for (;;) {
    const bracketed = result.match(/^(.*\S)\s*[([]([^()[\]]*)[)\]]\s*$/);
    if (bracketed && isEdition(bracketed[2])) {
      result = bracketed[1].trim();
      continue;
    }
    const dashed = result.match(/^(.*\S)\s+[-–—]\s+([^-–—]+)$/);
    if (dashed && isEdition(dashed[2])) {
      result = dashed[1].trim();
      continue;
    }
    return result;
  }
}

// Lowercase, strip accents (not letters: Cyrillic, CJK etc. survive), unify
// punctuation and whitespace.
function toKey(value) {
  return String(value || '')
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

function spotifySearchUrl(artist, title) {
  return `https://open.spotify.com/search/${encodeURIComponent(`${artist} ${title}`.trim())}`;
}

// The exact album when Spotify has a match, else a search.
function spotifyUrlFor(spotifyId, artist, title) {
  return spotifyId ? `https://open.spotify.com/album/${spotifyId}` : spotifySearchUrl(artist, title);
}

module.exports = { stripEdition, toKey, spotifySearchUrl, spotifyUrlFor };
