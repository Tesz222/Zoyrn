/**
 * Strict HTML sanitizer for offline Markdown + KaTeX + highlight.js output.
 * Neutralizes XSS vectors (<script>, <iframe>, event handlers, javascript: URIs)
 * while keeping safe formatting, KaTeX spans/MathML, and hljs syntax classes.
 */

const BLOCKED_TAGS = new Set([
  'SCRIPT',
  'IFRAME',
  'OBJECT',
  'EMBED',
  'APPLET',
  'FORM',
  'INPUT',
  'BUTTON',
  'TEXTAREA',
  'SELECT',
  'STYLE',
  'LINK',
  'META',
  'BASE',
]);

export function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function sanitizeRenderedHtml(dirty: string): string {
  if (typeof DOMParser === 'undefined') {
    return escapeHtml(dirty);
  }
  const doc = new DOMParser().parseFromString(dirty, 'text/html');
  const walk = (node: Element) => {
    const children = Array.from(node.children);
    for (const el of children) {
      if (BLOCKED_TAGS.has(el.tagName.toUpperCase())) {
        el.remove();
        continue;
      }
      for (const attr of Array.from(el.attributes)) {
        const name = attr.name.toLowerCase();
        const val = attr.value.trim().toLowerCase();
        if (name.startsWith('on')) {
          el.removeAttribute(attr.name);
        } else if (
          (name === 'href' || name === 'src' || name === 'xlink:href') &&
          (val.startsWith('javascript:') ||
            val.startsWith('vbscript:') ||
            val.startsWith('data:text/html'))
        ) {
          el.removeAttribute(attr.name);
        }
      }
      walk(el);
    }
  };
  walk(doc.body);
  return doc.body.innerHTML;
}
