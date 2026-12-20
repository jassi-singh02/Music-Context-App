-- Up Migration

-- Round 6c: the Listened pile. Last.fm's cover for each library row (the
-- pile shows it before any Deezer or MusicBrainz lookup), and the names you
-- dismissed from the pile, stored on normalized keys because a dismissed
-- album has no album row.
ALTER TABLE lastfm_library ADD COLUMN image_url text;

CREATE TABLE pile_dismissals (
  id                   bigserial PRIMARY KEY,
  artist_key           text NOT NULL,
  title_key            text NOT NULL,
  artist               text NOT NULL,       -- as shown, for the Archive list
  title                text NOT NULL,
  dismissed_at         timestamptz NOT NULL DEFAULT now(),
  UNIQUE (artist_key, title_key)
);

-- Down Migration

DROP TABLE pile_dismissals;
ALTER TABLE lastfm_library DROP COLUMN image_url;
