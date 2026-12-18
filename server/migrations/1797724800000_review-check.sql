-- Up Migration

-- "Check reviews": a web-searched summary of what critics said, stored on
-- the album and only ever refreshed by the Re-check button.
ALTER TABLE albums
  ADD COLUMN review_check jsonb,
  ADD COLUMN review_checked_at timestamptz;

-- Web searches are billed per search, on top of tokens.
ALTER TABLE claude_usage
  ADD COLUMN web_searches integer NOT NULL DEFAULT 0;

-- Down Migration
ALTER TABLE claude_usage DROP COLUMN web_searches;
ALTER TABLE albums DROP COLUMN review_checked_at, DROP COLUMN review_check;
