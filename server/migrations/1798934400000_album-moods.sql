-- Up Migration

-- How an album feels, from its tracks' audio features (slice M1). Averages
-- over the album, 0-100.
--   status    ok   : scored
--             none : looked up, and there was too little to go on (checked
--                    again after 30 days)
--   A failed lookup writes nothing, so the next sweep tries again.
--   spotify_id: the Spotify album the scores are for. If the album's own
--             Spotify id changes, they no longer count.
CREATE TABLE album_moods (
  album_id bigint PRIMARY KEY REFERENCES albums (id) ON DELETE CASCADE,
  status text NOT NULL CHECK (status IN ('ok', 'none')),
  source text CHECK (source IN ('reccobeats', 'acousticbrainz')),
  energy smallint CHECK (energy BETWEEN 0 AND 100),
  valence smallint CHECK (valence BETWEEN 0 AND 100),
  danceability smallint CHECK (danceability BETWEEN 0 AND 100),
  acousticness smallint CHECK (acousticness BETWEEN 0 AND 100),
  instrumentalness smallint CHECK (instrumentalness BETWEEN 0 AND 100),
  tracks_measured smallint NOT NULL DEFAULT 0,
  tracks_total smallint,
  spotify_id text,
  checked_at timestamptz NOT NULL DEFAULT now(),
  CHECK (status = 'none' OR (source IS NOT NULL AND energy IS NOT NULL AND valence IS NOT NULL))
);

-- Down Migration

DROP TABLE album_moods;
