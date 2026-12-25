// Personal tags (round 6d): pure rules (names, match keys, the typo check)
// and the database store. Tags belong to albums in the Collection; archived
// albums keep theirs.
const { ValidationError } = require('./shelf-rules');
const { dropTagFromShelves, mergeTagInShelves, renameTagInShelves, isPinOf } = require('./saved-shelves');

// Removes tags no album carries any more, unless a saved shelf's rules still
// name them (an emptied pinned shelf stays saved, just hidden).
const PRUNE_TAGS_SQL = `
  DELETE FROM tags t
  WHERE NOT EXISTS (SELECT 1 FROM album_tags x WHERE x.tag_id = t.id)
    AND NOT EXISTS (SELECT 1 FROM saved_shelves s WHERE s.filters->'tag' ? t.id::text)`;

const MAX_TAG_LENGTH = 40;
const MAX_TAGS_PER_REQUEST = 20;

// Spaces collapsed, trimmed; at most 40 characters (counted as code points,
// like Postgres's char_length). Throws ValidationError.
function cleanTagName(value) {
  if (typeof value !== 'string') throw new ValidationError('A tag must be text');
  const name = value.replace(/\s+/g, ' ').trim();
  if (!name) throw new ValidationError('A tag can’t be empty');
  if (name.includes(',')) throw new ValidationError('A tag can’t contain a comma');
  if ([...name].length > MAX_TAG_LENGTH) throw new ValidationError(`A tag must be ${MAX_TAG_LENGTH} characters or fewer`);
  if (!tagKey(name)) throw new ValidationError('A tag needs at least one letter, number or symbol');
  return name;
}

// The key two tags are matched on: lowercase, with spaces, hyphens, dashes,
// apostrophes, periods and underscores removed, and accents stripped from
// Latin letters only (Japanese kana keep their marks: が stays が). Symbols
// such as & and emoji stay.
function tagKey(name) {
  return String(name)
    .normalize('NFD')
    .replace(/(\p{Script=Latin})\p{M}+/gu, '$1')
    .normalize('NFC')
    .toLowerCase()
    .replace(/[\s\-‐‑‒–—―'’‘ʼ`´._]/gu, '');
}

// Levenshtein distance over code points.
function editDistance(a, b) {
  const x = [...a];
  const y = [...b];
  let prev = Array.from({ length: y.length + 1 }, (_, j) => j);
  for (let i = 1; i <= x.length; i++) {
    const row = [i];
    for (let j = 1; j <= y.length; j++) {
      row[j] = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + (x[i - 1] === y[j - 1] ? 0 : 1));
    }
    prev = row;
  }
  return prev[y.length];
}

// How far apart two keys may be and still count as a likely typo, by the
// shorter key's length: very short keys never do ("sad" and "mad" are
// different tags), 4–5 characters allow one edit, longer ones two.
function typoAllowance(a, b) {
  const shorter = Math.min([...a].length, [...b].length);
  if (shorter <= 3) return 0;
  return shorter <= 5 ? 1 : 2;
}

// The existing tag a new key is probably a typo of, or null. tags: [{ key, ... }].
// The same key is not a typo (it's the same tag).
function closestTag(key, tags) {
  let best = null;
  for (const tag of tags) {
    if (tag.key === key) continue;
    const distance = editDistance(key, tag.key);
    if (distance === 0 || distance > typoAllowance(key, tag.key)) continue;
    if (!best || distance < best.distance) best = { tag, distance };
  }
  return best ? best.tag : null;
}

// Tag names sent with Collect: a list of strings, commas splitting further.
// Cleaned and de-duplicated by key (first spelling kept).
function parseTagNames(value) {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) throw new ValidationError('tags must be a list of names');
  const names = value.flatMap(v => (typeof v === 'string' ? v.split(',') : [v]))
    .filter(v => typeof v !== 'string' || v.trim() !== '');
  const seen = new Set();
  const out = [];
  for (const raw of names) {
    const name = cleanTagName(raw);
    const key = tagKey(name);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(name);
  }
  if (out.length > MAX_TAGS_PER_REQUEST) throw new ValidationError(`At most ${MAX_TAGS_PER_REQUEST} tags at once`);
  return out;
}

const toTag = row => ({ id: Number(row.id), name: row.name });

function createTagStore(db) {
  // Every tag A–Z with how many Collection albums carry it, and the saved
  // shelf that pins it (rules: exactly this tag), if any.
  async function list() {
    const shelves = (await db.query('SELECT id, name, filters FROM saved_shelves')).rows;
    const { rows } = await db.query(
      `SELECT t.id, t.name, t.match_key,
              count(s.id) FILTER (WHERE s.archived_at IS NULL)::int AS count
       FROM tags t
       LEFT JOIN album_tags x ON x.tag_id = t.id
       LEFT JOIN shelf_entries s ON s.album_id = x.album_id
       GROUP BY t.id
       ORDER BY lower(t.name), t.id`,
    );
    return rows.map(row => {
      const pin = shelves.find(s => isPinOf(s.filters, row.id));
      return { ...toTag(row), count: row.count, pinnedShelf: pin ? { id: Number(pin.id), name: pin.name } : null };
    });
  }

  // What adding this name would do: { name, key, existing } when its key is
  // taken, { name, key, suggestion } when it's close to another tag, else { name, key }.
  async function check(rawName) {
    const name = cleanTagName(rawName);
    const key = tagKey(name);
    const { rows } = await db.query('SELECT id, name, match_key FROM tags');
    const tags = rows.map(row => ({ ...toTag(row), key: row.match_key }));
    const existing = tags.find(t => t.key === key);
    if (existing) return { name, key, existing: toTag(existing) };
    const suggestion = closestTag(key, tags);
    return suggestion ? { name, key, suggestion: toTag(suggestion) } : { name, key };
  }

  async function findOrCreate(client, rawName) {
    const name = cleanTagName(rawName);
    const key = tagKey(name);
    const inserted = await client.query(
      'INSERT INTO tags (name, match_key) VALUES ($1, $2) ON CONFLICT (match_key) DO NOTHING RETURNING id, name',
      [name, key],
    );
    if (inserted.rows[0]) return toTag(inserted.rows[0]);
    return toTag((await client.query('SELECT id, name FROM tags WHERE match_key = $1', [key])).rows[0]);
  }

  async function forAlbum(albumId, client = db) {
    const { rows } = await client.query(
      `SELECT t.id, t.name FROM album_tags x JOIN tags t ON t.id = x.tag_id
       WHERE x.album_id = $1 ORDER BY lower(t.name), t.id`,
      [albumId],
    );
    return rows.map(toTag);
  }

  async function pruneOrphans(client) {
    await client.query(PRUNE_TAGS_SQL);
  }

  // Tags the album by name (Collect, inside its transaction).
  // Returns the ids of the tags newly put on the album (for Undo).
  async function attachNames(client, albumId, names) {
    const added = [];
    for (const name of names) {
      const tag = await findOrCreate(client, name);
      const { rowCount } = await client.query(
        'INSERT INTO album_tags (album_id, tag_id) VALUES ($1, $2) ON CONFLICT DO NOTHING', [albumId, tag.id],
      );
      if (rowCount) added.push(Number(tag.id));
    }
    return added;
  }

  // The entry's album, if it's in the Collection (locked for the change).
  async function collectionAlbum(client, entryId) {
    const { rows } = await client.query(
      'SELECT album_id FROM shelf_entries WHERE id = $1 AND archived_at IS NULL FOR UPDATE', [entryId],
    );
    return rows[0] ? Number(rows[0].album_id) : null;
  }

  // Album page: add one tag by name. Returns the album's tags, or null when
  // the entry isn't in the Collection.
  async function addToEntry(entryId, rawName) {
    return db.transaction(async client => {
      const albumId = await collectionAlbum(client, entryId);
      if (albumId === null) return null;
      await attachNames(client, albumId, [rawName]);
      return forAlbum(albumId, client);
    });
  }

  // Album page: remove one tag; a tag no album uses any more goes too.
  async function removeFromEntry(entryId, tagId) {
    return db.transaction(async client => {
      const albumId = await collectionAlbum(client, entryId);
      if (albumId === null) return null;
      await client.query('DELETE FROM album_tags WHERE album_id = $1 AND tag_id = $2', [albumId, tagId]);
      await pruneOrphans(client);
      return forAlbum(albumId, client);
    });
  }

  // Renames a tag. Onto another tag's key: without merge, returns
  // { conflict, albums } (Collection albums that would change); with merge,
  // moves every album onto that tag (keeping its spelling) and deletes this one.
  // Returns null if the tag doesn't exist.
  async function rename(id, rawName, { merge = false } = {}) {
    const name = cleanTagName(rawName);
    const key = tagKey(name);
    return db.transaction(async client => {
      const tag = (await client.query('SELECT id, name FROM tags WHERE id = $1 FOR UPDATE', [id])).rows[0];
      if (!tag) return null;
      const other = (await client.query('SELECT id, name FROM tags WHERE match_key = $1 AND id <> $2', [key, id])).rows[0];
      if (!other) {
        const { rows } = await client.query('UPDATE tags SET name = $2, match_key = $3 WHERE id = $1 RETURNING id, name', [id, name, key]);
        await renameTagInShelves(client, id, tag.name, name);
        return { tag: toTag(rows[0]) };
      }
      if (!merge) {
        const { rows } = await client.query(
          `SELECT count(*)::int AS n FROM album_tags x JOIN shelf_entries s ON s.album_id = x.album_id
           WHERE x.tag_id = $1 AND s.archived_at IS NULL`,
          [id],
        );
        return { conflict: toTag(other), albums: rows[0].n };
      }
      await client.query(
        `INSERT INTO album_tags (album_id, tag_id, created_at)
         SELECT album_id, $2, created_at FROM album_tags WHERE tag_id = $1
         ON CONFLICT DO NOTHING`,
        [id, other.id],
      );
      await mergeTagInShelves(client, id, Number(other.id));
      await client.query('DELETE FROM tags WHERE id = $1', [id]);
      return { tag: toTag(other), merged: true };
    });
  }

  // Deletes a tag from every album and every saved shelf's rules (a shelf
  // left with no rules goes too). Returns true if it existed.
  async function remove(id) {
    return db.transaction(async client => {
      const { rowCount } = await client.query('DELETE FROM tags WHERE id = $1', [id]);
      if (rowCount) await dropTagFromShelves(client, id);
      return rowCount > 0;
    });
  }

  return { list, check, forAlbum, attachNames, addToEntry, removeFromEntry, rename, remove, pruneOrphans };
}

module.exports = {
  MAX_TAG_LENGTH, PRUNE_TAGS_SQL, cleanTagName, tagKey, editDistance, closestTag, parseTagNames, createTagStore,
};
