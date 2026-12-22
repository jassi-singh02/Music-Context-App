-- Up Migration

-- Round 6e: shelves you make from Browse all's filters. filters is Browse
-- all's filter shape ({ "tag": ["9"], "decade": ["1970s"] }, tags by id),
-- checked and put in canonical form by server/lib/saved-shelves.js. Rules
-- are live: the row shows whatever matches now. A pinned tag is a shelf
-- whose only rule is that tag.
CREATE TABLE saved_shelves (
  id                   bigserial PRIMARY KEY,
  name                 text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 60),
  filters              jsonb NOT NULL,
  sort                 text NOT NULL,
  position             integer NOT NULL,
  created_at           timestamptz NOT NULL DEFAULT now()
);

-- Down Migration

DROP TABLE saved_shelves;
