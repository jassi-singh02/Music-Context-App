// What an album's log says about it, in one place. An album has any number
// of log entries, each with an optional date, rating and note.
//
// Most recent: by listen date, or by the day an entry was written when it has
// none, then by when it was written. So a listen from 2019 logged today
// doesn't outrank last week's.
// Current rating: the most recent entry with a rating.
// Review: the most recent entry with both a rating and a note. It is always
// worked out, never stored; a rating or a note alone isn't one.
//
// The SQL pieces need a log_entries row aliased "l".
const LOG_DAY = 'COALESCE(l.listened_on, l.created_at::date)';
const MOST_RECENT = `${LOG_DAY} DESC, l.created_at DESC, l.id DESC`;
const IS_REVIEW = '(l.rating IS NOT NULL AND l.note IS NOT NULL)';

// A subquery for JOIN LATERAL, given a shelf_entries row aliased "s".
const CURRENT_RATING = `
    SELECT rating FROM log_entries l
    WHERE l.shelf_entry_id = s.id AND l.rating IS NOT NULL
    ORDER BY ${MOST_RECENT} LIMIT 1`;

// An album's entries, most recent first (MOST_RECENT), each { listenedOn,
// rating, note, ... }. { review, latest (the entry its rating comes from),
// listens (every listen date) }; review and latest are null without one.
function readLog(entries) {
  return {
    review: entries.find(e => e.rating !== null && e.note) ?? null,
    latest: entries.find(e => e.rating !== null) ?? null,
    listens: entries.map(e => e.listenedOn).filter(Boolean),
  };
}

module.exports = { LOG_DAY, MOST_RECENT, IS_REVIEW, CURRENT_RATING, readLog };
