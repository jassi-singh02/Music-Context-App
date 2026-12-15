// Pure rules for shelf entries and log entries: validation and state changes.
// Kept free of the database so they're easy to test.

const STATUSES = ['to_listen', 'done'];
const SOURCE_TYPES = [
  'friend', 'publication', 'chart', 'forum', 'radio', 'video', 'social',
  'shazam', 'ai_rec', 'lastfm', 'manual',
];
const MAX_DETAIL = 200;
const MAX_CAPTURE_NOTE = 2000;
const MAX_LOG_NOTE = 10000;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

class ValidationError extends Error {
  constructor(message) {
    super(message);
    this.name = 'ValidationError';
  }
}

function optionalText(value, max, field) {
  if (value === undefined) return undefined;
  if (value === null || value === '') return null;
  if (typeof value !== 'string') throw new ValidationError(`${field} must be text`);
  const trimmed = value.trim();
  if (trimmed.length > max) throw new ValidationError(`${field} must be ${max} characters or fewer`);
  return trimmed || null;
}

function optionalBool(value, field) {
  if (value === undefined) return undefined;
  if (typeof value !== 'boolean') throw new ValidationError(`${field} must be true or false`);
  return value;
}

// Validates a PATCH body for a shelf entry. Returns only the fields present.
function parseEntryPatch(body = {}) {
  const patch = {};
  if (body.status !== undefined) {
    if (!STATUSES.includes(body.status)) throw new ValidationError(`status must be one of: ${STATUSES.join(', ')}`);
    patch.status = body.status;
  }
  if (body.sourceType !== undefined) {
    if (!SOURCE_TYPES.includes(body.sourceType)) throw new ValidationError('Unknown source type');
    patch.sourceType = body.sourceType;
  }
  const favorite = optionalBool(body.favorite, 'favorite');
  if (favorite !== undefined) patch.favorite = favorite;
  const deepDive = optionalBool(body.deepDive, 'deepDive');
  if (deepDive !== undefined) patch.deepDive = deepDive;
  const sourceDetail = optionalText(body.sourceDetail, MAX_DETAIL, 'sourceDetail');
  if (sourceDetail !== undefined) patch.sourceDetail = sourceDetail;
  const captureNote = optionalText(body.captureNote, MAX_CAPTURE_NOTE, 'captureNote');
  if (captureNote !== undefined) patch.captureNote = captureNote;
  if (Object.keys(patch).length === 0) throw new ValidationError('Nothing to update');
  return patch;
}

// Applies a validated patch to the current entry state and returns the next
// state. `nextFavoritePosition` is the position a newly favorited album gets.
function applyEntryPatch(current, patch, { now = new Date(), nextFavoritePosition } = {}) {
  const next = { ...current, ...patch };

  // Favoriting means you've heard it: status becomes done.
  if (patch.favorite === true && !current.favorite) {
    next.status = 'done';
    next.favoritePosition = nextFavoritePosition;
  }
  // Un-favoriting leaves status alone and drops the album from the ordering.
  if (patch.favorite === false) {
    next.favoritePosition = null;
  }
  // Going back to To Listen (a re-listen) keeps the favorite flag.
  if (next.status === 'done' && current.status !== 'done') {
    next.doneAt = now;
  }
  return next;
}

// Initial state for a new entry from the action row.
function newEntryState({ status = 'to_listen', favorite = false, deepDive = false, sourceType = 'manual' }, { now = new Date(), nextFavoritePosition } = {}) {
  if (!STATUSES.includes(status)) throw new ValidationError('Invalid status');
  if (!SOURCE_TYPES.includes(sourceType)) throw new ValidationError('Unknown source type');
  const effectiveStatus = favorite ? 'done' : status;
  return {
    status: effectiveStatus,
    favorite: Boolean(favorite),
    favoritePosition: favorite ? nextFavoritePosition : null,
    deepDive: Boolean(deepDive),
    sourceType,
    doneAt: effectiveStatus === 'done' ? now : null,
  };
}

function parseRating(value) {
  if (value === undefined || value === null || value === '') return null;
  const rating = typeof value === 'string' ? Number(value) : value;
  if (typeof rating !== 'number' || !Number.isFinite(rating)) throw new ValidationError('Rating must be a number');
  if (rating < 0.5 || rating > 10 || rating * 2 !== Math.trunc(rating * 2)) {
    throw new ValidationError('Rating must be between 0.5 and 10, in steps of 0.5');
  }
  return rating;
}

// The client sends its own local date; allow up to one day ahead for time zones.
function parseListenedOn(value, now = new Date()) {
  if (value === undefined || value === null || value === '') return undefined;
  if (typeof value !== 'string' || !ISO_DATE.test(value)) throw new ValidationError('Date must be YYYY-MM-DD');
  const date = new Date(`${value}T00:00:00Z`);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value) {
    throw new ValidationError('Not a real date');
  }
  const tomorrow = new Date(now.getTime() + 24 * 60 * 60 * 1000);
  if (date > tomorrow) throw new ValidationError('Date cannot be in the future');
  if (date.getUTCFullYear() < 1900) throw new ValidationError('Date is too far in the past');
  return value;
}

function parseLogEntry(body = {}, { partial = false } = {}) {
  const entry = {};
  const listenedOn = parseListenedOn(body.listenedOn);
  if (listenedOn !== undefined) entry.listenedOn = listenedOn;
  if (body.rating !== undefined) entry.rating = parseRating(body.rating);
  const note = optionalText(body.note, MAX_LOG_NOTE, 'note');
  if (note !== undefined) entry.note = note;
  if (partial && Object.keys(entry).length === 0) throw new ValidationError('Nothing to update');
  return entry;
}

module.exports = {
  STATUSES, SOURCE_TYPES, ValidationError,
  parseEntryPatch, applyEntryPatch, newEntryState, parseRating, parseListenedOn, parseLogEntry,
};
