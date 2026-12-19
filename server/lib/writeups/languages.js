// Picks another language's Wikipedia article when there's no English one.
// Only articles the Wikidata entry links count: nothing here searches.
const LANG = /^[a-z]{2,3}(-[a-z]{2,8})*$/;

// Wikidata sitelink keys that aren't language Wikipedias.
const NOT_WIKIPEDIAS = new Set(['commons', 'species', 'meta', 'sources', 'mediawiki', 'wikidata', 'outreach', 'incubator', 'wikimania', 'test', 'test2']);

// The likeliest article language for an artist's country (ISO 3166-1).
const COUNTRY_LANG = {
  JP: 'ja', KR: 'ko', KP: 'ko', CN: 'zh', TW: 'zh', HK: 'zh', RU: 'ru', BY: 'ru', UA: 'uk',
  PK: 'ur', IN: 'hi', BD: 'bn', IR: 'fa', TR: 'tr', IL: 'he', GR: 'el', EG: 'ar', MA: 'ar',
  DZ: 'ar', TN: 'ar', LB: 'ar', SA: 'ar', IQ: 'ar', SY: 'ar', DE: 'de', AT: 'de', CH: 'de',
  FR: 'fr', BE: 'fr', SN: 'fr', ML: 'fr', CI: 'fr', ES: 'es', MX: 'es', AR: 'es', CL: 'es',
  CO: 'es', PE: 'es', VE: 'es', CU: 'es', UY: 'es', PT: 'pt', BR: 'pt', AO: 'pt', IT: 'it',
  NL: 'nl', SE: 'sv', NO: 'no', DK: 'da', FI: 'fi', IS: 'is', PL: 'pl', CZ: 'cs', SK: 'sk',
  HU: 'hu', RO: 'ro', BG: 'bg', RS: 'sr', HR: 'hr', SI: 'sl', EE: 'et', LV: 'lv', LT: 'lt',
  TH: 'th', VN: 'vi', ID: 'id', MY: 'ms', PH: 'tl', ET: 'am', NG: 'en', ZA: 'en',
};

// The biggest Wikipedias after English, for countries not in the table.
const FALLBACK = ['de', 'fr', 'es', 'ja', 'ru', 'it', 'pt', 'zh', 'pl', 'nl', 'sv', 'uk', 'ko', 'ar', 'fa'];

// { ja: 'ひこうき雲 (アルバム)', … } from a Wikidata entity's sitelinks.
function wikipediaSitelinks(sitelinks) {
  const out = {};
  for (const [key, link] of Object.entries(sitelinks || {})) {
    const m = key.match(/^([a-z_]+)wiki$/);
    if (!m || NOT_WIKIPEDIAS.has(m[1]) || typeof link?.title !== 'string') continue;
    const lang = m[1].replace(/_/g, '-');
    if (LANG.test(lang)) out[lang] = link.title;
  }
  return out;
}

// { lang, title } for the article to use when there's no English one, or null.
function pickForeign(sitelinks, country) {
  const langs = Object.keys(sitelinks || {}).filter(l => l !== 'en' && LANG.test(l));
  if (!langs.length) return null;
  const preferred = COUNTRY_LANG[String(country || '').toUpperCase()];
  const lang = (preferred && langs.includes(preferred) && preferred)
    || FALLBACK.find(l => langs.includes(l))
    || langs.sort()[0];
  return { lang, title: sitelinks[lang] };
}

module.exports = { LANG, wikipediaSitelinks, pickForeign };
