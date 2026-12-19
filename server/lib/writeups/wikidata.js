// Wikidata entity JSON: its Wikipedia articles (English and others) and the Discogs master ID.
const { fetchJson, USER_AGENT } = require('../http');
const { wikipediaSitelinks } = require('./languages');

const QID = /^Q\d{1,12}$/;
const DISCOGS_MASTER = 'P1954';

async function getEntity(qid) {
  if (!QID.test(qid)) throw new Error('Invalid Wikidata id');
  const data = await fetchJson(`https://www.wikidata.org/wiki/Special:EntityData/${qid}.json`, {
    headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' },
  });
  // Merged items redirect, so the entity can come back under another id.
  const entity = data.entities?.[qid] || Object.values(data.entities || {})[0];
  if (!entity) return { enwikiTitle: null, sitelinks: {}, discogsMasterId: null };
  const master = entity.claims?.[DISCOGS_MASTER]?.[0]?.mainsnak?.datavalue?.value;
  return {
    enwikiTitle: entity.sitelinks?.enwiki?.title || null,
    sitelinks: wikipediaSitelinks(entity.sitelinks),
    discogsMasterId: typeof master === 'string' && /^\d{1,12}$/.test(master) ? master : null,
  };
}

module.exports = { getEntity };
