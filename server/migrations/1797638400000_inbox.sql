-- Up Migration

-- One weekly batch of recs, built from the past 7 days of listening.
CREATE TABLE inbox_batches (
  id                   bigserial PRIMARY KEY,
  week_start           date NOT NULL,
  week_end             date NOT NULL,
  through_line         text CHECK (char_length(through_line) <= 200),
  seed                 jsonb NOT NULL,      -- what the batch was built from, for display
  candidates           integer NOT NULL,
  kept                 integer NOT NULL,
  created_at           timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX inbox_batches_created_idx ON inbox_batches (created_at DESC);

ALTER TABLE recommendations
  ADD CONSTRAINT recommendations_inbox_batch_fk FOREIGN KEY (inbox_batch_id) REFERENCES inbox_batches (id) ON DELETE CASCADE;
CREATE INDEX recommendations_batch_idx ON recommendations (inbox_batch_id, position);

-- Single-row app settings.
CREATE TABLE settings (
  id                   integer PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  inbox_last_seen_at   timestamptz
);
INSERT INTO settings (id) VALUES (1);

-- Down Migration
DROP TABLE settings;
DROP INDEX recommendations_batch_idx;
ALTER TABLE recommendations DROP CONSTRAINT recommendations_inbox_batch_fk;
DROP TABLE inbox_batches;
