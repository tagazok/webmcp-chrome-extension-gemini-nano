# WebMCP Nano

A Chrome side-panel extension that lists and calls WebMCP tools registered on
the active page via `navigator.modelContext`, optionally routing natural-language
prompts through on-device **Gemini Nano** (Chrome's Prompt API) instead of a
remote Gemini API.

## Features

- Right-side panel, opens from the toolbar icon.
- Auto-detects WebMCP tools registered on the current tab.
- Inspect each tool's JSON Schema.
- **Direct call** — pick a tool in a dropdown, edit the prefilled JSON, run it.
- **Nano-routed call** — type a prompt, Nano picks the tool and arguments,
  optionally auto-runs it.

## Requirements

1. **Chrome 131+** (side panel + Prompt API).
2. **Gemini Nano enabled.** Visit `chrome://on-device-internals`, accept model
   download. Also enable the Prompt API flag if needed:
   `chrome://flags/#prompt-api-for-gemini-nano` → Enabled.
3. A page that registers WebMCP tools. For testing, any page using
   `@mcp-b/global` works:
   ```html
   <script src="https://unpkg.com/@mcp-b/global@latest/dist/index.iife.js"></script>
   ```
   or a demo from [docs.mcp-b.ai](https://docs.mcp-b.ai).

## Install (unpacked)

1. `chrome://extensions`
2. Enable **Developer mode**.
3. **Load unpacked** → select this folder.
4. Pin the extension, click the icon, the side panel opens.

## How it works

```
┌──────────────┐  runtime msg  ┌──────────────┐  postMessage  ┌──────────────┐
│ Side Panel   │ ────────────► │ Background   │ ────────────► │ Content      │
│ (Nano UI)    │ ◄──────────── │ service wkr  │ ◄──────────── │ bridge       │
└──────────────┘               └──────────────┘               └──────┬───────┘
                                                                     │ inject
                                                              ┌──────▼───────┐
                                                              │ Page probe   │
                                                              │ (MAIN world) │
                                                              │ reads        │
                                                              │ navigator.   │
                                                              │ modelContext │
                                                              └──────────────┘
```

The side panel talks to `LanguageModel` directly (Prompt API is available on
extension pages). Tool routing uses `responseConstraint` with a JSON Schema
that locks the model to `{ tool, args, reasoning }` so parsing is reliable.

## Known limits

- Nano's context window is small; very large tool catalogs may be truncated.
  Descriptions are kept terse in the system prompt.
- Tool calling reliability degrades on complex schemas. For intricate tools,
  prefer the direct-call form.
- The `navigator.modelContext` API is not universal; the page needs either a
  supporting browser or the `@mcp-b/global` polyfill.

## Files

- `manifest.json` — MV3 manifest.
- `background.js` — Service worker, side-panel wiring, message relay.
- `content/bridge.js` — Isolated-world content script.
- `content/page-probe.js` — MAIN-world script that touches `navigator.modelContext`.
- `sidepanel/` — UI, Nano integration, tool calling.
