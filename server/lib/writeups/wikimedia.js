// The one line every Wikipedia and Wikidata request waits in. Wikimedia asks
// for one request at a time and a descriptive User-Agent. Its search is "too
// busy" now and then, which passes within seconds, so that gets two more tries.
const { fetchJson, USER_AGENT } = require('../http');

const MIN_INTERVAL_MS = 300;
const RETRY_WAITS_MS = [3000, 6000];

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
let queue = Promise.resolve();
let lastRequestAt = 0;

function isBusy(error) {
  return error.status === 429 || error.status === 503 || /too-busy|maxlag|ratelimited/.test(error.code || '');
}

// site: the name used in error messages ("Wikipedia", "Wikidata").
function wikimediaGet(site, api, params) {
  const run = async () => {
    const wait = lastRequestAt + MIN_INTERVAL_MS - Date.now();
    if (wait > 0) await sleep(wait);
    for (let attempt = 0; ; attempt++) {
      lastRequestAt = Date.now();
      try {
        const data = await fetchJson(`${api}?${new URLSearchParams({ ...params, format: 'json' })}`, {
          headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' },
        });
        if (data.error) throw Object.assign(new Error(`${site}: ${data.error.code}`), { code: data.error.code });
        return data;
      } catch (error) {
        if (!isBusy(error) || attempt >= RETRY_WAITS_MS.length) throw error;
        await sleep(RETRY_WAITS_MS[attempt]);
      }
    }
  };
  const result = queue.then(run, run);
  queue = result.catch(() => {});
  return result;
}

module.exports = { wikimediaGet, isBusy };
