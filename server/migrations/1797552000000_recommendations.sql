-- Up Migration

-- Recs: from an album page (from_album_id) or, from slice 2c, a weekly inbox
-- batch (inbox_batch_id). A rec the resolver couldn't verify keeps only its
-- artist and title (to_album_id NULL) until it is saved or marked heard.
CREATE TYPE rec_feedback AS ENUM ('pending', 'saved', 'later', 'heard', 'dismissed', 'not_my_taste');

CREATE TABLE recommendations (
  id                   bigserial PRIMARY KEY,
  from_album_id        bigint REFERENCES albums (id) ON DELETE CASCADE,
  inbox_batch_id       bigint,
  to_album_id          bigint REFERENCES albums (id) ON DELETE SET NULL,
  artist               text NOT NULL CHECK (char_length(artist) <= 200),
  title                text NOT NULL CHECK (char_length(title) <= 200),
  artist_key           text NOT NULL,
  title_key            text NOT NULL,
  rec_source           text NOT NULL CHECK (rec_source IN ('claude', 'lastfm')),
  reason               text CHECK (char_length(reason) <= 600),
  rank_weight          real NOT NULL,
  position             integer NOT NULL,
  feedback             rec_feedback NOT NULL DEFAULT 'pending',
  snooze_until         timestamptz,
  undo                 jsonb,               -- what the last action changed, so Undo can put it back
  created_at           timestamptz NOT NULL DEFAULT now(),
  acted_at             timestamptz
);
CREATE INDEX recommendations_from_idx ON recommendations (from_album_id, position);
CREATE INDEX recommendations_key_idx ON recommendations (artist_key, title_key);
CREATE INDEX recommendations_to_idx ON recommendations (to_album_id);
CREATE INDEX recommendations_feedback_idx ON recommendations (feedback, acted_at DESC) WHERE feedback <> 'pending';

-- When an album's recs were last generated, even if every candidate was filtered out.
CREATE TABLE rec_runs (
  album_id             bigint PRIMARY KEY REFERENCES albums (id) ON DELETE CASCADE,
  generated_at         timestamptz NOT NULL DEFAULT now(),
  candidates           integer NOT NULL,
  kept                 integer NOT NULL
);

-- Down Migration
DROP TABLE rec_runs;
DROP TABLE recommendations;
DROP TYPE rec_feedback;
