-- Up Migration

-- Round 6d: personal tags. One row per tag, unique on a match key that
-- ignores case, spaces, hyphens, apostrophes, periods, underscores and
-- accents on Latin letters ("Lo-Fi", "lo fi" and "lofi" are one tag). The
-- key is computed in server/lib/tags.js; the database only keeps it unique.
-- name is the spelling first typed.
CREATE TABLE tags (
  id                   bigserial PRIMARY KEY,
  name                 text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 40),
  match_key            text NOT NULL UNIQUE CHECK (match_key <> ''),
  created_at           timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE album_tags (
  album_id             bigint NOT NULL REFERENCES albums (id) ON DELETE CASCADE,
  tag_id               bigint NOT NULL REFERENCES tags (id) ON DELETE CASCADE,
  created_at           timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (album_id, tag_id)
);
CREATE INDEX album_tags_tag_id_idx ON album_tags (tag_id);

-- Down Migration

DROP TABLE album_tags;
DROP TABLE tags;
