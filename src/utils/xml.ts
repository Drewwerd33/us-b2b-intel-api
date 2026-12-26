/**
 * Lightweight pure-TypeScript XML parser helpers for SEC EDGAR documents
 * (Form D primary_doc.xml and 13F infotable XML). Zero external dependencies.
 */

export function stripXmlNamespaces(xml: string): string {
  return xml.replace(/<(\/?)[a-zA-Z0-9_-]+:([a-zA-Z0-9_-]+)/g, '<$1$2');
}

export function decodeXmlEntities(text: string): string {
  if (!text) return '';
  return text
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;|&#39;/g, "'")
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex: string) => {
      const code = parseInt(hex, 16);
      return Number.isFinite(code) ? String.fromCodePoint(code) : '';
    })
    .replace(/&#(\d+);/g, (_, dec: string) => {
      const code = parseInt(dec, 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : '';
    })
    .replace(/&amp;/g, '&');
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Extracts inner XML content of all matching `<tagName>...</tagName>` blocks.
 * Properly ignores self-closing tags and tracks nesting depth for same-name tags.
 */
export function getAllBlocks(xml: string, tagName: string): string[] {
  if (!xml || !tagName) return [];
  const results: string[] = [];
  const escaped = escapeRegex(tagName);
  const tagRe = new RegExp(`<(/?)${escaped}(?=[\\s/>])([^>]*)>`, 'gi');

  let depth = 0;
  let contentStart = -1;
  let match: RegExpExecArray | null;

  while ((match = tagRe.exec(xml)) !== null) {
    const isClosing = match[1] === '/';
    const attrs = match[2] ?? '';
    const isSelfClosing = !isClosing && /\/\s*$/.test(attrs);

    if (isSelfClosing) {
      continue;
    }

    if (!isClosing) {
      if (depth === 0) {
        contentStart = match.index + match[0].length;
      }
      depth++;
    } else if (depth > 0) {
      depth--;
      if (depth === 0 && contentStart !== -1) {
        results.push(xml.slice(contentStart, match.index));
        contentStart = -1;
      }
    }
  }

  return results;
}

/**
 * Extracts trimmed, entity-decoded text content of the first matching `<tagName>`.
 * Returns `null` if the tag is missing, self-closing, or empty.
 */
export function getTagText(xml: string, tagName: string): string | null {
  if (!xml || !tagName) return null;
  const blocks = getAllBlocks(xml, tagName);
  if (blocks.length === 0) return null;

  const raw = blocks[0];
  const withoutTags = raw.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/<[^>]+>/g, '');
  const decoded = decodeXmlEntities(withoutTags).replace(/\s+/g, ' ').trim();
  return decoded.length > 0 ? decoded : null;
}

/**
 * Navigates a nested element path (e.g. ['primaryIssuer', 'issuerAddress', 'city'])
 * and returns the text of the leaf tag, or `null` if any segment is missing.
 */
export function getPathText(xml: string, path: string[]): string | null {
  if (!xml || path.length === 0) return null;
  let current = xml;
  for (let i = 0; i < path.length - 1; i++) {
    const blocks = getAllBlocks(current, path[i]);
    if (blocks.length === 0) return null;
    current = blocks[0];
  }
  return getTagText(current, path[path.length - 1]);
}
