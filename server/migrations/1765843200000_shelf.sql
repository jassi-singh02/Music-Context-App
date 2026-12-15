-- Up Migration

-- Every album the app knows about: one row per work (release group), not per
-- edition. Classical: one row per recording.
CREATE TABLE albums (
  id                   bigserial PRIMARY KEY,
  artist               text NOT NULL,
  title                text NOT NULL,
  -- Normalized forms (lowercase, edition suffixes stripped) for de-duplication.
  artist_key           text NOT NULL,
  title_key            text NOT NULL,
  year                 smallint,
  cover_url            text,
  country              text,                -- ISO 3166-1 code, from MusicBrainz artist area
  deezer_id            bigint UNIQUE,
  musicbrainz_id       uuid UNIQUE,         -- release group MBID
  spotify_id           text UNIQUE,
  upc                  text,
  performers           text,                -- classical: orchestra/conductor/soloists
  tracklist            jsonb,               -- [{ position, title, duration }]
  verified             boolean NOT NULL DEFAULT false,
  created_at           timestamptz NOT NULL DEFAULT now(),
  updated_at           timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX albums_key_idx ON albums (artist_key, title_key);

CREATE TYPE shelf_status AS ENUM ('to_listen', 'done');
CREATE TYPE source_type AS ENUM (
  'friend', 'publication', 'chart', 'forum', 'radio', 'video', 'social',
  'shazam', 'ai_rec', 'lastfm', 'manual'
);

-- Your relationship to an album. One per album; archived_at is a soft delete.
CREATE TABLE shelf_entries (
  id                   bigserial PRIMARY KEY,
  album_id             bigint NOT NULL UNIQUE REFERENCES albums (id) ON DELETE CASCADE,
  status               shelf_status NOT NULL DEFAULT 'to_listen',
  favorite             boolean NOT NULL DEFAULT false,
  favorite_position    integer,
  deep_dive            boolean NOT NULL DEFAULT false,
  source_type          source_type NOT NULL DEFAULT 'manual',
  source_detail        text CHECK (char_length(source_detail) <= 200),
  capture_note         text CHECK (char_length(capture_note) <= 2000),
  match_candidates     jsonb,               -- unverified automatic saves: candidates to pick from
  added_at             timestamptz NOT NULL DEFAULT now(),
  done_at              timestamptz,
  archived_at          timestamptz,
  updated_at           timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX shelf_entries_status_idx ON shelf_entries (status) WHERE archived_at IS NULL;

-- The listening timeline: one row per listen or new thought. New thoughts are
-- new rows; earlier rows stay.
CREATE TABLE log_entries (
  id                   bigserial PRIMARY KEY,
  shelf_entry_id       bigint NOT NULL REFERENCES shelf_entries (id) ON DELETE CASCADE,
  listened_on          date NOT NULL DEFAULT CURRENT_DATE,
  rating               numeric(3, 1) CHECK (rating BETWEEN 0.5 AND 10 AND rating * 2 = trunc(rating * 2)),
  note                 text CHECK (char_length(note) <= 10000),
  created_at           timestamptz NOT NULL DEFAULT now(),
  updated_at           timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX log_entries_shelf_idx ON log_entries (shelf_entry_id, listened_on DESC, created_at DESC);

-- Down Migration
DROP TABLE log_entries;
DROP TABLE shelf_entries;
DROP TYPE source_type;
DROP TYPE shelf_status;
DROP TABLE albums;
