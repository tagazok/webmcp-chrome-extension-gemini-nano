// Background service worker: wires up the action button to open the side panel
// and relays messages between the side panel and content scripts.

// Clicking the toolbar icon opens the side panel; Chrome handles it directly.
chrome.sidePanel
  .setPanelBehavior({ openPanelOnActionClick: true })
  .catch((err) => console.error('[webmcp-nano] setPanelBehavior failed', err));

// Messages from the side panel travel through here to reach the active tab's
// content script, and responses are relayed back.
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg || typeof msg !== 'object') return;

  if (msg.target === 'content') {
    (async () => {
      try {
        const tab = await getActiveTab();
        if (!tab?.id) {
          sendResponse({ ok: false, error: 'No active tab' });
          return;
        }
        const response = await chrome.tabs.sendMessage(tab.id, msg);
        sendResponse(response);
      } catch (err) {
        sendResponse({ ok: false, error: String(err?.message || err) });
      }
    })();
    return true; // async
  }
});

async function getActiveTab() {
  const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  return tab;
}

// When the active tab changes or finishes loading, notify the side panel so it
// can refresh the tool list.
chrome.tabs.onActivated.addListener(() => {
  chrome.runtime.sendMessage({ target: 'panel', type: 'tabChanged' }).catch(() => {});
});
chrome.tabs.onUpdated.addListener((_tabId, info) => {
  if (info.status === 'complete') {
    chrome.runtime.sendMessage({ target: 'panel', type: 'tabChanged' }).catch(() => {});
  }
});
