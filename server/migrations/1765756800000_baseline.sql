-- Up Migration
-- Baseline: proves migrations run against the database. Feature tables
-- (albums, shelf_entries) arrive in Phase 1.
COMMENT ON SCHEMA public IS 'Music Console';

-- Down Migration
COMMENT ON SCHEMA public IS NULL;
