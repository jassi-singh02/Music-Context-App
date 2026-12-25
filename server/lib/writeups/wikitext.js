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

// The bodies of every {{template}} whose name matches, in order.
function findTemplates(wikitext, namePattern) {
  const text = String(wikitext || '');
  const opener = /\{\{\s*([^{}|\n]+?)\s*(?=\||\}\}|\n)/g;
  const out = [];
  let m;
  while ((m = opener.exec(text))) {
    if (!namePattern.test(m[1].replace(/_/g, ' '))) continue;
    let depth = 0;
    for (let i = m.index; i < text.length - 1; i++) {
      if (text[i] === '{' && text[i + 1] === '{') { depth++; i++; }
      else if (text[i] === '}' && text[i + 1] === '}') {
        depth--; i++;
        if (depth === 0) { out.push(text.slice(m.index + 2, i - 1)); opener.lastIndex = i; break; }
      }
    }
  }
  return out;
}

// Main national album charts: {{Album chart}} ids and hand-written row names,
// both mapped to one key. Regional, genre and year-end charts are left out.
const MAIN_CHARTS = [
  ['US', 'Billboard 200', ['billboard200'], /^US\s+Billboard\s*200\b/i],
  ['GB', 'UK Albums', ['uk2', 'uk'], /^UK\s+Albums\b/i],
  ['CA', 'Canadian Albums', ['billboardcanada', 'canada', 'canadarpm'], /^Canadian\s+Albums\b/i],
  ['AU', 'ARIA Albums', ['australia'], /^Australian\s+Albums\b/i],
  ['DE', 'German Albums', ['germany', 'germany4', 'germany2'], /^German\s+Albums\b/i],
  ['FR', 'French Albums', ['france', 'france2'], /^French\s+Albums\b/i],
  ['JP', 'Oricon Albums', ['oricon', 'japan', 'oriconalbums'], /^Japanese\s+Albums\b/i],
  ['IE', 'Irish Albums', ['ireland', 'ireland2'], /^Irish\s+Albums\b/i],
  ['IT', 'Italian Albums', ['italy'], /^Italian\s+Albums\b/i],
  ['ES', 'Spanish Albums', ['spain'], /^Spanish\s+Albums\b/i],
  ['NL', 'Dutch Albums', ['netherlands', 'dutch'], /^Dutch\s+Albums\b/i],
  ['SE', 'Swedish Albums', ['sweden'], /^Swedish\s+Albums\b/i],
  ['NO', 'Norwegian Albums', ['norway'], /^Norwegian\s+Albums\b/i],
  ['DK', 'Danish Albums', ['denmark'], /^Danish\s+Albums\b/i],
  ['FI', 'Finnish Albums', ['finland'], /^Finnish\s+Albums\b/i],
  ['NZ', 'New Zealand Albums', ['newzealand'], /^New\s+Zealand\s+Albums\b/i],
  ['CH', 'Swiss Albums', ['switzerland'], /^Swiss\s+Albums\b/i],
  ['AT', 'Austrian Albums', ['austria'], /^Austrian\s+Albums\b/i],
  ['BE', 'Belgian Albums (Flanders)', ['flanders'], /^Belgian\s+Albums\s*\(Ultratop\s+Flanders/i],
  ['BE', 'Belgian Albums (Wallonia)', ['wallonia'], /^Belgian\s+Albums\s*\(Ultratop\s+Wallonia/i],
  ['PL', 'Polish Albums', ['poland', 'poland2'], /^Polish\s+Albums\b/i],
  ['PT', 'Portuguese Albums', ['portugal'], /^Portuguese\s+Albums\b/i],
  ['KR', 'South Korean Albums', ['korea', 'southkorea', 'gaon', 'circle'], /^South\s+Korean\s+Albums\b/i],
  ['MX', 'Mexican Albums', ['mexico'], /^Mexican\s+Albums\b/i],
  ['BR', 'Brazilian Albums', ['brazil'], /^Brazilian\s+Albums\b/i],
];
const chartById = new Map(MAIN_CHARTS.flatMap(([country, chart, ids]) => ids.map(id => [id, { country, chart }])));
const chartId = id => String(id || '').toLowerCase().replace(/[^a-z0-9]/g, '');
const peakOf = value => {
  const n = Number(String(value || '').trim().match(/^\d{1,3}$/)?.[0]);
  return Number.isInteger(n) && n >= 1 && n <= 300 ? n : null;
};

// Weekly chart sections' wikitext: under a "Charts"-like level-2 heading,
// skipping year-end, decade, all-time and singles subsections.
function weeklyChartText(wikitext) {
  const parts = String(wikitext || '').split(/^(={2,4})\s*(.+?)\s*\1\s*$/m);
  let inCharts = false;
  let skip = false;
  let out = '';
  // split with captures: [before, level, heading, body, level, heading, body, ...]
  for (let i = 1; i < parts.length; i += 3) {
    const level = parts[i].length;
    const heading = toPlain(parts[i + 1]);
    if (level === 2) { inCharts = /\bcharts?\b/i.test(heading); skip = !inCharts || /year|decade|all-time|single|song/i.test(heading); }
    else if (inCharts) skip = /year|decade|all-time|single|song/i.test(heading);
    if (inCharts && !skip) out += `\n${parts[i + 2]}`;
  }
  return out;
}

// Peaks on main national album charts: [{ country, chart, peak }], best first.
function albumCharts(wikitext) {
  const best = new Map();
  const add = (hit, peak) => {
    if (!hit || !peak) return;
    const seen = best.get(hit.chart);
    if (!seen || peak < seen.peak) best.set(hit.chart, { country: hit.country, chart: hit.chart, peak });
  };
  for (const body of findTemplates(wikitext, /^album chart$/i)) {
    const { positional } = parseTemplate(body);
    add(chartById.get(chartId(positional[0])), peakOf(positional[1]));
  }
  // Hand-written rows: "! scope="row"| US Billboard 200 <ref…>" then "| 179".
  for (const row of weeklyChartText(wikitext).split(/\n\|-[^\n]*/)) {
    const lines = row.split('\n').map(l => l.trim()).filter(Boolean);
    const headAt = lines.findIndex(l => l.startsWith('!'));
    if (headAt === -1) continue;
    let head = lines[headAt].replace(/^!\s*(?:[^|[\]{}]*?=\s*"?[^"|]*"?\s*\|)?/, '');
    let cell = null;
    if (head.includes('||')) [head, cell] = head.split('||');
    else cell = lines.slice(headAt + 1).find(l => l.startsWith('|') && !l.startsWith('|}'))?.slice(1) ?? null;
    if (cell === null) continue;
    cell = cell.replace(/^[^|[\]{}]*?=\s*"?[^"|]*"?\s*\|/, '');
    const name = toPlain(head).split('\n')[0];
    const main = MAIN_CHARTS.find(([, , , re]) => re.test(name));
    if (main) add({ country: main[0], chart: main[1] }, peakOf(toPlain(cell)));
  }
  return [...best.values()].sort((a, b) => a.peak - b.peak);
}

const CERT_LEVELS = { silver: 1, gold: 2, platinum: 3, diamond: 4 };
const REGION_CODES = {
  'united states': 'US', 'united kingdom': 'GB', canada: 'CA', australia: 'AU', germany: 'DE', france: 'FR', japan: 'JP',
  ireland: 'IE', italy: 'IT', spain: 'ES', netherlands: 'NL', sweden: 'SE', norway: 'NO', denmark: 'DK', finland: 'FI',
  'new zealand': 'NZ', switzerland: 'CH', austria: 'AT', belgium: 'BE', poland: 'PL', portugal: 'PT', 'south korea': 'KR',
  mexico: 'MX', brazil: 'BR', argentina: 'AR', iceland: 'IS',
};

// {{Certification Table Entry}} rows: [{ region, code, award, multiplier }],
// highest first. Rows without a plain Silver/Gold/Platinum/Diamond award are skipped.
function certifications(wikitext) {
  const out = [];
  for (const body of findTemplates(wikitext, /^certification table entry$/i)) {
    const { named } = parseTemplate(body);
    const region = toPlain(named.get('region') || '').split('\n')[0].replace(/\s*\(.*$/, '').trim();
    const award = toPlain(named.get('award') || '').trim().toLowerCase();
    if (!region || region.length > 40 || !CERT_LEVELS[award]) continue;
    const multiplier = Math.min(Math.max(Number.parseInt(named.get('number'), 10) || 1, 1), 99);
    out.push({ region, code: REGION_CODES[region.toLowerCase()] ?? null, award: award[0].toUpperCase() + award.slice(1), multiplier });
  }
  const weight = c => CERT_LEVELS[c.award.toLowerCase()] * 100 + c.multiplier;
  return out.sort((a, b) => weight(b) - weight(a));
}

// "Bionic (Los Angeles, California)" → { name: 'Bionic', place: 'Los Angeles' }.
function studioOf(item) {
  const text = item.replace(/^\s*\*\s*/, '').trim();
  const paren = text.match(/^(.+?)\s*\((.+)\)\s*$/);
  const [name, place] = paren ? [paren[1], paren[2]] : [text.split(',')[0], text.split(',').slice(1).join(',')];
  const cleanName = name.trim();
  const city = place.split(',')[0].trim();
  if (!cleanName || cleanName.length > 60) return null;
  return { name: cleanName, place: city && city.length <= 40 ? city : null };
}

const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const pad2 = n => String(n).padStart(2, '0');

// The infobox's release date as "YYYY-MM-DD", "YYYY-MM" or "YYYY": a
// {{Start date|2004|03|23}} template, or the first date written out
// ("March 23, 2004", "23 March 2004", "March 2004"). Null if none.
function releasedOn(value) {
  const raw = stripRefsAndComments(value);
  const tpl = findTemplate(raw, /^(start date|start date and age|release date|date)$/i);
  if (tpl) {
    const [y, m, d] = parseTemplate(tpl).positional.map(v => Number(v));
    if (y >= 1000 && y <= 2999) {
      if (m >= 1 && m <= 12) return d >= 1 && d <= 31 ? `${y}-${pad2(m)}-${pad2(d)}` : `${y}-${pad2(m)}`;
      return String(y);
    }
  }
  const text = toPlain(raw);
  const month = `(${MONTHS.join('|')})`;
  let m = text.match(new RegExp(`\\b${month}\\s+(\\d{1,2}),?\\s+(\\d{4})\\b`, 'i'));
  if (m) return `${m[3]}-${pad2(MONTHS.indexOf(m[1].toLowerCase()) + 1)}-${pad2(m[2])}`;
  m = text.match(new RegExp(`\\b(\\d{1,2})\\s+${month},?\\s+(\\d{4})\\b`, 'i'));
  if (m) return `${m[3]}-${pad2(MONTHS.indexOf(m[2].toLowerCase()) + 1)}-${pad2(m[1])}`;
  m = text.match(new RegExp(`\\b${month},?\\s+(\\d{4})\\b`, 'i'));
  if (m) return `${m[2]}-${pad2(MONTHS.indexOf(m[1].toLowerCase()) + 1)}`;
  m = text.match(/\b(1[89]\d{2}|20\d{2})\b/);
  return m ? m[1] : null;
}

// What the album's article says about the record itself: when it came out,
// when and where it was recorded, who produced it, chart peaks and certifications.
function albumRecord(wikitext) {
  const box = infobox(wikitext, ALBUM_INFOBOX);
  const field = key => box?.named.get(key) || '';
  const recorded = toPlain(field('recorded')).split('\n').map(l => l.replace(/^\s*\*\s*/, '').trim()).filter(Boolean).join('; ');
  const studios = toPlain(field('studio')).split('\n').map(studioOf).filter(Boolean).slice(0, 5);
  const producers = listItems(field('producer')).filter(p => p.length <= 50).slice(0, 6);
  return {
    released: releasedOn(field('released')),
    recorded: recorded && recorded.length <= 80 && !/^\d{1,2}$/.test(recorded) ? recorded : null,
    studios,
    producers,
    charts: albumCharts(wikitext),
    certifications: certifications(wikitext),
  };
}

module.exports = {
  findTemplate, findTemplates, parseTemplate, toPlain, listItems, albumInfobox, artistOrigin, shortPlace,
  musicRatings, sectionText, receptionSection, albumCharts, certifications, albumRecord, releasedOn,
};
