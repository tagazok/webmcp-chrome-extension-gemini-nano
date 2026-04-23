// Content script (isolated world). Injects a page-world probe to talk to
// navigator.modelContext and relays requests from the side panel.

const PROBE_URL = chrome.runtime.getURL('content/page-probe.js');
const pending = new Map(); // requestId -> {resolve, reject}
let nextRequestId = 1;

// Inject the page-world script once at document_start.
function injectProbe() {
  const script = document.createElement('script');
  script.src = PROBE_URL;
  script.async = false;
  script.onload = () => script.remove();
  (document.head || document.documentElement).appendChild(script);
}
injectProbe();

// Receive messages from the page-world probe.
window.addEventListener('message', (event) => {
  if (event.source !== window) return;
  const data = event.data;
  if (!data || data.source !== 'webmcp-nano-probe') return;

  if (data.type === 'response') {
    const entry = pending.get(data.requestId);
    if (!entry) return;
    pending.delete(data.requestId);
    if (data.ok) entry.resolve(data.result);
    else entry.reject(new Error(data.error || 'probe error'));
  }

  if (data.type === 'event' && data.name === 'toolsChanged') {
    // Push an update to the side panel without blocking.
    chrome.runtime
      .sendMessage({ target: 'panel', type: 'toolsChanged' })
      .catch(() => {});
  }
});

function askProbe(action, payload) {
  return new Promise((resolve, reject) => {
    const requestId = nextRequestId++;
    pending.set(requestId, { resolve, reject });
    window.postMessage(
      { source: 'webmcp-nano-bridge', requestId, action, payload },
      '*'
    );
    // Safety timeout so we don't leak pending entries.
    setTimeout(() => {
      if (pending.has(requestId)) {
        pending.delete(requestId);
        reject(new Error('probe timeout'));
      }
    }, 30_000);
  });
}

// Handle requests coming from the side panel (via the service worker).
chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (!msg || msg.target !== 'content') return;

  (async () => {
    try {
      if (msg.action === 'listTools') {
        const tools = await askProbe('listTools');
        sendResponse({ ok: true, tools });
      } else if (msg.action === 'callTool') {
        const result = await askProbe('callTool', {
          name: msg.name,
          args: msg.args,
        });
        sendResponse({ ok: true, result });
      } else {
        sendResponse({ ok: false, error: `Unknown action: ${msg.action}` });
      }
    } catch (err) {
      sendResponse({ ok: false, error: String(err?.message || err) });
    }
  })();
  return true; // async response
});
