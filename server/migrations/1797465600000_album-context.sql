-- Up Migration

-- Claude's structured context for an album, generated once and kept. The
-- facts (country, year, tracklist) stay on albums; this holds the judgment.
CREATE TABLE album_context (
  album_id             bigint PRIMARY KEY REFERENCES albums (id) ON DELETE CASCADE,
  genres               text[] NOT NULL DEFAULT '{}',
  scene                text,
  era                  text,
  key_tracks           text[] NOT NULL DEFAULT '{}',   -- checked against the tracklist
  where_to_start       text,                           -- one of key_tracks
  why_it_matters       text,
  model                text NOT NULL,
  prompt_version       integer NOT NULL,
  created_at           timestamptz NOT NULL DEFAULT now()
);

-- Every Claude call, for checking monthly cost.
CREATE TABLE claude_usage (
  id                   bigserial PRIMARY KEY,
  kind                 text NOT NULL,                  -- context | recs | inbox | reviews | report
  album_id             bigint REFERENCES albums (id) ON DELETE SET NULL,
  model                text NOT NULL,
  input_tokens         integer NOT NULL DEFAULT 0,
  output_tokens        integer NOT NULL DEFAULT 0,
  cache_read_tokens    integer NOT NULL DEFAULT 0,
  cache_write_tokens   integer NOT NULL DEFAULT 0,
  created_at           timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX claude_usage_created_idx ON claude_usage (created_at);

-- Down Migration
DROP TABLE claude_usage;
DROP TABLE album_context;
