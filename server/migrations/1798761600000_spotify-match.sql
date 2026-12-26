-- Up Migration

-- Exact Spotify albums (Phase 3, S1). spotify_id already exists (unused).
-- spotify_match: how the id was found.
--   exact  : UPC, or an exact artist + title match
--   guess  : Spotify's best search result
--   manual : picked by you; with spotify_id NULL it means "Not on Spotify".
--            Automatic lookups never change a manual row.
--   none   : nothing found (checked again after 30 days)
--   NULL   : not checked yet
-- Only ids are kept: Spotify's terms forbid storing copies of its data.
ALTER TABLE albums
  ADD COLUMN spotify_match text CHECK (spotify_match IN ('exact', 'guess', 'manual', 'none')),
  ADD COLUMN spotify_checked_at timestamptz;

-- A guess (or two rows for one work) can share a Spotify album, so the id
-- stops being unique.
ALTER TABLE albums DROP CONSTRAINT IF EXISTS albums_spotify_id_key;
CREATE INDEX albums_spotify_id_idx ON albums (spotify_id);

-- Down Migration

DROP INDEX albums_spotify_id_idx;
UPDATE albums SET spotify_id = NULL;
ALTER TABLE albums ADD CONSTRAINT albums_spotify_id_key UNIQUE (spotify_id);
ALTER TABLE albums
  DROP COLUMN spotify_checked_at,
  DROP COLUMN spotify_match;
