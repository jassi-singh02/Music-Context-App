// Pure rules for shelf entries and log entries: validation and state changes.
// Kept free of the database so they're easy to test.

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
// queued / inCollection toggle the queue and the collection.
function parseEntryPatch(body = {}) {
  const patch = {};
  const queued = optionalBool(body.queued, 'queued');
  if (queued !== undefined) patch.queued = queued;
  const inCollection = optionalBool(body.inCollection, 'inCollection');
  if (inCollection !== undefined) patch.inCollection = inCollection;
  if (body.sourceType !== undefined) {
    if (!SOURCE_TYPES.includes(body.sourceType)) throw new ValidationError('Unknown source type');
    patch.sourceType = body.sourceType;
  }
  const sourceDetail = optionalText(body.sourceDetail, MAX_DETAIL, 'sourceDetail');
  if (sourceDetail !== undefined) patch.sourceDetail = sourceDetail;
  const captureNote = optionalText(body.captureNote, MAX_CAPTURE_NOTE, 'captureNote');
  if (captureNote !== undefined) patch.captureNote = captureNote;
  if (Object.keys(patch).length === 0) throw new ValidationError('Nothing to update');
  return patch;
}

// Applies a validated patch to { queuedAt, collectionPosition, source fields }.
// Queueing an album already queued keeps its date; adding one already in the
// collection keeps its position. `nextCollectionPosition` is the end of the collection.
function applyEntryPatch(current, patch, { now = new Date(), nextCollectionPosition } = {}) {
  const next = { ...current };
  if (patch.queued === true && !current.queuedAt) next.queuedAt = now;
  if (patch.queued === false) next.queuedAt = null;
  if (patch.inCollection === true && current.collectionPosition == null) next.collectionPosition = nextCollectionPosition;
  if (patch.inCollection === false) next.collectionPosition = null;
  for (const field of ['sourceType', 'sourceDetail', 'captureNote']) {
    if (patch[field] !== undefined) next[field] = patch[field];
  }
  return next;
}

// An album that is in nothing (not queued, not in the collection, not
// listened) goes to the Archive. `listened` comes from the log (and, from
// slice 1e, Last.fm plays).
function shouldAutoArchive({ queuedAt, collectionPosition, listened }) {
  return !queuedAt && collectionPosition == null && !listened;
}

// Validates the action for a new save: { queued, inCollection, log }.
// At least one is needed, or the album would belong nowhere.
function parseNewEntry(body = {}) {
  const queued = optionalBool(body.queued, 'queued') ?? false;
  const inCollection = optionalBool(body.inCollection, 'inCollection') ?? false;
  const sourceType = body.sourceType ?? 'manual';
  if (!SOURCE_TYPES.includes(sourceType)) throw new ValidationError('Unknown source type');
  const log = body.log === undefined || body.log === null ? null : parseLogEntry(body.log);
  if (!queued && !inCollection && !log) throw new ValidationError('Queue it, log it, or add it to your collection');
  return { queued, inCollection, sourceType, log, keepInQueue: body.keepInQueue === true };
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
// null (or '') means undated: "heard before". undefined means not given.
function parseListenedOn(value, now = new Date()) {
  if (value === undefined) return undefined;
  if (value === null || value === '') return null;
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
  SOURCE_TYPES, ValidationError,
  parseEntryPatch, applyEntryPatch, shouldAutoArchive, parseNewEntry, parseRating, parseListenedOn, parseLogEntry,
};
