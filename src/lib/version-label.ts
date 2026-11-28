/**
 * Formatting for `latestVersion` (a sentence-like label plus a date). The label is never joined to the
 * date with a comma: pages show its head (the text before the first parenthesis, semicolon or sentence
 * break, for example "Spec v2.0"), the rest as a note, and the date as its own labeled field, which is
 * dropped when the head already states it. A trailing "; launched" (or released, published, posted)
 * becomes the date's label, so "...; launched" with 2025-10-14 reads "Launched 2025-10-14".
 * Pure and dependency-free, so client islands can use it.
 */

export interface VersionParts {
  /** Short form, for cards and tiles. */
  head: string;
  /** The remainder of the label (may be empty), with the parentheses of a leading group removed. */
  rest: string;
  /** The version date (YYYY-MM-DD). */
  date: string;
  /** Label for the date field: "Dated", or the verb the label ended with. */
  dateLabel: string;
  /** False when the head already contains the date, so it need not be shown twice. */
  showDate: boolean;
  /**
   * True when the rest of the label states the date: a page that shows the rest in full beside the head need not show
   * the date field as well (one that folds the rest away keeps the field).
   */
  dateInRest: boolean;
}

const TRAILING_VERB = /[;,]\s*(launched|released|published|posted)\s*$/i;

/** Index of the closing parenthesis that matches the opening one at `open`, or -1. */
function matchParen(s: string, open: number): number {
  let depth = 0;
  for (let i = open; i < s.length; i++) {
    if (s[i] === '(') depth += 1;
    else if (s[i] === ')') {
      depth -= 1;
      if (depth === 0) return i;
    }
  }
  return -1;
}

export function versionParts(label: string, date: string): VersionParts {
  let text = label.trim();
  let dateLabel = 'Dated';
  const verb = TRAILING_VERB.exec(text);
  if (verb) {
    const word = verb[1]!.toLowerCase();
    dateLabel = word.charAt(0).toUpperCase() + word.slice(1);
    text = text.slice(0, verb.index).trim();
  }

  const cuts = [text.indexOf(' ('), text.indexOf('; '), text.search(/\.\s/)].filter((i) => i > 0);
  const cut = cuts.length ? Math.min(...cuts) : -1;
  const head = (cut > 0 ? text.slice(0, cut) : text).trim();
  let rest = cut > 0 ? text.slice(cut).trim() : '';
  rest = rest.replace(/^[;.]\s*/, '');
  if (rest.startsWith('(')) {
    const close = matchParen(rest, 0);
    if (close > 0) rest = `${rest.slice(1, close)}${rest.slice(close + 1)}`.trim();
  }
  rest = rest.replace(/^[;,.]\s*/, '').trim();
  return { head, rest, date, dateLabel, showDate: !head.includes(date), dateInRest: rest.includes(date) };
}
