/**
 * Pure helpers for `pnpm watch` (scripts/watch.ts): the watch list's shape, feed parsing, date filters and the
 * report. No network and no file access, so each piece is unit tested on fixtures.
 */

export interface WatchFeed {
  label: string;
  url: string;
  /** Case-insensitive regular expression on the item title; items that do not match are left out. */
  match?: string;
  /** Case-insensitive regular expression on the item link, for feeds that mix news with other articles. */
  linkMatch?: string;
}

export interface WatchArea {
  key: string;
  label: string;
  repos?: string[];
  npm?: string[];
  pypi?: string[];
  crates?: string[];
  go?: string[];
  gems?: string[];
  drafts?: string[];
  ercs?: number[];
  feeds?: WatchFeed[];
  manual?: string[];
}

export interface WatchList {
  about?: string;
  areas: WatchArea[];
}

/** One change the watch found. `date` is the item's own date (YYYY-MM-DD) when known. */
export interface WatchItem {
  kind: 'commits' | 'release' | 'advisory' | 'version' | 'draft' | 'erc' | 'feed';
  what: string;
  date?: string;
  url?: string;
  detail?: string;
}

export interface AreaResult {
  key: string;
  label: string;
  items: WatchItem[];
  /** Checks that failed (host, status), so a quiet area is never mistaken for a checked one. */
  errors: string[];
  manual: string[];
}

export interface FeedEntry {
  title: string;
  link: string;
  /** ISO date-time, or '' when the entry has no readable date. */
  date: string;
}

/** Throws on a watch list that a typo would make silently check nothing. */
export function validateWatchList(value: unknown): WatchList {
  const list = value as WatchList;
  if (!list || !Array.isArray(list.areas)) throw new Error('watch list: "areas" must be an array');
  const keys = new Set<string>();
  const arrays = ['repos', 'npm', 'pypi', 'crates', 'go', 'gems', 'drafts', 'ercs', 'feeds', 'manual'] as const;
  for (const a of list.areas) {
    if (!a.key || !a.label) throw new Error('watch list: every area needs a key and a label');
    if (keys.has(a.key)) throw new Error(`watch list: duplicate area key ${a.key}`);
    keys.add(a.key);
    for (const k of arrays) {
      if (a[k] !== undefined && !Array.isArray(a[k])) throw new Error(`watch list: ${a.key}.${k} must be an array`);
    }
    for (const r of a.repos ?? []) if (!/^[\w.-]+\/[\w.-]+$/.test(r)) throw new Error(`watch list: ${a.key} repo "${r}" is not owner/name`);
    for (const f of a.feeds ?? []) {
      if (!/^https:\/\//.test(f.url)) throw new Error(`watch list: ${a.key} feed "${f.label}" needs an https url`);
      if (f.match) new RegExp(f.match, 'i');
      if (f.linkMatch) new RegExp(f.linkMatch, 'i');
    }
    for (const n of a.ercs ?? []) if (!Number.isInteger(n)) throw new Error(`watch list: ${a.key} erc "${n}" is not a number`);
  }
  return list;
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };

export function decodeXml(s: string): string {
  return s
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    // Tags go before entities are decoded, so an escaped "&lt;b&gt;" in a title stays as text.
    .replace(/<[^>]+>/g, '')
    .replace(/&#x([0-9a-f]+);/gi, (_, h: string) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d: string) => String.fromCodePoint(Number(d)))
    .replace(/&(amp|lt|gt|quot|apos|nbsp);/g, (_, n: string) => ENTITIES[n] ?? '')
    .replace(/\s+/g, ' ')
    .trim();
}

function tag(block: string, name: string): string {
  const m = block.match(new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`, 'i'));
  return m ? decodeXml(m[1] ?? '') : '';
}

function toIso(raw: string): string {
  if (!raw) return '';
  const t = Date.parse(raw);
  return Number.isNaN(t) ? '' : new Date(t).toISOString();
}

/** Entries of an RSS 2.0 or Atom feed, in document order. */
export function parseFeed(xml: string): FeedEntry[] {
  const out: FeedEntry[] = [];
  const items = xml.match(/<item\b[\s\S]*?<\/item>/gi);
  if (items) {
    for (const block of items) {
      out.push({ title: tag(block, 'title'), link: tag(block, 'link') || tag(block, 'guid'), date: toIso(tag(block, 'pubDate') || tag(block, 'dc:date')) });
    }
    return out;
  }
  for (const block of xml.match(/<entry\b[\s\S]*?<\/entry>/gi) ?? []) {
    const href = block.match(/<link\b[^>]*href="([^"]+)"/i)?.[1] ?? tag(block, 'link');
    out.push({ title: tag(block, 'title'), link: decodeXml(href), date: toIso(tag(block, 'published') || tag(block, 'updated')) });
  }
  return out;
}

/** Feed entries dated on or after `since` (YYYY-MM-DD) whose title matches the feed's pattern. Undated entries are left out. */
export function feedItems(entries: FeedEntry[], feed: WatchFeed, since: string): WatchItem[] {
  const re = feed.match ? new RegExp(feed.match, 'i') : null;
  const linkRe = feed.linkMatch ? new RegExp(feed.linkMatch, 'i') : null;
  return entries
    .filter((e) => e.date && e.date.slice(0, 10) >= since && (!re || re.test(e.title)) && (!linkRe || linkRe.test(e.link)))
    .map((e) => ({ kind: 'feed' as const, what: `${feed.label}: ${e.title}`, date: e.date.slice(0, 10), url: e.link }));
}

/**
 * Versions published on or after `since`, newest first, from a map of version to ISO time. Semver pre-releases
 * (a hyphen after the version core, such as 0.0.0-main-20261223 or 1.2.0-rc.1) are left out: nightly builds would
 * bury the releases.
 */
export function versionsSince(times: Record<string, string>, since: string): { version: string; date: string }[] {
  return Object.entries(times)
    .filter(([v, t]) => v !== 'created' && v !== 'modified' && !/^\d+\.\d+\.\d+-/.test(v) && typeof t === 'string' && t.slice(0, 10) >= since)
    .map(([version, t]) => ({ version, date: t.slice(0, 10) }))
    .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
}

/** The `status:` line of an ERC file's front matter, or '' when absent. */
export function ercStatus(markdown: string): string {
  const front = markdown.match(/^---\s*\n([\s\S]*?)\n---/);
  return front?.[1]?.match(/^status:\s*(.+)$/m)?.[1]?.trim() ?? '';
}

/** Default start of the window: the day of the last run, else seven days before today. */
export function defaultSince(today: string, lastRun?: string): string {
  if (lastRun && /^\d{4}-\d{2}-\d{2}/.test(lastRun)) return lastRun.slice(0, 10);
  const d = new Date(`${today}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - 7);
  return d.toISOString().slice(0, 10);
}

/** One line for a run of versions: the newest six, then how many more. */
export function versionList(versions: { version: string }[], max = 6): string {
  const shown = versions.slice(0, max).map((v) => v.version).join(', ');
  return versions.length > max ? `${shown} and ${versions.length - max} more` : shown;
}

const KIND_ORDER: WatchItem['kind'][] = ['advisory', 'release', 'version', 'draft', 'erc', 'feed', 'commits'];

/** The Markdown report: one section per area with changes first, quiet areas listed at the end. */
export function renderReport(results: AreaResult[], since: string, today: string): string {
  const lines = [`# Watch report ${today}`, '', `Changes dated ${since} to ${today}. Generated by \`pnpm watch\`; read each item at its source before writing.`, ''];
  const total = results.reduce((n, r) => n + r.items.length, 0);
  lines.push(`${total} items in ${results.filter((r) => r.items.length).length} of ${results.length} areas; ${results.reduce((n, r) => n + r.errors.length, 0)} checks failed.`, '');
  for (const r of [...results].sort((a, b) => b.items.length - a.items.length)) {
    lines.push(`## ${r.label}`, '');
    if (!r.items.length) lines.push('No changes found.', '');
    const sorted = [...r.items].sort((a, b) => KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind) || (b.date ?? '').localeCompare(a.date ?? ''));
    for (const it of sorted) {
      const date = it.date ? `${it.date} ` : '';
      const link = it.url ? ` (${it.url})` : '';
      lines.push(`- ${date}**${it.kind}** ${it.what}${link}${it.detail ? `\n  ${it.detail}` : ''}`);
    }
    if (r.items.length) lines.push('');
    if (r.errors.length) lines.push('Checks that failed:', ...r.errors.map((e) => `- ${e}`), '');
    if (r.manual.length) lines.push('Check by hand (no feed, or refuses automated clients):', ...r.manual.map((m) => `- ${m}`), '');
  }
  return `${lines.join('\n').trimEnd()}\n`;
}
