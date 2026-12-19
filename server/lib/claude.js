const Anthropic = require('@anthropic-ai/sdk');
const { parseModelJson, ModelOutputError } = require('./parse-json');

// Room for adaptive thinking plus a short JSON answer; a low cap would cut the
// answer off mid-thought.
const MAX_TOKENS = 16000;

// onUsage({ kind, albumId, model, usage }) is called after every request, for
// cost tracking; failures there never fail the request.
function createClaudeClient({ apiKey, model, onUsage = null }) {
  const anthropic = new Anthropic({ apiKey });

  // Asks for JSON matching `schema` (structured outputs) and returns the parsed object.
  // `system` (optional) is static instructions, marked cacheable. `usage`
  // labels the call for cost tracking ({ kind, albumId }).
  // Throws ModelOutputError on refusal, truncation or unparseable output.
  async function askJson({ prompt, schema, effort = 'low', system = null, usage = null }) {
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
      ...(system ? { system: [{ type: 'text', text: system, cache_control: { type: 'ephemeral' } }] } : {}),
      messages: [{ role: 'user', content: prompt }],
    });

    if (onUsage && usage) {
      Promise.resolve(onUsage({ ...usage, model: message.model || model, usage: message.usage || {} }))
        .catch(error => console.error('Usage log:', error.message));
    }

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
