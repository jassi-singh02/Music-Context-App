-- Up Migration

-- Round 6: one Collection. An album is in the Collection when its shelf
-- entry isn't archived; queued_at stays as the queue tag. No rows change.
DROP INDEX IF EXISTS shelf_entries_collection_idx;
ALTER TABLE shelf_entries DROP COLUMN collection_position;
CREATE INDEX shelf_entries_live_idx ON shelf_entries (added_at) WHERE archived_at IS NULL;

-- Down Migration

-- Every live entry goes back into the old collection, in the order added.
DROP INDEX IF EXISTS shelf_entries_live_idx;
ALTER TABLE shelf_entries ADD COLUMN collection_position integer;
WITH ordered AS (
  SELECT id, row_number() OVER (ORDER BY added_at, id) AS position
  FROM shelf_entries WHERE archived_at IS NULL
)
UPDATE shelf_entries s SET collection_position = o.position FROM ordered o WHERE s.id = o.id;
CREATE INDEX shelf_entries_collection_idx ON shelf_entries (collection_position) WHERE collection_position IS NOT NULL AND archived_at IS NULL;
