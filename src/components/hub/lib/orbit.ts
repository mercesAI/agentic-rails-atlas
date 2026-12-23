/**
 * Orbit helpers (pure, unit tested). An orbit item links to /orbit/<slug>/ only when it has a mini page
 * (starred); otherwise it links to its primary external source with an external-link marker.
 */
import { ORBIT_CATEGORIES, ORBIT_CATEGORY_LABELS, RELATION_LABELS, type OrbitCategoryId } from '../../../lib/labels';

export { ORBIT_CATEGORIES, ORBIT_CATEGORY_LABELS, ORBIT_CATEGORY_SHORT_LABELS, RELATION_LABELS, type OrbitCategoryId } from '../../../lib/labels';

export interface OrbitLike {
  slug: string;
  name: string;
  category: string;
  starred: boolean;
  sources: string[];
}

export interface OrbitLink {
  href: string;
  external: boolean;
}

/**
 * Mini page for starred items; else the first primary source in the item's
 * list, else its first source with a URL. Null when nothing resolves.
 */
export function orbitLink(
  item: OrbitLike,
  sources: Map<string, { url: string; primary: boolean }>,
): OrbitLink | null {
  if (item.starred) return { href: `/orbit/${item.slug}/`, external: false };
  const resolved = item.sources.map((id) => sources.get(id)).filter((s): s is { url: string; primary: boolean } => Boolean(s));
  const pick = resolved.find((s) => s.primary) ?? resolved[0];
  return pick ? { href: pick.url, external: true } : null;
}

/** Items grouped by category in the canonical order; starred first, then by name. Empty groups are dropped. */
export function groupOrbit<T extends OrbitLike>(items: T[]): { category: OrbitCategoryId; label: string; items: T[] }[] {
  return ORBIT_CATEGORIES.map((category) => ({
    category,
    label: ORBIT_CATEGORY_LABELS[category],
    items: items
      .filter((i) => i.category === category)
      .sort((a, b) => Number(b.starred) - Number(a.starred) || a.name.localeCompare(b.name)),
  })).filter((g) => g.items.length > 0);
}

/**
 * Words in an MDX body as a reader sees them: component tags (citation markers, callouts), link targets,
 * comments and Markdown punctuation are not words; the text of links and inline code is.
 */
export function noteWords(body: string | undefined): number {
  if (!body) return 0;
  const text = body
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<\/?[A-Za-z][^>]*>/g, ' ')
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/[`*_#>|]/g, ' ');
  return text.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length;
}

/** How a status dot is drawn: the tone of the status's lead phrase, or `other` when the phrase names none. */
export type StatusTone = 'live' | 'draft' | 'pilot' | 'beta' | 'mixed' | 'ended' | 'other';

const TONE_WORDS: Record<Exclude<StatusTone, 'other'>, string[]> = {
  live: ['live', 'final', 'published'],
  draft: ['draft'],
  pilot: ['pilot'],
  beta: ['beta'],
  mixed: ['mixed'],
  ended: ['deprecated', 'archived', 'retired'],
};

export interface StatusParts {
  /** The lead phrase: the text before the first parenthesis, semicolon, colon or sentence break. */
  head: string;
  /** Everything after the lead phrase, separator included, so head + tail is the status as written. */
  tail: string;
  tone: StatusTone;
}

/**
 * A free-text status ("Live (latest release v1.0.1; ...)") split into its lead phrase and the rest, with the
 * tone of its dot. The tone comes only from the first or last word of the lead phrase ("Live", "Working group
 * draft", "Deprecated"); a phrase that names no status ("Community group active") gets the neutral tone.
 */
export function statusParts(status: string): StatusParts {
  const text = status.trim();
  const cuts = [text.indexOf(' ('), text.indexOf('; '), text.indexOf(': '), text.search(/\.\s/)].filter((i) => i > 0);
  const cut = cuts.length ? Math.min(...cuts) : -1;
  const head = cut > 0 ? text.slice(0, cut) : text;
  const tail = cut > 0 ? text.slice(cut) : '';
  const words = head.toLowerCase().split(/[^a-z]+/).filter(Boolean);
  const ends = [words[0], words[words.length - 1]];
  let tone: StatusTone = 'other';
  for (const [t, list] of Object.entries(TONE_WORDS) as [Exclude<StatusTone, 'other'>, string[]][]) {
    if (ends.some((w) => w !== undefined && list.includes(w))) {
      tone = t;
      break;
    }
  }
  return { head, tail, tone };
}

export interface RelationGroup<R> {
  type: string;
  label: string;
  items: R[];
}

/**
 * Relations grouped by type, in the order the relation labels list the types (unknown types last), each group
 * in the order of `rank` (the protocols' own order), so every item lists the eight the same way.
 */
export function groupRelations<R extends { to: string; type: string }>(relations: R[], rank: (slug: string) => number = () => 0): RelationGroup<R>[] {
  const types = Object.keys(RELATION_LABELS);
  const order = (t: string) => (types.indexOf(t) === -1 ? types.length : types.indexOf(t));
  const byType = new Map<string, R[]>();
  for (const r of relations) byType.set(r.type, [...(byType.get(r.type) ?? []), r]);
  return [...byType.entries()]
    .sort(([a], [b]) => order(a) - order(b) || a.localeCompare(b))
    .map(([type, items]) => ({
      type,
      label: RELATION_LABELS[type as keyof typeof RELATION_LABELS] ?? type,
      items: [...items].sort((a, b) => rank(a.to) - rank(b.to)),
    }));
}

/**
 * What a screen reader hears after a short protocol label (a chip, a column head), so the accessible name starts
 * with the visible label and ends with the full name: "ERC-8004" + ": Trustless Agents", "Visa TAP" + " (Visa
 * Trusted Agent Protocol)", "ACP" + " (Agentic Commerce Protocol)". Empty when the label is the full name.
 */
export function chipSuffix(short: string, full: string): string {
  if (short === full) return '';
  if (full.startsWith(short)) return full.slice(short.length);
  const plain = full.replace(/\s*\([^)]*\)\s*$/, '').trim() || full;
  return plain === short ? '' : ` (${plain})`;
}

/** Neighbors of an item in its group's order, for previous and next links on the item's page. */
export function neighbors<T extends { slug: string }>(list: T[], slug: string): { prev?: T; next?: T } {
  const i = list.findIndex((x) => x.slug === slug);
  if (i === -1) return {};
  return { prev: list[i - 1], next: list[i + 1] };
}
