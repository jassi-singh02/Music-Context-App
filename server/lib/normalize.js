// Title/artist normalization for de-duplicating editions into one album row.

const EDITION_WORDS =
  /\b(remaster(ed)?|deluxe|expanded|anniversary|edition|version|reissue|bonus|mono|stereo|special|collector'?s|legacy|super|definitive|complete)\b/i;

// "Trans-Europe Express (2009 Remaster)" -> "Trans-Europe Express"
// "Heaven or Las Vegas (Remastered)"    -> "Heaven or Las Vegas"
// "OK Computer - Deluxe Edition"         -> "OK Computer"
function stripEdition(title) {
  let result = String(title || '').trim();
  for (;;) {
    const bracketed = result.match(/^(.*\S)\s*[([]([^()[\]]*)[)\]]\s*$/);
    if (bracketed && EDITION_WORDS.test(bracketed[2])) {
      result = bracketed[1].trim();
      continue;
    }
    const dashed = result.match(/^(.*\S)\s+[-–—]\s+([^-–—]+)$/);
    if (dashed && EDITION_WORDS.test(dashed[2])) {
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

module.exports = { stripEdition, toKey, spotifySearchUrl };
