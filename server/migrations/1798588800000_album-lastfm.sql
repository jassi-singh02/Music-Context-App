-- Up Migration

-- Design pass (Dec 2026): what all Last.fm listeners play, for the album
-- page's "Everyone" lane. listeners/playcount are the album's totals; tracks
-- is [{ title, plays }] in tracklist order, every Last.fm spelling of a track
-- added up (plays is null when Last.fm has no spelling of it). Fetched on
-- first view and refreshed after 30 days; status 'none' when Last.fm doesn't
-- know the album or artist.
CREATE TABLE album_lastfm (
  album_id   bigint PRIMARY KEY REFERENCES albums (id) ON DELETE CASCADE,
  status     text NOT NULL CHECK (status IN ('ok', 'none', 'error')),
  listeners  bigint,
  playcount  bigint,
  tracks     jsonb NOT NULL DEFAULT '[]',
  error      text,
  fetched_at timestamptz NOT NULL DEFAULT now()
);

-- Down Migration

DROP TABLE album_lastfm;
