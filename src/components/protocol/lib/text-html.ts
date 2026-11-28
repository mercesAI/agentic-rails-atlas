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
  const hex = hexPieces(word);
  if (hex) return hex;
  const pieces = breakParts(word);
  if (pieces.length > 1 || word.length < BREAK_MIN) return pieces;
  return word.split(/(?<=[a-z0-9])(?=[A-Z][a-z])|(?<=[,(])(?=[\w$])/).filter(Boolean);
}

/** A long hexadecimal value (an address or a hash): it may wrap between groups of eight digits, never elsewhere. */
const HEX = /^(\W*)(0x[0-9a-fA-F]{20,})(\W*)$/;

/** The pieces of a long hexadecimal word ("0x54728931", "9C3e6aed", ...), or null for any other word. */
export function hexPieces(word: string): string[] | null {
  const m = HEX.exec(word);
  if (!m) return null;
  const [, lead = '', value = '', tail = ''] = m;
  const groups = value.slice(2).match(/.{1,8}/g) ?? [];
  const pieces = [`${lead}0x${groups[0] ?? ''}`, ...groups.slice(1)];
  pieces[pieces.length - 1] += tail;
  return pieces;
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
