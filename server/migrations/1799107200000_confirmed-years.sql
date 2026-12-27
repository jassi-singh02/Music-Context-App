-- Up Migration

-- Years (D3): an album shows a year only once a source confirms it.
-- year_source says which: wikipedia (the matched article's infobox date,
-- which the album page shows too) or musicbrainz (the release group's first
-- release date, used when the article has none). Deezer's date is often a reissue's, so it's kept in
-- deezer_year for reference and never shown. year_checked_at: when the
-- daily check last looked and found nothing (it looks again after 30 days;
-- a failed lookup isn't recorded, so it's tried the next night).
ALTER TABLE albums
  ADD COLUMN year_source text CHECK (year_source IN ('musicbrainz', 'wikipedia')),
  ADD COLUMN deezer_year smallint,
  ADD COLUMN year_checked_at timestamptz;

-- What's in year now is Deezer's date, or the earlier of Deezer's and
-- MusicBrainz's. Keep it as Deezer's for albums Deezer matched.
UPDATE albums SET deezer_year = year WHERE deezer_id IS NOT NULL;

-- Confirm from what the writeups already stored: Wikipedia's infobox date first...
UPDATE albums a SET year = w.y, year_source = 'wikipedia'
  FROM (SELECT album_id, substring(facts->'record'->>'released' FROM '^[12][0-9]{3}')::smallint AS y
          FROM album_writeups WHERE source = 'wikipedia' AND status = 'ok') w
 WHERE w.album_id = a.id AND w.y IS NOT NULL;

-- ...then MusicBrainz's first release date.
UPDATE albums a SET year = w.y, year_source = 'musicbrainz'
  FROM (SELECT album_id, substring(facts->>'firstReleaseDate' FROM '^[12][0-9]{3}')::smallint AS y
          FROM album_writeups WHERE source = 'musicbrainz' AND status = 'ok') w
 WHERE w.album_id = a.id AND w.y IS NOT NULL AND a.year_source IS NULL;

-- Everything else waits for a source (the nightly check, or the next writeups run).
UPDATE albums SET year = NULL WHERE year_source IS NULL;

-- Down Migration

UPDATE albums SET year = COALESCE(year, deezer_year);
ALTER TABLE albums DROP COLUMN year_checked_at, DROP COLUMN deezer_year, DROP COLUMN year_source;
