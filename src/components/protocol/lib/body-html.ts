/**
 * Build-time touches to the rendered HTML of section B (the MDX body), so the explanation reads well at every width:
 * - every YYYY-MM-DD date in running text becomes a <time> element, which never breaks at its hyphens (a date in
 *   inline code is held whole the same way, without the element), and a long hexadecimal address or hash may wrap
 *   only between groups of eight digits;
 * - long identifiers in inline code (snake_case error codes, dotted names, paths, camelCase signatures) get break
 *   opportunities between their parts (wordPieces in text-html.ts), so a phone line wraps after an underscore, a
 *   slash or a comma instead of mid-word;
 * - the first spec-only block gets an id, so the reading bar can link to it in Spec-deep mode.
 * Code blocks (<pre>), scripts, styles and existing <time> elements are left alone; tags and attribute values are
 * never changed. Pure string functions, unit tested in tests/unit/islands/body-html.test.ts.
 */
import { hexPieces, wordPieces } from './text-html';

/** Id of the first block that Spec-deep adds to section B (the reading bar links to it in that mode). */
export const FIRST_SPEC_ID = 'b-spec-first';

/** A YYYY-MM-DD date that is not part of a longer number or date-like token. */
const DATE = /(?<![\d-])\d{4}-\d{2}-\d{2}(?![\d-])/g;

/** Elements whose text is never touched. */
const SKIP = new Set(['pre', 'script', 'style', 'time', 'textarea']);

/** The tag name of a start or end tag chunk ("<code class=x>" gives "code"), lower case. */
function tagName(chunk: string): string {
  return /^<\/?([A-Za-z][^\s/>]*)/.exec(chunk)?.[1]?.toLowerCase() ?? '';
}

/** A long hexadecimal value in running text (an address or a hash). */
const HEX_TOKEN = /(?<![\w])0x[0-9a-fA-F]{20,}(?![\w])/g;

/**
 * One text chunk of running text (HTML-escaped text between tags): its dates become <time> elements and a long
 * hexadecimal value may wrap between groups of eight digits (hexPieces in text-html.ts).
 */
function datesToTime(text: string): string {
  return text
    .replace(DATE, (d) => `<time datetime="${d}">${d}</time>`)
    .replace(HEX_TOKEN, (h) => (hexPieces(h) ?? [h]).join('<wbr>'));
}

/** Break opportunities in one text chunk of inline code (text-html.ts wordPieces); a date inside it stays on one line. */
function codeText(text: string): string {
  return text
    .split(/(\s+)/)
    .map((token) =>
      /^\s*$/.test(token)
        ? token
        : wordPieces(token)
            .map((piece) => piece.replace(DATE, (d) => `<span class="keep-id">${d}</span>`))
            .join('<wbr>'),
    )
    .join('');
}

/**
 * Applies the date and inline-code rules to an HTML fragment. Text inside <pre>, <script>, <style>, <textarea> and
 * <time> is copied unchanged; text inside <code> (outside <pre>) gets identifier breaks, except in a table header
 * cell (a field name is the key of its row: it stays whole and the table scrolls instead, and Chrome would break at
 * a <wbr> even under white-space: nowrap); other text gets <time> dates.
 */
export function polishBodyHtml(html: string): string {
  const out: string[] = [];
  const skip: string[] = [];
  let code = 0;
  let th = 0;
  for (const chunk of html.split(/(<[^>]*>)/)) {
    if (!chunk) continue;
    if (chunk.startsWith('<')) {
      out.push(chunk);
      if (chunk.startsWith('<!')) continue;
      const name = tagName(chunk);
      const closing = chunk.startsWith('</');
      const selfClosing = chunk.endsWith('/>');
      if (SKIP.has(name)) {
        if (closing) {
          const at = skip.lastIndexOf(name);
          if (at >= 0) skip.splice(at, 1);
        } else if (!selfClosing) skip.push(name);
      } else if (name === 'code' && !selfClosing) code += closing ? -1 : 1;
      else if (name === 'th' && !selfClosing) th = Math.max(0, th + (closing ? -1 : 1));
      continue;
    }
    if (skip.length) out.push(chunk);
    else if (code > 0) out.push(th > 0 ? chunk : codeText(chunk));
    else out.push(datesToTime(chunk));
  }
  return out.join('');
}

/** Gives the first spec-only reading-mode block (data-modes="spec") the id `id`; the HTML is unchanged without one. */
export function markFirstSpecBlock(html: string, id: string): string {
  return html.replace(/<div class="mode-block" data-modes="spec"(?=[\s>])/, `<div class="mode-block" data-modes="spec" id="${id}"`);
}

/** Spec-only reading-mode blocks (<Mode spec>) in MDX source: the blocks Spec-deep adds to the explanation. */
export function specBlockCount(source: string): number {
  let n = 0;
  for (const m of source.matchAll(/<Mode\b([^>]*)>/g)) {
    const attrs = (m[1] ?? '').replace(/\/$/, '').trim().split(/\s+/).filter(Boolean);
    if (attrs.length === 1 && attrs[0] === 'spec') n++;
  }
  return n;
}
