// Page-world script. Talks to navigator.modelContext and replies via
// window.postMessage. Kept deliberately small and dependency-free.

(function () {
  function getContext() {
    return (navigator && navigator.modelContext) || null;
  }

  function serializeTools(tools) {
    // Tools may carry functions (execute) that can't be cloned. Strip to a
    // plain metadata shape before sending.
    return (tools || []).map((t) => ({
      name: t.name,
      description: t.description || '',
      inputSchema: t.inputSchema || t.input_schema || { type: 'object' },
      annotations: t.annotations || undefined,
    }));
  }

  async function listTools() {
    const ctx = getContext();
    if (!ctx) return [];
    // Spec-ish APIs we try in order of likelihood.
    if (typeof ctx.listTools === 'function') {
      const tools = await ctx.listTools();
      return serializeTools(tools);
    }
    if (Array.isArray(ctx.tools)) {
      return serializeTools(ctx.tools);
    }
    if (ctx.tools && typeof ctx.tools.values === 'function') {
      return serializeTools(Array.from(ctx.tools.values()));
    }
    return [];
  }

  async function callTool(name, args) {
    const ctx = getContext();
    if (!ctx) throw new Error('navigator.modelContext not available on this page');

    // Preferred: a server-style callTool method.
    if (typeof ctx.callTool === 'function') {
      return await ctx.callTool({ name, arguments: args });
    }
    if (typeof ctx.executeTool === 'function') {
      return await ctx.executeTool(name, args);
    }
    // Fallback: find the tool and invoke execute directly.
    const tools = (typeof ctx.listTools === 'function'
      ? await ctx.listTools()
      : ctx.tools) || [];
    const list = Array.isArray(tools) ? tools : Array.from(tools.values?.() || []);
    const tool = list.find((t) => t.name === name);
    if (!tool) throw new Error(`Tool not found: ${name}`);
    if (typeof tool.execute !== 'function') {
      throw new Error(`Tool ${name} has no execute()`);
    }
    return await tool.execute(args);
  }

  // Subscribe to tool-change events when available so the UI can refresh.
  try {
    const ctx = getContext();
    if (ctx && typeof ctx.addEventListener === 'function') {
      ctx.addEventListener('toolschange', () => {
        window.postMessage(
          { source: 'webmcp-nano-probe', type: 'event', name: 'toolsChanged' },
          '*'
        );
      });
    }
  } catch (_) {
    // Non-fatal.
  }

  window.addEventListener('message', async (event) => {
    if (event.source !== window) return;
    const data = event.data;
    if (!data || data.source !== 'webmcp-nano-bridge') return;
    const { requestId, action, payload } = data;

    const reply = (ok, body) =>
      window.postMessage(
        {
          source: 'webmcp-nano-probe',
          type: 'response',
          requestId,
          ok,
          ...(ok ? { result: body } : { error: String(body?.message || body) }),
        },
        '*'
      );

    try {
      if (action === 'listTools') {
        reply(true, await listTools());
      } else if (action === 'callTool') {
        reply(true, await callTool(payload.name, payload.args));
      } else {
        reply(false, new Error(`Unknown action: ${action}`));
      }
    } catch (err) {
      reply(false, err);
    }
  });
})();
