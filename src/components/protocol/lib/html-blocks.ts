/**
 * Rendered HTML of a run of top-level blocks (paragraphs, lists, tables from MDX), split after its first block, and
 * the number of words a reader sees in a fragment. Used to show the first paragraph of a long text and fold the rest.
 */

const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr']);

/**
 * The first top-level element of `html` and everything after it. When `html` does not start with an element, or the
 * first element never closes, `rest` is empty and `lead` is the whole text, so nothing is ever lost.
 */
export function splitFirstBlock(html: string): { lead: string; rest: string } {
  const text = html.trim();
  if (!text.startsWith('<')) return { lead: text, rest: '' };
  const tag = /<\/?([a-zA-Z][\w-]*)[^>]*?(\/?)>/g;
  let depth = 0;
  for (let m = tag.exec(text); m; m = tag.exec(text)) {
    const [whole, rawName, selfClosing] = m;
    const name = rawName!.toLowerCase();
    if (VOID.has(name) || selfClosing) {
      if (depth === 0) return { lead: text.slice(0, m.index + whole.length), rest: text.slice(m.index + whole.length).trim() };
      continue;
    }
    depth += whole.startsWith('</') ? -1 : 1;
    if (depth === 0) return { lead: text.slice(0, m.index + whole.length), rest: text.slice(m.index + whole.length).trim() };
  }
  return { lead: text, rest: '' };
}

/** Inline elements: their tags sit inside a word (`dev.<wbr>ucp`, `v<time>2026-08-25</time>`), so they join it. */
const INLINE = /^<\/?(a|abbr|b|bdi|button|code|em|i|kbd|mark|q|s|small|span|strong|sub|sup|time|u|var|wbr)\b[^>]*>$/i;

/** Words a reader sees in an HTML fragment: citation markers (<sup class="cite">) and tags left out. */
export function wordCount(html: string): number {
  const text = html
    .replace(/<sup class="cite"[\s\S]*?<\/sup>/g, ' ')
    .replace(/<[^>]+>/g, (t) => (INLINE.test(t) ? '' : ' '))
    .replace(/&(nbsp|#160|#xa0);/gi, ' ')
    .replace(/&[a-z#0-9]+;/gi, '');
  return text.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length;
}
