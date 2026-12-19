// Wikipedia through the MediaWiki Action API (the REST summary endpoint is
// being retired): English for everything, other languages for intros only.
// Wikimedia asks for one request at a time and a
// descriptive User-Agent; 429/503 get one wait-and-retry.
const { fetchJson, USER_AGENT } = require('../http');
const { LANG } = require('./languages');

// Language codes are checked against a strict pattern before they go into a host name.
function apiFor(lang) {
  if (!LANG.test(lang)) throw new Error('Invalid Wikipedia language');
  return `https://${lang}.wikipedia.org/w/api.php`;
}
const MIN_INTERVAL_MS = 300;
const MAX_RETRY_WAIT_MS = 10_000;

let queue = Promise.resolve();
let lastRequestAt = 0;
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

function wikiGet(params, lang = 'en') {
  const api = apiFor(lang);
  const run = async () => {
    const wait = lastRequestAt + MIN_INTERVAL_MS - Date.now();
    if (wait > 0) await sleep(wait);
    const query = new URLSearchParams({ ...params, format: 'json', formatversion: '2', redirects: '1' });
    for (let attempt = 0; ; attempt++) {
      lastRequestAt = Date.now();
      try {
        const data = await fetchJson(`${api}?${query}`, { headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' } });
        if (data.error) {
          const error = new Error(`Wikipedia: ${data.error.code}`);
          error.code = data.error.code;
          throw error;
        }
        return data;
      } catch (error) {
        if (attempt > 0 || (error.status !== 429 && error.status !== 503)) throw error;
        await sleep(Math.min(MAX_RETRY_WAIT_MS, 5000));
      }
    }
  };
  const result = queue.then(run, run);
  queue = result.catch(() => {});
  return result;
}

// Plain-text extracts keep the brackets of removed pronunciations: "Tyler (; born …".
function cleanExtract(text) {
  return String(text || '')
    .replace(/\(\s*[;,]\s*/g, '(')
    .replace(/\s*\(\s*\)/g, '')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
}

function articleUrl(title, lang = 'en') {
  if (!LANG.test(lang)) throw new Error('Invalid Wikipedia language');
  return `https://${lang}.wikipedia.org/wiki/${encodeURIComponent(title.replace(/ /g, '_'))}`;
}

// The lead section as plain text, with the revision and canonical title.
// Null if the page doesn't exist.
async function getIntro(title, { lang = 'en' } = {}) {
  const data = await wikiGet({
    action: 'query', prop: 'extracts|revisions', exintro: '1', explaintext: '1',
    rvprop: 'ids', titles: title,
  }, lang);
  const page = data.query?.pages?.[0];
  if (!page || page.missing || page.invalid) return null;
  return {
    title: page.title,
    extract: cleanExtract(page.extract),
    revision: page.revisions?.[0]?.revid ? String(page.revisions[0].revid) : null,
    url: articleUrl(page.title, lang),
    lang,
  };
}

// The page's full wikitext and its section list. Null if it doesn't exist.
async function getPage(title) {
  try {
    const data = await wikiGet({ action: 'parse', page: title, prop: 'wikitext|sections|revid' });
    return {
      title: data.parse.title,
      wikitext: data.parse.wikitext || '',
      sections: data.parse.sections || [],
      revision: data.parse.revid ? String(data.parse.revid) : null,
    };
  } catch (error) {
    if (error.code === 'missingtitle') return null;
    throw error;
  }
}

// One section's rendered HTML.
async function getSectionHtml(title, index) {
  const data = await wikiGet({
    action: 'parse', page: title, section: String(index), prop: 'text',
    disableeditsection: '1', disabletoc: '1',
  });
  return data.parse.text || '';
}

// Article titles for a search, best first.
async function search(query, limit = 5) {
  const data = await wikiGet({ action: 'query', list: 'search', srsearch: query, srlimit: String(limit), srprop: '' });
  return (data.query?.search || []).map(r => r.title);
}

module.exports = { cleanExtract, getIntro, getPage, getSectionHtml, search, articleUrl };
