-- Up Migration

-- Your whole Last.fm album library (user.getTopAlbums, all time), refreshed
-- daily. Keys use the same normalization as albums (lowercase, edition
-- suffix stripped), so edition variants of one album share a key and their
-- plays add up.
CREATE TABLE lastfm_library (
  id                   bigserial PRIMARY KEY,
  artist               text NOT NULL,
  title                text NOT NULL,
  artist_key           text NOT NULL,
  title_key            text NOT NULL,
  playcount            integer NOT NULL CHECK (playcount >= 0),
  track_count          integer,             -- from album.getInfo, fetched only for shelf albums
  synced_at            timestamptz NOT NULL,
  UNIQUE (artist, title)
);
CREATE INDEX lastfm_library_key_idx ON lastfm_library (artist_key, title_key);
CREATE INDEX lastfm_library_title_idx ON lastfm_library (title_key);

-- Extra Last.fm names whose plays count for an album: remembered from saves
-- on History, or linked by hand ("link Last.fm plays").
CREATE TABLE lastfm_aliases (
  album_id             bigint NOT NULL REFERENCES albums (id) ON DELETE CASCADE,
  artist_key           text NOT NULL,
  title_key            text NOT NULL,
  created_at           timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (album_id, artist_key, title_key)
);

-- One row: when the library last synced. Plays are hidden until the first
-- sync finishes, so a missing count never reads as "New to you".
CREATE TABLE lastfm_sync (
  id                   smallint PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  started_at           timestamptz,
  finished_at          timestamptz,
  album_count          integer,
  error                text
);
INSERT INTO lastfm_sync (id) VALUES (1);

-- Down Migration
DROP TABLE lastfm_sync;
DROP TABLE lastfm_aliases;
DROP TABLE lastfm_library;
