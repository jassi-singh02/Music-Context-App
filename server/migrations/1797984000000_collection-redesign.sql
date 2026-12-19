-- Up Migration

-- Collection redesign: a hand-picked Top shelf (max 20, ordered), the
-- album's label (MusicBrainz, first official release), and your scrobble
-- history for "last played" and "tracks heard".
ALTER TABLE shelf_entries ADD COLUMN top_shelf_position integer;
CREATE UNIQUE INDEX shelf_entries_top_shelf_idx ON shelf_entries (top_shelf_position) WHERE top_shelf_position IS NOT NULL;

ALTER TABLE albums
  ADD COLUMN label text,
  ADD COLUMN label_checked_at timestamptz;

-- Every scrobble (user.getRecentTracks). Keys use the same normalization as
-- albums and lastfm_library, so they join the same way plays do.
CREATE TABLE scrobbles (
  id                   bigserial PRIMARY KEY,
  played_at            timestamptz NOT NULL,
  artist               text NOT NULL,
  album                text NOT NULL,
  track                text NOT NULL,
  artist_key           text NOT NULL,
  title_key            text NOT NULL,       -- the album's key
  track_key            text NOT NULL,
  UNIQUE (played_at, artist_key, track_key)
);
CREATE INDEX scrobbles_album_idx ON scrobbles (artist_key, title_key);

-- Backfill state: pages are read up to a fixed time (backfill_to), so page
-- numbers don't shift while it runs and an interrupted backfill resumes.
ALTER TABLE lastfm_sync
  ADD COLUMN scrobbles_backfill_to timestamptz,
  ADD COLUMN scrobbles_backfill_page integer,
  ADD COLUMN scrobbles_backfilled_at timestamptz,
  ADD COLUMN scrobbles_synced_at timestamptz;

-- Down Migration

ALTER TABLE lastfm_sync
  DROP COLUMN scrobbles_synced_at,
  DROP COLUMN scrobbles_backfilled_at,
  DROP COLUMN scrobbles_backfill_page,
  DROP COLUMN scrobbles_backfill_to;
DROP TABLE scrobbles;
ALTER TABLE albums DROP COLUMN label_checked_at, DROP COLUMN label;
DROP INDEX shelf_entries_top_shelf_idx;
ALTER TABLE shelf_entries DROP COLUMN top_shelf_position;
