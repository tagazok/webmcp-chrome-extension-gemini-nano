// Tiny JSON syntax highlighter. Returns an HTML string safe for innerHTML.
// Tokenizes strings, numbers, booleans, null, keys, and punctuation.

const ENTITIES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' };
function escapeHtml(s) {
  return String(s).replace(/[&<>"]/g, (c) => ENTITIES[c]);
}

/**
 * Highlight a JSON value (object or string). If a string is passed that
 * doesn't parse, it's returned escaped with no highlighting.
 */
export function highlightJson(value, indent = 2) {
  let text;
  if (typeof value === 'string') {
    // Try to pretty-print if it's parseable; otherwise show as-is.
    try {
      text = JSON.stringify(JSON.parse(value), null, indent);
    } catch (_) {
      return escapeHtml(value);
    }
  } else {
    try {
      text = JSON.stringify(value, null, indent);
    } catch (_) {
      return escapeHtml(String(value));
    }
  }
  if (text === undefined) return '';
  return highlightText(text);
}

// Single pass regex that captures: strings (with optional trailing colon for
// keys), numbers, booleans/null, and punctuation.
const TOKEN_RE =
  /("(?:\\.|[^"\\])*")(\s*:)?|\b(true|false|null)\b|(-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)|([{}[\],])/g;

function highlightText(text) {
  let out = '';
  let lastIndex = 0;
  let match;
  while ((match = TOKEN_RE.exec(text)) !== null) {
    // Emit any whitespace / filler between tokens as escaped text.
    if (match.index > lastIndex) {
      out += escapeHtml(text.slice(lastIndex, match.index));
    }
    const [, str, colon, keyword, number, punct] = match;
    if (str !== undefined) {
      const cls = colon ? 'json-key' : 'json-string';
      out += `<span class="${cls}">${escapeHtml(str)}</span>`;
      if (colon) out += `<span class="json-punct">${escapeHtml(colon)}</span>`;
    } else if (keyword !== undefined) {
      const cls = keyword === 'null' ? 'json-null' : 'json-bool';
      out += `<span class="${cls}">${keyword}</span>`;
    } else if (number !== undefined) {
      out += `<span class="json-number">${number}</span>`;
    } else if (punct !== undefined) {
      out += `<span class="json-punct">${punct}</span>`;
    }
    lastIndex = TOKEN_RE.lastIndex;
  }
  if (lastIndex < text.length) {
    out += escapeHtml(text.slice(lastIndex));
  }
  return out;
}
