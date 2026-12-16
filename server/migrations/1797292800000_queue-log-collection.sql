-- Up Migration

-- Round 5 (Dec 15): status + favorite + deep_dive become three independent
-- things. Queue = queued_at set. Collection = collection_position set.
-- Listened = has log entries (and, from slice 1e, Last.fm plays).
ALTER TABLE shelf_entries
  ADD COLUMN queued_at timestamptz,
  ADD COLUMN collection_position integer;

-- To Listen and Deep Dive both become the queue.
UPDATE shelf_entries SET queued_at = added_at WHERE status = 'to_listen' OR deep_dive;

-- Favorites become the collection, in their order. Archived favorites (their
-- position was cleared on archive) go after the rest.
WITH ordered AS (
  SELECT id, row_number() OVER (ORDER BY archived_at IS NOT NULL, favorite_position NULLS LAST, added_at) AS position
  FROM shelf_entries WHERE favorite
)
UPDATE shelf_entries s SET collection_position = o.position FROM ordered o WHERE s.id = o.id;

-- Log entries may be undated ("heard before").
ALTER TABLE log_entries ALTER COLUMN listened_on DROP NOT NULL, ALTER COLUMN listened_on DROP DEFAULT;

-- Done without a log entry: one undated entry, so nothing marked heard becomes "not listened".
INSERT INTO log_entries (shelf_entry_id, listened_on)
SELECT s.id, NULL FROM shelf_entries s
WHERE s.status = 'done' AND NOT EXISTS (SELECT 1 FROM log_entries l WHERE l.shelf_entry_id = s.id);

DROP INDEX shelf_entries_status_idx;
ALTER TABLE shelf_entries
  DROP COLUMN status,
  DROP COLUMN favorite,
  DROP COLUMN favorite_position,
  DROP COLUMN deep_dive,
  DROP COLUMN done_at;
DROP TYPE shelf_status;

CREATE INDEX shelf_entries_queue_idx ON shelf_entries (queued_at DESC) WHERE queued_at IS NOT NULL AND archived_at IS NULL;
CREATE INDEX shelf_entries_collection_idx ON shelf_entries (collection_position) WHERE collection_position IS NOT NULL AND archived_at IS NULL;

-- Down Migration
-- Lossy: undated log entries can't go back (the old model required a date), so they are deleted.
DROP INDEX shelf_entries_collection_idx;
DROP INDEX shelf_entries_queue_idx;
CREATE TYPE shelf_status AS ENUM ('to_listen', 'done');
ALTER TABLE shelf_entries
  ADD COLUMN status shelf_status NOT NULL DEFAULT 'to_listen',
  ADD COLUMN favorite boolean NOT NULL DEFAULT false,
  ADD COLUMN favorite_position integer,
  ADD COLUMN deep_dive boolean NOT NULL DEFAULT false,
  ADD COLUMN done_at timestamptz;
UPDATE shelf_entries SET
  status = CASE WHEN queued_at IS NOT NULL THEN 'to_listen'::shelf_status ELSE 'done'::shelf_status END,
  favorite = collection_position IS NOT NULL,
  favorite_position = collection_position;
DELETE FROM log_entries WHERE listened_on IS NULL;
ALTER TABLE log_entries ALTER COLUMN listened_on SET DEFAULT CURRENT_DATE, ALTER COLUMN listened_on SET NOT NULL;
ALTER TABLE shelf_entries DROP COLUMN queued_at, DROP COLUMN collection_position;
CREATE INDEX shelf_entries_status_idx ON shelf_entries (status) WHERE archived_at IS NULL;
