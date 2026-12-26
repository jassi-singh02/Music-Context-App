// Saved shelves (round 6e): any combination of Browse all's filters, saved
// with a sort as a row on the Shelves page. Pure rules (validation, the
// canonical form two shelves are compared in) and the database store.
const { ValidationError } = require('./shelf-rules');

// Browse all's filter keys and sorts, as in shared/shelf-rules.mjs (a test
// keeps the two in step). A minus in front reverses a sort: "-year".
const FILTER_KEYS = ['tag', 'energy', 'feel', 'queue', 'rated', 'rating', 'reviewed', 'source', 'style', 'decade', 'country', 'artist', 'label'];
const STYLES = ['ledge', 'spines'];
const SORTS = ['plays', 'added', 'year', 'artist', 'rating', 'logged', 'lastListened', 'tagged',
  'title', 'style', 'label', 'country', 'energy', 'feel'];
const MAX_NAME = 60;
const MAX_VALUES = 50;
const MAX_VALUE_LENGTH = 200;
const TAG_ID = /^\d{1,12}$/;

// Keys in a fixed order, values sorted and unique, empty lists dropped: two
// shelves have the same rules exactly when their canonical forms match.
function canonicalFilters(filters) {
  const out = {};
  for (const key of FILTER_KEYS) {
    const values = [...new Set(filters[key] || [])].sort();
    if (values.length) out[key] = values;
  }
  return out;
}

const sameRules = (a, b) => JSON.stringify(canonicalFilters(a)) === JSON.stringify(canonicalFilters(b));
const hasRules = filters => Object.keys(canonicalFilters(filters)).length > 0;

function parseFilters(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new ValidationError('filters must be an object');
  for (const key of Object.keys(value)) {
    if (!FILTER_KEYS.includes(key)) throw new ValidationError(`Unknown filter: ${key}`);
    const values = value[key];
    if (!Array.isArray(values) || values.length > MAX_VALUES
      || !values.every(v => typeof v === 'string' && v.length > 0 && v.length <= MAX_VALUE_LENGTH)) {
      throw new ValidationError(`Filter ${key} must be a list of up to ${MAX_VALUES} values`);
    }
    if (key === 'tag' && !values.every(v => TAG_ID.test(v))) throw new ValidationError('Tag filters are tag ids');
  }
  const filters = canonicalFilters(value);
  if (!hasRules(filters)) throw new ValidationError('A shelf needs at least one filter');
  return filters;
}

function parseName(value) {
  if (typeof value !== 'string') throw new ValidationError('A shelf needs a name');
  const name = value.replace(/\s+/g, ' ').trim();
  if (!name) throw new ValidationError('A shelf needs a name');
  if ([...name].length > MAX_NAME) throw new ValidationError(`A shelf name must be ${MAX_NAME} characters or fewer`);
  return name;
}

function parseSort(value) {
  if (typeof value !== 'string' || !SORTS.includes(value.replace(/^-/, ''))) throw new ValidationError('Unknown sort');
  return value;
}

function parseStyle(value) {
  if (!STYLES.includes(value)) throw new ValidationError('A shelf is drawn as a ledge or as spines');
  return value;
}

// { name, filters, sort, style } for a new shelf; with partial, only the fields given.
function parseShelfInput(body = {}, { partial = false } = {}) {
  const out = {};
  if (!partial || body.name !== undefined) out.name = parseName(body.name);
  if (!partial || body.filters !== undefined) out.filters = parseFilters(body.filters);
  if (!partial || body.sort !== undefined) out.sort = parseSort(body.sort ?? 'added');
  if (!partial || body.style !== undefined) out.style = parseStyle(body.style ?? 'ledge');
  if (partial && Object.keys(out).length === 0) throw new ValidationError('Nothing to update');
  return out;
}

// The shelf a pinned tag is: its only rule is that one tag.
const isPinOf = (filters, tagId) => {
  const keys = Object.keys(filters);
  return keys.length === 1 && keys[0] === 'tag' && filters.tag.length === 1 && filters.tag[0] === String(tagId);
};

const toShelf = row => ({ id: Number(row.id), name: row.name, filters: row.filters, sort: row.sort, style: row.style, position: row.position });

function createSavedShelves(db) {
  async function list(client = db) {
    const { rows } = await client.query('SELECT * FROM saved_shelves ORDER BY position, id');
    return rows.map(toShelf);
  }

  // Tag ids in the rules must exist.
  async function checkTags(client, filters) {
    const ids = filters.tag || [];
    if (!ids.length) return;
    const { rows } = await client.query('SELECT count(*)::int AS n FROM tags WHERE id = ANY($1::bigint[])', [ids]);
    if (rows[0].n !== ids.length) throw new ValidationError('One of those tags no longer exists. Reload and try again.');
  }

  // Returns { shelf } or { duplicate } when another shelf has the same rules.
  async function create(input) {
    return db.transaction(async client => {
      await client.query('LOCK TABLE saved_shelves IN SHARE ROW EXCLUSIVE MODE');
      await checkTags(client, input.filters);
      const duplicate = (await list(client)).find(s => sameRules(s.filters, input.filters));
      if (duplicate) return { duplicate };
      const { rows } = await client.query(
        `INSERT INTO saved_shelves (name, filters, sort, style, position)
         VALUES ($1, $2, $3, $4, COALESCE((SELECT max(position) + 1 FROM saved_shelves), 0)) RETURNING *`,
        [input.name, JSON.stringify(input.filters), input.sort, input.style],
      );
      return { shelf: toShelf(rows[0]) };
    });
  }

  // Returns { shelf }, { duplicate }, or null when the shelf doesn't exist.
  async function update(id, patch) {
    return db.transaction(async client => {
      await client.query('LOCK TABLE saved_shelves IN SHARE ROW EXCLUSIVE MODE');
      const shelves = await list(client);
      const current = shelves.find(s => s.id === id);
      if (!current) return null;
      const next = { ...current, ...patch };
      if (patch.filters) {
        await checkTags(client, patch.filters);
        const duplicate = shelves.find(s => s.id !== id && sameRules(s.filters, patch.filters));
        if (duplicate) return { duplicate };
      }
      const { rows } = await client.query(
        'UPDATE saved_shelves SET name = $2, filters = $3, sort = $4, style = $5 WHERE id = $1 RETURNING *',
        [id, next.name, JSON.stringify(next.filters), next.sort, next.style],
      );
      return { shelf: toShelf(rows[0]) };
    });
  }

  async function remove(id) {
    const { rowCount } = await db.query('DELETE FROM saved_shelves WHERE id = $1', [id]);
    return rowCount > 0;
  }

  // ids: every saved shelf, in the new order. False if the set doesn't match.
  async function reorder(ids) {
    return db.transaction(async client => {
      await client.query('LOCK TABLE saved_shelves IN SHARE ROW EXCLUSIVE MODE');
      const current = (await list(client)).map(s => s.id);
      if (current.length !== ids.length || !current.every(id => ids.includes(id))) return false;
      for (const [position, id] of ids.entries()) {
        await client.query('UPDATE saved_shelves SET position = $2 WHERE id = $1', [id, position]);
      }
      return true;
    });
  }

  return { list, create, update, remove, reorder };
}

// Keeping rules in step with tags (called inside the tag change's transaction).
// A deleted tag leaves every shelf's rules; a shelf left without rules goes.
async function dropTagFromShelves(client, tagId) {
  const { rows } = await client.query(`SELECT * FROM saved_shelves WHERE filters->'tag' ? $1`, [String(tagId)]);
  for (const row of rows) {
    const filters = canonicalFilters({ ...row.filters, tag: row.filters.tag.filter(v => v !== String(tagId)) });
    if (hasRules(filters)) await client.query('UPDATE saved_shelves SET filters = $2 WHERE id = $1', [row.id, JSON.stringify(filters)]);
    else await client.query('DELETE FROM saved_shelves WHERE id = $1', [row.id]);
  }
}

// A merged tag's id becomes the surviving tag's. Two shelves that end up
// with the same rules are kept (both were yours); the next edit dedupes.
async function mergeTagInShelves(client, fromId, toId) {
  const { rows } = await client.query(`SELECT * FROM saved_shelves WHERE filters->'tag' ? $1`, [String(fromId)]);
  for (const row of rows) {
    const filters = canonicalFilters({ ...row.filters, tag: row.filters.tag.map(v => (v === String(fromId) ? String(toId) : v)) });
    await client.query('UPDATE saved_shelves SET filters = $2 WHERE id = $1', [row.id, JSON.stringify(filters)]);
  }
}

// A pinned tag's shelf follows a rename while it still carries the old name.
async function renameTagInShelves(client, tagId, oldName, newName) {
  const { rows } = await client.query('SELECT * FROM saved_shelves WHERE name = $1', [oldName]);
  for (const row of rows) {
    if (isPinOf(row.filters, tagId)) await client.query('UPDATE saved_shelves SET name = $2 WHERE id = $1', [row.id, newName.slice(0, MAX_NAME)]);
  }
}

module.exports = {
  FILTER_KEYS, SORTS, STYLES, canonicalFilters, sameRules, parseShelfInput, isPinOf, createSavedShelves,
  dropTagFromShelves, mergeTagInShelves, renameTagInShelves,
};
