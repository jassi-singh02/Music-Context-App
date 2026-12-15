// Defensive parsing for model output. Structured outputs should already return
// clean JSON, but a stray code fence or preamble must never reach the user.

class ModelOutputError extends Error {
  constructor(message) {
    super(message);
    this.name = 'ModelOutputError';
  }
}

function parseModelJson(text) {
  if (typeof text !== 'string' || text.trim() === '') {
    throw new ModelOutputError('Model returned no text');
  }

  const stripped = text
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/, '')
    .trim();

  try {
    return JSON.parse(stripped);
  } catch {
    // Last resort: the outermost {...} span, for output with a preamble.
    const start = stripped.indexOf('{');
    const end = stripped.lastIndexOf('}');
    if (start !== -1 && end > start) {
      try {
        return JSON.parse(stripped.slice(start, end + 1));
      } catch {
        // fall through
      }
    }
    throw new ModelOutputError('Model output was not valid JSON');
  }
}

module.exports = { parseModelJson, ModelOutputError };
