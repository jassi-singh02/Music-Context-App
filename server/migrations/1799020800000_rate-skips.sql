-- Up Migration

-- Rate your Collection (D2): when you last skipped this album in the rating
-- pass. Skipped albums wait at the back of the line, oldest skip first;
-- skipping again moves an album to the back once more. NULL: not skipped.
ALTER TABLE shelf_entries ADD COLUMN rate_skipped_at timestamptz;

-- Down Migration

ALTER TABLE shelf_entries DROP COLUMN rate_skipped_at;
