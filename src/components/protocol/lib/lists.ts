/**
 * Grouping of the protocol page lists: resources (section F), publications (section G) and timeline events
 * (section M). Pure functions over the content data, so every count the page shows is computed here at build time.
 * Unit tested in tests/unit/islands/lists.test.ts.
 */
import type { Publication, Resource, TimelineEvent } from '../../../lib/schemas';

// ---------------------------------------------------------------------------------------------------- resources

/** Resource groups of section F, in page order, with the resource types each one gathers. */
export const RESOURCE_GROUPS = [
  { id: 'specs', title: 'Specifications and standards', types: ['spec', 'standard'] },
  { id: 'code', title: 'Code and SDKs', types: ['repo', 'sdk', 'tool'] },
  { id: 'docs', title: 'Documentation', types: ['docs', 'tutorial'] },
  { id: 'news', title: 'Announcements', types: ['announcement'] },
  { id: 'analysis', title: 'Analysis, media and community', types: ['analysis', 'talk', 'podcast', 'dataset', 'community'] },
] as const;

export interface ResourceGroup {
  id: string;
  title: string;
  items: Resource[];
}

/**
 * The "start here" resources first (data order), then the others by group (data order inside a group). A type no
 * group names goes to the last group, so no resource is ever dropped. Empty groups are left out.
 */
export function groupResources(resources: Resource[]): { start: Resource[]; groups: ResourceGroup[] } {
  const start = resources.filter((r) => r.startHere);
  const others = resources.filter((r) => !r.startHere);
  const last = RESOURCE_GROUPS[RESOURCE_GROUPS.length - 1]!.id;
  const groupId = (r: Resource): string => RESOURCE_GROUPS.find((g) => (g.types as readonly string[]).includes(r.type))?.id ?? last;
  const groups = RESOURCE_GROUPS.map((g) => ({ id: g.id, title: g.title, items: others.filter((r) => groupId(r) === g.id) })).filter(
    (g) => g.items.length > 0,
  );
  return { start, groups };
}

// ---------------------------------------------------------------------------------------------------- publications

/** Publication groups of section G, in page order (grey literature last). */
export const PUBLICATION_GROUPS = [
  { id: 'direct', title: 'Directly about this protocol' },
  { id: 'related', title: 'Closely related mechanisms' },
  { id: 'foundation', title: 'Foundations' },
  { id: 'security', title: 'Security' },
  { id: 'economics', title: 'Economics and markets' },
  { id: 'law', title: 'Law and governance' },
  { id: 'grey', title: 'Grey literature: central banks, standards drafts and white papers' },
] as const;

/** Papers shown before a group's disclosure: five in the group about the protocol itself, three in the others. */
export const PUBLICATIONS_SHOWN: Record<string, number> = { direct: 5 };
const SHOWN_DEFAULT = 3;

export interface PublicationGroup {
  id: string;
  title: string;
  items: Publication[];
  /** The first papers, always on the page. */
  shown: Publication[];
  /** The rest, in the group's disclosure. */
  more: Publication[];
}

const has = (p: Publication, words: string[]) => p.themes.some((t) => words.some((w) => t.toLowerCase().includes(w)));

/** The group of one paper: its relation first (direct, grey), then its themes. */
export function publicationGroupOf(p: Publication): string {
  if (p.relation === 'direct') return 'direct';
  if (p.relation === 'grey') return 'grey';
  if (has(p, ['security', 'attack', 'threat', 'privacy'])) return 'security';
  if (has(p, ['economic', 'market', 'pricing', 'micropayment-economics'])) return 'economics';
  if (has(p, ['law', 'legal', 'governance', 'policy', 'regulation'])) return 'law';
  return p.relation === 'foundation' ? 'foundation' : 'related';
}

/** Newest year first, then by title. */
export const byYearThenTitle = (a: Publication, b: Publication) => b.year - a.year || a.title.localeCompare(b.title);

export function groupPublications(publications: Publication[]): PublicationGroup[] {
  return PUBLICATION_GROUPS.map((g) => {
    const items = publications.filter((p) => publicationGroupOf(p) === g.id).sort(byYearThenTitle);
    const n = PUBLICATIONS_SHOWN[g.id] ?? SHOWN_DEFAULT;
    // A disclosure that would hold a single paper is not worth its click: show that one too.
    const cut = items.length <= n + 1 ? items.length : n;
    return { id: g.id, title: g.title, items, shown: items.slice(0, cut), more: items.slice(cut) };
  }).filter((g) => g.items.length > 0);
}

// ---------------------------------------------------------------------------------------------------- timeline

/** Years with more events than this get month markers too. */
export const MONTH_MARKERS_FROM = 15;

export interface TimelineMonth {
  /** YYYY-MM */
  key: string;
  events: TimelineEvent[];
}

export interface TimelineYear {
  year: string;
  events: TimelineEvent[];
  /** Month buckets, oldest first; one bucket holding every event when the year has no month markers. */
  months: TimelineMonth[];
  /** True when the year shows month markers. */
  byMonth: boolean;
}

/** Events oldest first (a stable sort keeps the data order on the same day), bucketed by year and, in busy years, by month. */
export function timelineYears(events: TimelineEvent[]): TimelineYear[] {
  const sorted = [...events].sort((a, b) => a.date.localeCompare(b.date));
  const years: TimelineYear[] = [];
  for (const e of sorted) {
    const y = e.date.slice(0, 4);
    let year = years[years.length - 1];
    if (!year || year.year !== y) {
      year = { year: y, events: [], months: [], byMonth: false };
      years.push(year);
    }
    year.events.push(e);
  }
  for (const year of years) {
    year.byMonth = year.events.length > MONTH_MARKERS_FROM;
    if (!year.byMonth) {
      year.months = [{ key: year.year, events: year.events }];
      continue;
    }
    for (const e of year.events) {
      const key = e.date.slice(0, 7);
      const month = year.months[year.months.length - 1];
      if (month && month.key === key) month.events.push(e);
      else year.months.push({ key, events: [e] });
    }
  }
  return years;
}

/** Event counts by kind, most frequent first (ties in the order given). */
export function kindCounts(events: TimelineEvent[], order: readonly string[]): { kind: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const e of events) counts.set(e.kind, (counts.get(e.kind) ?? 0) + 1);
  const rank = (k: string) => {
    const i = order.indexOf(k);
    return i < 0 ? order.length : i;
  };
  return [...counts.entries()]
    .map(([kind, count]) => ({ kind, count }))
    .sort((a, b) => b.count - a.count || rank(a.kind) - rank(b.kind));
}

/** The newest event (the last one on the newest day in data order). */
export function latestEvent(events: TimelineEvent[]): TimelineEvent | undefined {
  let latest: TimelineEvent | undefined;
  for (const e of events) if (!latest || e.date >= latest.date) latest = e;
  return latest;
}
