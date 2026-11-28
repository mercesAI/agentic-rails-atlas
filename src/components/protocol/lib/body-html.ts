/**
 * Build-time touches to the rendered HTML of section B (the MDX body), so the explanation reads well at every width:
 * - every YYYY-MM-DD date in running text becomes a <time> element, which never breaks at its hyphens (a date in
 *   inline code is held whole the same way, without the element);
 * - long identifiers in inline code (snake_case error codes, dotted names, paths) get break opportunities between
 *   their parts (lib/break-points.ts), so a phone line wraps after an underscore or a slash instead of mid-word;
 * - the first spec-only block gets an id, so the reading bar can link to it in Spec-deep mode.
 * Code blocks (<pre>), scripts, styles and existing <time> elements are left alone; tags and attribute values are
 * never changed. Pure string functions, unit tested in tests/unit/islands/body-html.test.ts.
 */
import { breakParts } from '../../../lib/break-points';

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

/** Wraps the dates in one text chunk (HTML-escaped text between tags). */
function datesToTime(text: string): string {
  return text.replace(DATE, (d) => `<time datetime="${d}">${d}</time>`);
}

/** Break opportunities in one text chunk of inline code; a date inside it stays on one line. */
function codeText(text: string): string {
  return breakParts(text)
    .map((piece) => piece.replace(DATE, (d) => `<span class="keep-id">${d}</span>`))
    .join('<wbr>');
}

/**
 * Applies the date and inline-code rules to an HTML fragment. Text inside <pre>, <script>, <style>, <textarea> and
 * <time> is copied unchanged; text inside <code> (outside <pre>) gets identifier breaks; other text gets <time> dates.
 */
export function polishBodyHtml(html: string): string {
  const out: string[] = [];
  const skip: string[] = [];
  let code = 0;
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
      continue;
    }
    if (skip.length) out.push(chunk);
    else if (code > 0) out.push(codeText(chunk));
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
