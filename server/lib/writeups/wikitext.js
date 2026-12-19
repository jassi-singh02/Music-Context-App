// Small, defensive wikitext readers: infobox fields, the {{Music ratings}}
// box, and section HTML to plain text. Pure functions, for testing. Anything
// that can't be read cleanly is left out rather than guessed.

// The body of the first {{template}} whose name matches, braces balanced, or null.
function findTemplate(wikitext, namePattern) {
  const text = String(wikitext || '');
  const opener = /\{\{\s*([^{}|\n]+?)\s*(?=\||\}\}|\n)/g;
  let m;
  while ((m = opener.exec(text))) {
    if (!namePattern.test(m[1].replace(/_/g, ' '))) continue;
    let depth = 0;
    for (let i = m.index; i < text.length - 1; i++) {
      if (text[i] === '{' && text[i + 1] === '{') { depth++; i++; }
      else if (text[i] === '}' && text[i + 1] === '}') {
        depth--; i++;
        if (depth === 0) return text.slice(m.index + 2, i - 1);
      }
    }
    return null;
  }
  return null;
}

// Splits a template body on top-level pipes (not inside {{ }} or [[ ]]).
function splitTopLevel(body) {
  const parts = [];
  let depthCurly = 0;
  let depthSquare = 0;
  let current = '';
  for (let i = 0; i < body.length; i++) {
    const two = body.slice(i, i + 2);
    if (two === '{{') { depthCurly++; current += two; i++; continue; }
    if (two === '}}') { depthCurly--; current += two; i++; continue; }
    if (two === '[[') { depthSquare++; current += two; i++; continue; }
    if (two === ']]') { depthSquare--; current += two; i++; continue; }
    if (body[i] === '|' && depthCurly === 0 && depthSquare === 0) {
      parts.push(current);
      current = '';
      continue;
    }
    current += body[i];
  }
  parts.push(current);
  return parts;
}

// { name, named: Map(lowercased key → raw value), positional: [raw] }
function parseTemplate(body) {
  const [name, ...rest] = splitTopLevel(body);
  const named = new Map();
  const positional = [];
  for (const part of rest) {
    const eq = part.indexOf('=');
    const key = eq === -1 ? '' : part.slice(0, eq);
    if (eq !== -1 && !/[[{<]/.test(key)) named.set(key.trim().toLowerCase(), part.slice(eq + 1).trim());
    else positional.push(part.trim());
  }
  return { name: name.trim(), named, positional };
}

function stripRefsAndComments(value) {
  return String(value || '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<ref[^>/]*\/>/gi, '')
    .replace(/<ref[^>]*>[\s\S]*?<\/ref>/gi, '');
}

const DROP_TEMPLATES = /^(flagicon|flag icon|efn|refn|sfn|sfnp|citation needed|cn|r|ref|dead link|when|clarify|nbsp|·|dot|nowrap begin|nowrap end)$/i;
const LIST_TEMPLATES = /^(hlist|flatlist|flat list|plainlist|plain list|ubl|unbulleted list|bulleted list|br separated entries|unbulleted|enum)$/i;

// One template, already free of nested templates, rendered as plain text.
function renderTemplate(body) {
  const { name, named, positional } = parseTemplate(body);
  const lower = name.toLowerCase();
  if (DROP_TEMPLATES.test(lower)) return '';
  if (lower === 'rating-christgau') {
    const grade = (positional[0] || '').toLowerCase();
    const hm = grade.match(/^hm([1-3])$/);
    if (hm) return `${'★'.repeat(Number(hm[1]))} (honorable mention)`;
    if (grade === 'dud') return 'Dud';
    if (grade === 'neither') return 'Neither';
    if (grade === 'choice') return 'Choice cut';
    return positional[0] || '';
  }
  if (/^rating(-\d+)?$/.test(lower)) {
    const [score, max] = positional;
    if (score && max) return `${score}/${max}`;
    if (score && lower.startsWith('rating-')) return `${score}/${lower.slice(7)}`;
    return score || '';
  }
  if (LIST_TEMPLATES.test(lower)) return positional.map(p => p.replace(/^\s*\*\s*/gm, '')).join('\n');
  if (/^(flagcountry|flag|flagu)$/.test(lower)) return positional[0] || '';
  if (/^(lang|lang-\w+|transl)$/.test(lower)) return positional[positional.length - 1] || '';
  if (named.size && !positional.length) return '';
  return positional[positional.length - 1] || '';
}

// Wikitext to plain text: links to their labels, templates rendered or
// dropped, refs, comments, HTML tags and bold/italic quotes removed.
function toPlain(value) {
  let text = stripRefsAndComments(value);
  // Innermost templates first, until none are left.
  for (let guard = 0; guard < 20 && /\{\{/.test(text); guard++) {
    const next = text.replace(/\{\{([^{}]*)\}\}/g, (_, body) => renderTemplate(body));
    if (next === text) break;
    text = next;
  }
  return text
    .replace(/\[\[(?:[^|\]]*\|)?([^\]]*)\]\]/g, '$1')
    .replace(/\[https?:\/\/[^\s\]]+\s+([^\]]+)\]/g, '$1')
    .replace(/\[https?:\/\/[^\]]+\]/g, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/'{2,}/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&ndash;/g, '–')
    .replace(/&mdash;/g, '—')
    .replace(/&amp;/g, '&')
    .replace(/[ \t]+/g, ' ')
    .split('\n').map(line => line.trim()).filter(Boolean).join('\n');
}

// Items of a list-like infobox value ("[[A]], [[B]]", {{hlist|...}}, bullets, <br>).
function listItems(value) {
  const plain = toPlain(value);
  return plain
    .split(/\n|,|•|·/)
    .map(item => item.replace(/^\s*\*\s*/, '').trim())
    .filter(item => item && item.length <= 60);
}

function infobox(wikitext, namePattern) {
  const body = findTemplate(wikitext, namePattern);
  return body === null ? null : parseTemplate(body);
}

const ALBUM_INFOBOX = /^infobox album$/i;
const ARTIST_INFOBOX = /^infobox (musical artist|person|classical composer|composer|musician)$/i;

// { name, artist, type, genres } from an album article's infobox, or null if
// the page has no album infobox (so it isn't an album article).
function albumInfobox(wikitext) {
  const box = infobox(wikitext, ALBUM_INFOBOX);
  if (!box) return null;
  const field = key => box.named.get(key) || '';
  return {
    name: toPlain(field('name')).split('\n')[0] || null,
    artist: toPlain(field('artist')).split('\n')[0] || null,
    // Link targets of the artist field: "[[Brian Eno|Eno]]" → "Brian Eno".
    artistLinks: [...stripRefsAndComments(field('artist')).matchAll(/\[\[([^|\]]+)/g)]
      .map(m => m[1].replace(/\s*\([^)]*\)\s*$/, '').trim()).filter(Boolean),
    type: toPlain(field('type')).toLowerCase() || null,
    genres: listItems(field('genre')),
  };
}

// "Athens, Georgia, U.S." → "Athens, Georgia": the first listed place, first two parts.
function shortPlace(value) {
  const first = toPlain(value).split('\n')[0] || '';
  const parts = first.split(',').map(p => p.trim()).filter(Boolean);
  const place = parts.slice(0, 2).join(', ');
  return place && place.length <= 80 ? place : null;
}

// Origin from an artist's infobox: `origin` for groups, `birth_place` for
// people (each falling back to the other).
function artistOrigin(wikitext, { isPerson = false } = {}) {
  const box = infobox(wikitext, ARTIST_INFOBOX);
  if (!box) return null;
  const order = isPerson ? ['birth_place', 'origin'] : ['origin', 'birth_place'];
  for (const key of order) {
    const place = box.named.get(key) && shortPlace(box.named.get(key));
    if (place) return place;
  }
  return null;
}

const AGGREGATES = { mc: 'Metacritic', adm: 'AnyDecentMusic?', aoty: 'Album of the Year' };

function refUrl(raw) {
  const url = String(raw || '').match(/\burl\s*=\s*(https?:\/\/[^\s|}<]+)/i)?.[1];
  return url || null;
}

function parseScore(text) {
  const m = text.match(/^(\d+(?:\.\d+)?)\s*\/\s*(\d+(?:\.\d+)?)$/);
  return m ? { value: Number(m[1]), max: Number(m[2]) } : { value: null, max: null };
}

// The {{Music ratings}} box as [{ publication, score_text, score_value,
// score_max, url }], in the box's order. url is the review's own link (from
// the score's citation) when present.
function musicRatings(wikitext) {
  const body = findTemplate(wikitext, /^(music ratings|album ratings|album reviews)$/i);
  if (body === null) return [];
  const { named } = parseTemplate(body);
  const out = [];
  const add = (publicationRaw, scoreRaw, order) => {
    const publication = toPlain(publicationRaw).split('\n')[0];
    const scoreText = toPlain(scoreRaw).split('\n')[0];
    if (!publication || !scoreText || publication.length > 80 || scoreText.length > 40) return;
    const { value, max } = parseScore(scoreText);
    out.push({
      order,
      publication,
      score_text: scoreText,
      score_value: value,
      score_max: max,
      url: refUrl(scoreRaw) || refUrl(publicationRaw),
    });
  };
  for (const [key, value] of named) {
    const rev = key.match(/^rev(\d+)$/);
    if (rev) add(value, named.get(`rev${rev[1]}score`) || '', 100 + Number(rev[1]));
    if (AGGREGATES[key]) add(AGGREGATES[key], value, Object.keys(AGGREGATES).indexOf(key));
  }
  return out.sort((a, b) => a.order - b.order).map(({ order, ...rest }) => rest);
}

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'", apos: "'", nbsp: ' ', ndash: '–', mdash: '—' };

function decodeEntities(text) {
  return text
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&([a-z#0-9]+);/gi, (m, name) => ENTITIES[name.toLowerCase()] ?? m);
}

// Rendered section HTML to plain paragraphs: footnote markers, tables,
// figures, edit links and [citation needed] removed. Capped at `max`
// characters, cut at a paragraph boundary.
function sectionText(html, max = 4000) {
  const cleaned = String(html || '')
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<table[\s\S]*?<\/table>/gi, '')
    .replace(/<figure[\s\S]*?<\/figure>/gi, '')
    .replace(/<sup[^>]*>[\s\S]*?<\/sup>/gi, '')
    .replace(/<span class="mw-editsection[\s\S]*?<\/span>\s*<\/span>/gi, '');
  const paragraphs = [];
  const re = /<p[^>]*>([\s\S]*?)<\/p>/gi;
  let m;
  while ((m = re.exec(cleaned))) {
    const text = decodeEntities(m[1].replace(/<[^>]+>/g, ''))
      .replace(/\[(citation needed|clarification needed|when\?|who\?|according to whom\?)\]/gi, '')
      .replace(/\[\d+\]/g, '')
      .replace(/\s+/g, ' ')
      .trim();
    if (text) paragraphs.push(text);
  }
  const out = [];
  let length = 0;
  for (const p of paragraphs) {
    if (length + p.length > max) {
      if (out.length === 0) out.push(`${p.slice(0, max).replace(/\s+\S*$/, '')}…`);
      break;
    }
    out.push(p);
    length += p.length + 2;
  }
  return out.join('\n\n');
}

const RECEPTION_HEADING = /^(critical reception|reception|critical response|reviews)\b/i;

// The first section whose heading is a reception heading: { index, line } or null.
function receptionSection(sections) {
  for (const s of sections || []) {
    const line = decodeEntities(String(s.line || '').replace(/<[^>]+>/g, '')).trim();
    if (RECEPTION_HEADING.test(line)) return { index: String(s.index), line };
  }
  return null;
}

module.exports = {
  findTemplate, parseTemplate, toPlain, listItems, albumInfobox, artistOrigin, shortPlace,
  musicRatings, sectionText, receptionSection,
};
