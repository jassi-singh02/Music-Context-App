// fetch wrapper for outside APIs: every call gets a timeout and an ok check.

const DEFAULT_TIMEOUT_MS = 10_000;

// Sent to MusicBrainz, Wikimedia and Discogs, which all ask for a descriptive
// User-Agent with contact details. A public URL only; no personal email.
const USER_AGENT = 'MusicConsole/1.0 (+https://github.com/jassi-singh02/Music-Context-App)';

class UpstreamError extends Error {
  constructor(message, { status, body } = {}) {
    super(message);
    this.name = 'UpstreamError';
    this.status = status;
    this.body = body;
  }
}

async function fetchJson(url, { timeoutMs = DEFAULT_TIMEOUT_MS, ...init } = {}) {
  let response;
  try {
    response = await fetch(url, { ...init, signal: AbortSignal.timeout(timeoutMs) });
  } catch (error) {
    if (error.name === 'TimeoutError') {
      throw new UpstreamError(`Request timed out after ${timeoutMs}ms`);
    }
    throw new UpstreamError(`Request failed: ${error.message}`);
  }

  let body = null;
  try {
    body = await response.json();
  } catch {
    // Non-JSON body; fall through with body = null.
  }

  if (!response.ok) {
    throw new UpstreamError(`Upstream responded ${response.status}`, { status: response.status, body });
  }
  if (body === null) {
    throw new UpstreamError('Upstream returned a non-JSON body', { status: response.status });
  }
  return body;
}

module.exports = { fetchJson, UpstreamError, USER_AGENT };
