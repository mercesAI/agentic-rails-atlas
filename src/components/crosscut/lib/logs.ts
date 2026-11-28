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

/** A word at least this long with no place to break (a hex address) scrolls sideways on its own. */
const SCROLL_MIN = 28;

/**
 * Rendered log HTML for a phone column: long URLs, paths and dotted names may wrap after their separators
 * (lib/break-points.ts), and a long word with none (a 42-character hex address) sits in a sideways-scrolling span,
 * so neither widens the page nor splits inside a part.
 */
export function phoneSafeHtml(html: string): string {
  return breakHtml(html)
    .split(/(<[^>]*>)/)
    .map((chunk) =>
      chunk.startsWith('<') ? chunk : chunk.replace(new RegExp(`[^\\s]{${SCROLL_MIN},}`, 'g'), (w) => `<span class="cc-scrollword">${w}</span>`),
    )
    .join('');
}
