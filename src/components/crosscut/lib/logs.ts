/**
 * The Markdown logs that /methodology/ renders (research/blocked.md, research/conflicts.md, ATLAS_ERRATA.md): split
 * at their level-2 headings and counted, so each part can sit in a disclosure that states its size; and their HTML
 * made safe for a phone column.
 */
import { breakHtml } from '../../../lib/break-points';

export interface LogPart {
  /** The level-2 heading, or null for the text before the first one. */
  title: string | null;
  body: string;
}

/** The text before the first level-2 heading (title null), then one part per heading; empty parts are dropped. */
export function splitSections(md: string): LogPart[] {
  const parts: LogPart[] = [];
  let title: string | null = null;
  let lines: string[] = [];
  const flush = () => {
    const body = lines.join('\n').trim();
    if (body || title) parts.push({ title, body });
  };
  for (const line of md.split('\n')) {
    const m = /^## +(.+?)\s*$/.exec(line);
    if (m) {
      flush();
      title = m[1] ?? '';
      lines = [];
    } else lines.push(line);
  }
  flush();
  return parts.filter((p) => p.body !== '' || p.title !== null);
}

/** Entries of a bullet log: lines that start a list item. */
export function bulletCount(md: string): number {
  return (md.match(/^- /gm) ?? []).length;
}

/** Body rows of the Markdown tables in a text: table lines that are neither a header row nor the separator row. */
export function tableRows(md: string): number {
  let rows = 0;
  let inTable = false;
  let header = false;
  for (const line of md.split('\n')) {
    if (!line.startsWith('|')) {
      inTable = false;
      continue;
    }
    if (!inTable) {
      inTable = true;
      header = true;
      continue;
    }
    if (header && /^\|[\s:|-]+\|?\s*$/.test(line)) {
      header = false;
      continue;
    }
    rows += 1;
  }
  return rows;
}

/** A part's text without its tables (an introduction above them). */
export function withoutTables(md: string): string {
  return md
    .split('\n')
    .filter((l) => !l.startsWith('|'))
    .join('\n')
    .trim();
}

/** Only the tables of a part. */
export function tablesOf(md: string): string {
  return md
    .split('\n')
    .filter((l) => l.startsWith('|'))
    .join('\n')
    .trim();
}

export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** A word at least this long needs a place to break, or a box of its own, to fit a 320 px column. */
const LONG_MIN = 28;

/** True when the browser can wrap `word` into pieces shorter than LONG_MIN after its hyphens ("standards-for-trusted"). */
export function wrapsAtHyphens(word: string): boolean {
  return word.split(/(?<=-)(?=\S)/u).every((piece) => piece.length < LONG_MIN);
}

/** Every YYYY-MM-DD date in a stretch of text as a <time>, which never breaks at its hyphens (global.css). */
export function keepDates(text: string): string {
  return text.replace(/(?<!\d)(\d{4}-\d{2}-\d{2})(?!\d)/g, '<time datetime="$1">$1</time>');
}

/**
 * Rendered log HTML for a phone column. Long URLs, paths and dotted names may wrap after their separators
 * (lib/break-points.ts) and hyphenated slugs after their hyphens, so neither widens the page nor splits inside a
 * word; dates stay whole. A long word with no place to break at all (a 42-character hex address) sits in a
 * sideways-scrolling span that is a tab stop (scroll-words.ts keeps it one only while it overflows). Inside a link,
 * where a scroller would be a second, unnamed target, such a word is cut with an ellipsis instead; the link text
 * keeps the whole word.
 */
export function phoneSafeHtml(html: string): string {
  let inLink = 0;
  const boxed = breakHtml(html)
    .split(/(<[^>]*>)/)
    .map((chunk) => {
      if (chunk.startsWith('<')) {
        if (/^<a[\s>]/i.test(chunk)) inLink += 1;
        else if (/^<\/a\s*>/i.test(chunk)) inLink = Math.max(0, inLink - 1);
        return chunk;
      }
      return chunk.replace(new RegExp(`[^\\s]{${LONG_MIN},}`, 'gu'), (w) => {
        if (wrapsAtHyphens(w)) return w;
        return inLink > 0 ? `<span class="cc-cutword">${w}</span>` : `<span class="cc-scrollword" tabindex="0">${w}</span>`;
      });
    })
    .join('');
  return boxed
    .split(/(<[^>]*>)/)
    .map((chunk) => (chunk.startsWith('<') ? chunk : keepDates(chunk)))
    .join('');
}
