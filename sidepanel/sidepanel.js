import { checkAvailability, routeToTool } from './nano.js';
import { highlightJson } from './highlight.js';

const els = {
  nanoStatus: document.getElementById('nano-status'),
  toolsStatus: document.getElementById('tools-status'),
  refreshBtn: document.getElementById('refresh-btn'),
  toolsList: document.getElementById('tools-list'),
  toolSelect: document.getElementById('tool-select'),
  argsInput: document.getElementById('args-input'),
  callDirectBtn: document.getElementById('call-direct-btn'),
  promptInput: document.getElementById('prompt-input'),
  askNanoBtn: document.getElementById('ask-nano-btn'),
  autoRunCheck: document.getElementById('auto-run-check'),
  nanoExplain: document.getElementById('nano-explain'),
  resultOutput: document.getElementById('result-output'),
};

let tools = [];

init();

async function init() {
  bindEvents();
  await updateNanoStatus();
  await loadTools();
}

function bindEvents() {
  els.refreshBtn.addEventListener('click', loadTools);
  els.toolSelect.addEventListener('change', onToolSelected);
  els.callDirectBtn.addEventListener('click', onCallDirect);
  els.askNanoBtn.addEventListener('click', onAskNano);

  // React to tab/tool changes pushed from the service worker.
  chrome.runtime.onMessage.addListener((msg) => {
    if (!msg || msg.target !== 'panel') return;
    if (msg.type === 'tabChanged' || msg.type === 'toolsChanged') {
      loadTools();
    }
  });
}

async function updateNanoStatus() {
  const { available, reason } = await checkAvailability();
  if (available === 'available') {
    setPill(els.nanoStatus, 'ok', 'Nano: ready');
  } else if (available === 'downloadable' || available === 'downloading') {
    setPill(els.nanoStatus, 'warn', `Nano: ${available}`);
    // Kick off the download so the user doesn't have to hunt for a trigger.
    try {
      if (typeof LanguageModel !== 'undefined') {
        LanguageModel.create({
          monitor(m) {
            m.addEventListener('downloadprogress', (e) => {
              const pct = Math.round((e.loaded || 0) * 100);
              setPill(els.nanoStatus, 'warn', `Nano: downloading ${pct}%`);
            });
          },
        })
          .then((s) => { try { s.destroy(); } catch (_) {} updateNanoStatus(); })
          .catch(() => {});
      }
    } catch (_) { /* ignore */ }
  } else if (available === 'unsupported') {
    setPill(els.nanoStatus, 'err', 'Nano: unsupported');
    els.askNanoBtn.disabled = true;
    els.askNanoBtn.title = reason || 'Prompt API not available';
  } else {
    setPill(els.nanoStatus, 'err', `Nano: ${available}`);
    els.askNanoBtn.disabled = true;
  }
}

async function loadTools() {
  setPill(els.toolsStatus, '', 'Tools: loading…');
  try {
    const resp = await sendToContent({ action: 'listTools' });
    if (!resp?.ok) throw new Error(resp?.error || 'Failed to list tools');
    tools = Array.isArray(resp.tools) ? resp.tools : [];
    renderTools();
    setPill(els.toolsStatus, tools.length ? 'ok' : 'warn', `Tools: ${tools.length}`);
  } catch (err) {
    tools = [];
    renderTools();
    setPill(els.toolsStatus, 'err', 'Tools: error');
    showResult(String(err.message || err), true);
  }
}

function renderTools() {
  // Dropdown
  els.toolSelect.innerHTML =
    '<option value="">— select a tool —</option>' +
    tools.map((t) => `<option value="${escapeAttr(t.name)}">${escapeHtml(t.name)}</option>`).join('');

  // List with expandable schemas
  if (tools.length === 0) {
    els.toolsList.innerHTML =
      '<p class="muted">No WebMCP tools on this page. The page needs <code>navigator.modelContext</code> (e.g. via <code>@mcp-b/global</code>).</p>';
    return;
  }

  els.toolsList.innerHTML = tools
    .map((t, i) => {
      const schemaHtml = highlightJson(t.inputSchema || { type: 'object' });
      return `
        <div class="tool-item">
          <header data-idx="${i}">
            <span class="tool-name">${escapeHtml(t.name)}</span>
            <span class="muted">▾</span>
          </header>
          <div class="tool-desc">${escapeHtml(t.description || 'No description')}</div>
          <pre class="tool-schema" hidden>${schemaHtml}</pre>
        </div>
      `;
    })
    .join('');

  els.toolsList.querySelectorAll('.tool-item header').forEach((h) => {
    h.addEventListener('click', () => {
      const pre = h.parentElement.querySelector('.tool-schema');
      pre.hidden = !pre.hidden;
    });
  });
}

function onToolSelected() {
  const name = els.toolSelect.value;
  const tool = tools.find((t) => t.name === name);
  if (!tool) {
    els.argsInput.value = '';
    return;
  }
  els.argsInput.value = JSON.stringify(skeletonFromSchema(tool.inputSchema), null, 2);
}

async function onCallDirect() {
  const name = els.toolSelect.value;
  if (!name) {
    showResult('Select a tool first.', true);
    return;
  }
  let args;
  try {
    args = els.argsInput.value.trim() ? JSON.parse(els.argsInput.value) : {};
  } catch (err) {
    showResult(`Invalid JSON: ${err.message}`, true);
    return;
  }
  await callTool(name, args);
}

async function onAskNano() {
  const prompt = els.promptInput.value.trim();
  if (!prompt) {
    showResult('Enter a prompt.', true);
    return;
  }
  if (tools.length === 0) {
    showResult('No tools available to route to.', true);
    return;
  }

  els.askNanoBtn.disabled = true;
  els.nanoExplain.hidden = true;
  try {
    showResult('Asking Nano…');
    const decision = await routeToTool(prompt, tools);
    els.nanoExplain.hidden = false;
    els.nanoExplain.textContent = decision.reasoning || '(no reasoning)';

    if (!decision.tool) {
      showResult('Nano did not find a matching tool.', true);
      return;
    }

    // Mirror the decision into the direct-call form so the user can inspect/edit.
    els.toolSelect.value = decision.tool;
    els.argsInput.value = JSON.stringify(decision.args || {}, null, 2);

    if (els.autoRunCheck.checked) {
      await callTool(decision.tool, decision.args || {});
    } else {
      const preview = {
        picked: decision.tool,
        args: decision.args || {},
      };
      els.resultOutput.innerHTML =
        highlightJson(preview) +
        '\n\n<span class="muted">Click "Call tool" to run.</span>';
      els.resultOutput.classList.remove('err');
      els.resultOutput.classList.add('ok');
    }
  } catch (err) {
    showResult(String(err.message || err), true);
  } finally {
    els.askNanoBtn.disabled = false;
  }
}

async function callTool(name, args) {
  showResult(`Calling ${name}…`);
  try {
    const resp = await sendToContent({ action: 'callTool', name, args });
    if (!resp?.ok) throw new Error(resp?.error || 'call failed');
    showResultJson(resp.result);
  } catch (err) {
    showResult(String(err.message || err), true);
  }
}

function sendToContent(msg) {
  return new Promise((resolve) => {
    chrome.runtime.sendMessage({ target: 'content', ...msg }, (resp) => {
      if (chrome.runtime.lastError) {
        resolve({ ok: false, error: chrome.runtime.lastError.message });
      } else {
        resolve(resp);
      }
    });
  });
}

function showResult(text, isError = false) {
  els.resultOutput.textContent = text;
  els.resultOutput.classList.toggle('err', !!isError);
  els.resultOutput.classList.toggle('ok', !isError);
}

function showResultJson(value) {
  els.resultOutput.innerHTML = highlightJson(value);
  els.resultOutput.classList.remove('err');
  els.resultOutput.classList.add('ok');
}

function setPill(el, kind, text) {
  el.className = 'pill' + (kind ? ` ${kind}` : '');
  el.textContent = text;
}

// Build a skeleton JSON object from a JSON Schema so the form is pre-populated.
function skeletonFromSchema(schema) {
  if (!schema || typeof schema !== 'object') return {};
  if (schema.type === 'object' || schema.properties) {
    const out = {};
    const props = schema.properties || {};
    const required = new Set(schema.required || []);
    for (const [key, sub] of Object.entries(props)) {
      // Always include required fields; also include optional ones for discoverability.
      out[key] = defaultForSchema(sub, required.has(key));
    }
    return out;
  }
  return defaultForSchema(schema, true);
}

function defaultForSchema(sub, _required) {
  if (!sub || typeof sub !== 'object') return null;
  if (sub.default !== undefined) return sub.default;
  if (sub.enum && sub.enum.length) return sub.enum[0];
  const t = Array.isArray(sub.type) ? sub.type[0] : sub.type;
  switch (t) {
    case 'string': return '';
    case 'number':
    case 'integer': return 0;
    case 'boolean': return false;
    case 'array': return [];
    case 'object': return skeletonFromSchema(sub);
    default: return null;
  }
}

function escapeHtml(s) {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
function escapeAttr(s) { return escapeHtml(s); }
