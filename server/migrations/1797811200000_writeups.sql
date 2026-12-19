-- Up Migration

-- What's been written about an album, fetched once from its sources and kept.
-- One row per album per source. status: ok, none (the source answered and has
-- nothing; only the Refresh link retries it) or error (retried quietly on the
-- next album page load). Discogs is never stored: its API terms limit caching
-- to six hours, so it is fetched live.
CREATE TABLE album_writeups (
  album_id             bigint NOT NULL REFERENCES albums (id) ON DELETE CASCADE,
  source               text NOT NULL CHECK (source IN ('musicbrainz', 'wikipedia', 'performer')),
  status               text NOT NULL CHECK (status IN ('ok', 'none', 'error')),
  error                text,
  source_url           text,
  source_revision      text,
  summary              text,
  reception            text,
  reception_heading    text,
  ratings              jsonb NOT NULL DEFAULT '[]',   -- [{ publication, score_text, score_value, score_max, url }]
  genres               jsonb NOT NULL DEFAULT '[]',   -- in the source's own order
  links                jsonb NOT NULL DEFAULT '{}',   -- wikidata, wikipediaTitle, discogsMasterId, allmusic, rym
  facts                jsonb NOT NULL DEFAULT '{}',   -- firstReleaseDate, matchedBy, performer mbid/name
  license_note         text,
  fetched_at           timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (album_id, source)
);

-- Artists (and classical performers), by MusicBrainz id: origin and the
-- Wikipedia summary, fetched once per artist however many albums they have.
CREATE TABLE artists (
  mbid                 uuid PRIMARY KEY,
  name                 text,
  type                 text,
  origin               text,
  origin_source        text CHECK (origin_source IN ('wikipedia', 'musicbrainz')),
  summary              text,
  source_url           text,
  source_revision      text,
  status               text NOT NULL CHECK (status IN ('ok', 'none', 'error')),
  error                text,
  fetched_at           timestamptz NOT NULL DEFAULT now()
);

-- The release group's first credited artist (the composer, for classical).
ALTER TABLE albums ADD COLUMN artist_mbid uuid;

-- Down Migration
ALTER TABLE albums DROP COLUMN artist_mbid;
DROP TABLE artists;
DROP TABLE album_writeups;
