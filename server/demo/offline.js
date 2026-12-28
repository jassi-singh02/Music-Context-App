// The demo's server never calls another service. The stored data should mean it
// never tries; this makes sure, by refusing every outside request, and counts
// the tries so a test can check there were none.
function goOffline({ log = console } = {}) {
  const real = globalThis.fetch;
  const tried = [];
  globalThis.fetch = async input => {
    const { hostname } = new URL(typeof input === 'string' || input instanceof URL ? input : input.url);
    tried.push(hostname);
    log.error(`Demo: blocked a request to ${hostname}`);
    throw new Error('The demo makes no outside requests');
  };
  return { tried, restore: () => { globalThis.fetch = real; } };
}

module.exports = { goOffline };
