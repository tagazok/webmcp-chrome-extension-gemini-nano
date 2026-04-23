// Thin wrapper around Chrome's Prompt API (Gemini Nano) that routes a
// natural-language query to one of a set of WebMCP tools using
// structured output (responseConstraint).

export async function checkAvailability() {
  if (typeof LanguageModel === 'undefined') {
    return { available: 'unsupported', reason: 'LanguageModel global not found' };
  }
  try {
    const state = await LanguageModel.availability();
    return { available: state };
  } catch (err) {
    return { available: 'unsupported', reason: String(err?.message || err) };
  }
}

/**
 * Ask Nano to pick a tool + args from `tools` given a user prompt.
 * Returns { tool, args, reasoning } or { tool: null, reasoning } if no match.
 */
export async function routeToTool(userPrompt, tools) {
  if (typeof LanguageModel === 'undefined') {
    throw new Error('Prompt API not available in this browser.');
  }
  if (!tools || tools.length === 0) {
    throw new Error('No tools registered on this page.');
  }

  const toolNames = tools.map((t) => t.name);
  const NO_MATCH = '__none__';

  // Constrain the model to a compact shape. `args` accepts any object so we
  // don't have to splice per-tool schemas into the constraint.
  const responseConstraint = {
    type: 'object',
    properties: {
      tool: { type: 'string', enum: [...toolNames, NO_MATCH] },
      args: { type: 'object', additionalProperties: true },
      reasoning: { type: 'string' },
    },
    required: ['tool', 'args', 'reasoning'],
    additionalProperties: false,
  };

  const systemPrompt = buildSystemPrompt(tools);

  const session = await LanguageModel.create({
    initialPrompts: [{ role: 'system', content: systemPrompt }],
    temperature: 0.1,
    topK: 3,
  });

  try {
    const raw = await session.prompt(
      `User request: ${userPrompt}\n\nReturn JSON with the tool name to call, ` +
        `its arguments, and a short reasoning. If no tool fits, set tool to "${NO_MATCH}".`,
      { responseConstraint, omitResponseConstraintInput: false }
    );
    const parsed = safeParse(raw);
    if (!parsed) throw new Error(`Nano returned invalid JSON: ${raw}`);
    if (parsed.tool === NO_MATCH) parsed.tool = null;
    return parsed;
  } finally {
    try { session.destroy(); } catch (_) {}
  }
}

function buildSystemPrompt(tools) {
  // Keep tool descriptions terse — Nano has a small context window.
  const catalog = tools
    .map((t) => {
      const schema = JSON.stringify(t.inputSchema || { type: 'object' });
      const desc = (t.description || '').slice(0, 200);
      return `- ${t.name}: ${desc}\n  schema: ${schema}`;
    })
    .join('\n');

  return [
    'You route user requests to browser tools registered via WebMCP.',
    'Pick the single tool that best matches the request and produce JSON arguments that match its inputSchema.',
    'If no tool fits, set tool to "__none__".',
    'Do not invent tools or argument fields.',
    '',
    'Available tools:',
    catalog,
  ].join('\n');
}

function safeParse(text) {
  try {
    return JSON.parse(text);
  } catch (_) {
    // Some models wrap JSON in code fences even under constraint — strip and retry.
    const m = text.match(/\{[\s\S]*\}/);
    if (m) {
      try { return JSON.parse(m[0]); } catch (_) { /* fall through */ }
    }
    return null;
  }
}
