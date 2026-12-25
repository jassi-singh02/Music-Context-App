-- Up Migration

-- The names an artist records under (members, bands, performance names), from
-- MusicBrainz: [{ mbid, name, role }]. circle_version: the collector version
-- that filled it (0 = not yet), so a better collector checks again.
ALTER TABLE artists
  ADD COLUMN circle jsonb,
  ADD COLUMN circle_version integer NOT NULL DEFAULT 0;

-- Down Migration

ALTER TABLE artists
  DROP COLUMN circle_version,
  DROP COLUMN circle;
