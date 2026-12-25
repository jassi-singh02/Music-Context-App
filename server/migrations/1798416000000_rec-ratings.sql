-- Up Migration

-- R6f: a rec card is Add · Rate · ×. Rating a rec (thumbs up or down, an
-- optional note) is stored on its own, apart from what happened to it, and
-- is only stored for now: the rec-engine phase decides how it feeds Claude.
-- A card stays on the page after Add or a rating until × clears it.
ALTER TABLE recommendations
  ADD COLUMN verdict      text CHECK (verdict IN ('up', 'down')),
  ADD COLUMN verdict_note text CHECK (char_length(verdict_note) <= 500),
  ADD COLUMN verdict_at   timestamptz,
  ADD COLUMN cleared_at   timestamptz;

-- Everything answered before R6f left the page when it was answered. Later
-- (snoozed) rows aren't cleared: they still come back to the inbox.
UPDATE recommendations SET cleared_at = COALESCE(acted_at, now()) WHERE feedback NOT IN ('pending', 'later');

-- Down Migration
ALTER TABLE recommendations
  DROP COLUMN cleared_at,
  DROP COLUMN verdict_at,
  DROP COLUMN verdict_note,
  DROP COLUMN verdict;
