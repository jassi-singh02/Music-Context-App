-- Up Migration

-- Phase 3, S3: your Spotify login, shelves synced to playlists, and albums
-- saved to your Spotify library. Only ids are kept: Spotify's terms forbid
-- storing copies of its data. Disconnecting deletes the login and every
-- playlist and library id (the Developer Policy asks for that within 5 days).

-- One row, always there. status: disconnected | connected | expired (the
-- login lapsed or was revoked: syncing pauses until you reconnect).
-- paused_until: Spotify asked every call to wait (a 429); kept here so a
-- restart doesn't call again before then.
CREATE TABLE spotify_account (
  id                smallint PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  status            text NOT NULL DEFAULT 'disconnected' CHECK (status IN ('disconnected', 'connected', 'expired')),
  refresh_token     text,
  access_token      text,
  access_expires_at timestamptz,
  spotify_user_id   text,
  display_name      text,
  authorized_at     timestamptz,  -- the login lasts 180 days from here
  backfilled_at     timestamptz,  -- "Save my Collection to Spotify" ran
  paused_until      timestamptz,
  updated_at        timestamptz NOT NULL DEFAULT now()
);
INSERT INTO spotify_account (id) VALUES (1);

-- A shelf's playlist. shelf_key: queue, top, recent, rated, reviewed, stale,
-- partial or saved:<id>. picks: { "<albumId>": { album, pick, uri } }, the
-- track chosen for each album (the Spotify album id and pick it came from, so
-- an unchanged album needs no lookup). track_uris: the list last written.
-- unmatched: [{ id, artist, title }] left out because Spotify has no match.
-- removed_at: the playlist was deleted in Spotify; sync turned itself off.
CREATE TABLE shelf_playlists (
  shelf_key           text PRIMARY KEY,
  enabled             boolean NOT NULL DEFAULT false,
  spotify_playlist_id text,
  name                text,
  description         text,
  track_uris          jsonb NOT NULL DEFAULT '[]',
  picks               jsonb NOT NULL DEFAULT '{}',
  unmatched           jsonb NOT NULL DEFAULT '[]',
  album_count         integer NOT NULL DEFAULT 0,
  last_synced_at      timestamptz,
  last_error          text,
  removed_at          timestamptz,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now()
);

-- Albums the console means to have in your Spotify library: Collect adds a
-- row (want), undoing that Collect clears want. saved_spotify_id is what was
-- saved, so the same album is the one unsaved. One-way: nothing here reads
-- your Spotify library.
CREATE TABLE spotify_library (
  album_id         bigint PRIMARY KEY REFERENCES albums (id) ON DELETE CASCADE,
  want             boolean NOT NULL DEFAULT true,
  saved_spotify_id text,
  saved_at         timestamptz,
  error            text,
  updated_at       timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX spotify_library_todo_idx ON spotify_library (album_id)
  WHERE (want AND saved_at IS NULL) OR (NOT want AND saved_at IS NOT NULL);

-- Down Migration

DROP TABLE spotify_library;
DROP TABLE shelf_playlists;
DROP TABLE spotify_account;
