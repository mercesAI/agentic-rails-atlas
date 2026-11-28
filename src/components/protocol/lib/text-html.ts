/**
 * Plain data text (persona lists, resource notes, paper summaries, timeline entries) as safe HTML that wraps well
 * in narrow columns and on phones:
 * - every YYYY-MM-DD date becomes a <time> element, which never breaks at its hyphens;
 * - a short hyphenated token with a digit (ERC-8004, draft-01) stays on one line;
 * - a long identifier gets break opportunities between its parts: after the separators of a path, a dotted name or
 *   a snake_case field (lib/break-points.ts), or between the words of a camelCase name (wrapFetch|With|Payment),
 *   so a column never splits it inside a part.
 * The text is HTML-escaped; joined without tags it gives the input back. Unit tested in
 * tests/unit/islands/text-html.test.ts.
 */
import { BREAK_MIN, breakParts } from '../../../lib/break-points';

const DATE_SPLIT = /((?<![\d-])\d{4}-\d{2}-\d{2}(?![\d-]))/;
/** Hyphenated tokens up to this length that hold a digit stay whole (as in ui/Breakable.astro). */
const KEEP_MAX = 20;

const escape = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/**
 * The parts of one long word between which it may wrap: after the separators of a path, a dotted name or a
 * snake_case field (lib/break-points.ts); in a word without those, between the words of a camelCase name and after
 * the commas and the opening bracket of a signature ("TransferWith|Authorization(|address,|uint256)"). A short
 * word is one part.
 */
export function wordPieces(word: string): string[] {
  const pieces = breakParts(word);
  if (pieces.length > 1 || word.length < BREAK_MIN) return pieces;
  return word.split(/(?<=[a-z0-9])(?=[A-Z][a-z])|(?<=[,(])(?=[\w$])/).filter(Boolean);
}

/** One word without dates: its parts joined by break opportunities, a kept token, or plain. */
function wordHtml(word: string): string {
  if (!word) return '';
  const pieces = wordPieces(word);
  if (pieces.length > 1) return pieces.map(escape).join('<wbr>');
  if (/\S-\S/.test(word) && /\d/.test(word) && word.length <= KEEP_MAX) return `<span class="keep-id">${escape(word)}</span>`;
  return escape(word);
}

export function textHtml(text: string): string {
  return text
    .split(/(\s+)/)
    .map((token) => {
      if (!token || /^\s+$/.test(token)) return escape(token);
      return token
        .split(DATE_SPLIT)
        .map((part, i) => (i % 2 === 1 ? `<time datetime="${part}">${part}</time>` : wordHtml(part)))
        .join('');
    })
    .join('');
}
