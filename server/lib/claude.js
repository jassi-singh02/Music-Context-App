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

    logUsage(message, usage);
    checkStop(message);
    return parseModelJson(textOf(message.content));
  }

  // Lets Claude search the web (at most `maxSearches` searches), then returns
  // { text, sources, searches }: its final text, unparsed, and every search
  // result it saw ({ url, title }), so callers can keep only cited URLs that
  // really came from a search. Structured outputs can't be combined with web
  // search (its citations), so the caller parses the text defensively.
  async function askWithSearch({ prompt, system = null, effort = 'medium', maxSearches = 3, usage = null }) {
    const messages = [{ role: 'user', content: prompt }];
    const content = [];
    let searches = 0;
    // A long server-side search loop can pause; resume it a bounded number of times.
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const message = await anthropic.beta.messages.create({
        model,
        max_tokens: MAX_TOKENS,
        betas: ['server-side-fallback-2026-07-01'],
        fallbacks: 'default',
        output_config: { effort },
        tools: [{ type: 'web_search_20260318', name: 'web_search', max_uses: maxSearches }],
        ...(system ? { system: [{ type: 'text', text: system, cache_control: { type: 'ephemeral' } }] } : {}),
        messages,
      });
      logUsage(message, usage);
      searches += message.usage?.server_tool_use?.web_search_requests || 0;
      content.push(...message.content);
      if (message.stop_reason !== 'pause_turn') {
        checkStop(message);
        return { text: textOf(message.content), sources: searchSources(content), searches };
      }
      messages.push({ role: 'assistant', content: message.content });
    }
    throw new ModelOutputError('Web search did not finish');
  }

  function logUsage(message, usage) {
    if (!onUsage || !usage) return;
    Promise.resolve(onUsage({ ...usage, model: message.model || model, usage: message.usage || {} }))
      .catch(error => console.error('Usage log:', error.message));
  }

  return { askJson, askWithSearch, model };
}

function checkStop(message) {
  if (message.stop_reason === 'refusal') {
    throw new ModelOutputError('Model declined the request');
  }
  if (message.stop_reason === 'max_tokens') {
    throw new ModelOutputError('Model output was cut off');
  }
}

function textOf(content) {
  return content
    .filter(block => block.type === 'text')
    .map(block => block.text)
    .join('');
}

// Every web search result and citation in a response, deduplicated by URL.
function searchSources(content) {
  const byUrl = new Map();
  const add = (url, title) => {
    if (typeof url === 'string' && !byUrl.has(url)) byUrl.set(url, { url, title: typeof title === 'string' ? title : '' });
  };
  for (const block of content) {
    if (block.type === 'web_search_tool_result' && Array.isArray(block.content)) {
      for (const result of block.content) {
        if (result.type === 'web_search_result') add(result.url, result.title);
      }
    }
    if (block.type === 'text' && Array.isArray(block.citations)) {
      for (const citation of block.citations) add(citation.url, citation.title);
    }
  }
  return [...byUrl.values()];
}

module.exports = { createClaudeClient, searchSources };
