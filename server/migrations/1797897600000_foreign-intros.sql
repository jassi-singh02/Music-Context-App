-- Up Migration

-- Artists' summaries can come from another language's Wikipedia when there's
-- no English article. summary_lang: 'en', 'ja', …; checked_version: the
-- writeups matcher version that last looked, so artists without a summary
-- are checked again when matching improves.
ALTER TABLE artists
  ADD COLUMN summary_lang text,
  ADD COLUMN checked_version integer NOT NULL DEFAULT 1;

UPDATE artists SET summary_lang = 'en' WHERE summary IS NOT NULL;

-- Down Migration

ALTER TABLE artists
  DROP COLUMN checked_version,
  DROP COLUMN summary_lang;
