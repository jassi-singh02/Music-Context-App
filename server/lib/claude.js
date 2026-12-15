const Anthropic = require('@anthropic-ai/sdk');
const { parseModelJson, ModelOutputError } = require('./parse-json');

// Room for adaptive thinking plus a short JSON answer; a low cap would cut the
// answer off mid-thought.
const MAX_TOKENS = 16000;

function createClaudeClient({ apiKey, model }) {
  const anthropic = new Anthropic({ apiKey });

  // Asks for JSON matching `schema` (structured outputs) and returns the parsed object.
  // Throws ModelOutputError on refusal, truncation or unparseable output.
  async function askJson({ prompt, schema, effort = 'low' }) {
    const message = await anthropic.beta.messages.create({
      model,
      max_tokens: MAX_TOKENS,
      // If the model declines, the API retries on Anthropic's recommended fallback model.
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      output_config: {
        effort,
        format: { type: 'json_schema', schema },
      },
      messages: [{ role: 'user', content: prompt }],
    });

    if (message.stop_reason === 'refusal') {
      throw new ModelOutputError('Model declined the request');
    }
    if (message.stop_reason === 'max_tokens') {
      throw new ModelOutputError('Model output was cut off');
    }

    const text = message.content
      .filter(block => block.type === 'text')
      .map(block => block.text)
      .join('');
    return parseModelJson(text);
  }

  return { askJson, model };
}

module.exports = { createClaudeClient };
