/**
 * Multi-lane timeline model for /timeline/ (pure, unit tested; the page and the island share it).
 * Lanes: one per protocol (from each timeline.json), then Standards, Policy, Market and Prehistory
 * (from timeline-global.json). Filters by lane, kind, confidence, text and a year range (the zoom).
 * The axis is fitted to the events that pass the filters, with one empty month on each side, so a
 * single late event never leaves a blank year. Markers bucket events per lane by month when the
 * events span five years or fewer and by year otherwise, so dots never pile up.
 */
import { breakParts } from '../../../lib/break-points';
import { dayNumber, monthOf, yearOf } from './dates';

export type Confidence = 'verified' | 'reported' | 'unverified';

export interface HubSourceRef {
  /** Footer number on the page (links to #src-N). */
  n: number;
  id: string;
  title: string;
}

export interface HubEvent {
  id: string;
  date: string;
  lane: string;
  title: string;
  detail?: string;
  kind: string;
  confidence: Confidence;
  sources: HubSourceRef[];
}

export interface Lane {
  id: string;
  label: string;
  group: 'protocol' | 'global';
}

/** A lane as the island draws it: a short label for the lane column and chips, and the protocol family. */
export interface LaneInfo extends Lane {
  short: string;
  family?: string;
}

export const GLOBAL_LANES = ['Standards', 'Policy', 'Market', 'Prehistory'] as const;

export const KIND_LABELS: Record<string, string> = {
  announce: 'Announcement',
  release: 'Release',
  governance: 'Governance',
  launch: 'Launch',
  pilot: 'Pilot',
  security: 'Security',
  policy: 'Policy',
  market: 'Market',
  prehistory: 'Prehistory',
};

export { CONFIDENCE_LABELS } from '../../../lib/labels';

export const CONFIDENCES: readonly Confidence[] = ['verified', 'reported', 'unverified'];

export interface ZoomPreset {
  id: string;
  label: string;
  from: number | null;
  to: number | null;
}

export const ZOOM_PRESETS: ZoomPreset[] = [
  { id: 'all', label: 'All years', from: null, to: null },
  { id: 'prehistory', label: 'Before 2020', from: null, to: 2019 },
  { id: 'recent', label: '2020 onward', from: 2020, to: null },
  { id: 'now', label: '2025 onward', from: 2025, to: null },
];

/** The zoom the page opens with. */
export const DEFAULT_ZOOM = 'now';

/** Events the detail panel lists before a marker is selected. */
export const LATEST_COUNT = 6;

/** Events the list view shows at first and adds per "Show more". */
export const LIST_PAGE = 60;

/** Protocol lanes in the given order, then the four global lanes. Unknown global lanes are appended. */
export function buildLanes(protocols: { slug: string; name: string }[], events: HubEvent[]): Lane[] {
  const lanes: Lane[] = protocols.map((p) => ({ id: p.slug, label: p.name, group: 'protocol' }));
  const known = new Set(lanes.map((l) => l.id));
  for (const g of GLOBAL_LANES) {
    lanes.push({ id: g, label: g, group: 'global' });
    known.add(g);
  }
  for (const e of events) {
    if (!known.has(e.lane)) {
      lanes.push({ id: e.lane, label: e.lane, group: 'global' });
      known.add(e.lane);
    }
  }
  return lanes;
}

export function yearBounds(events: { date: string }[]): [number, number] {
  if (events.length === 0) return [2025, 2026];
  let min = Infinity;
  let max = -Infinity;
  for (const e of events) {
    const y = yearOf(e.date);
    if (y < min) min = y;
    if (y > max) max = y;
  }
  return [min, max];
}

export interface TimelineFilter {
  lanes: ReadonlySet<string>;
  kinds: ReadonlySet<string>;
  confidences: ReadonlySet<Confidence>;
  from: number | null;
  to: number | null;
  query?: string;
}

type Facet = 'lanes' | 'kinds' | 'confidences';

/** True when the event passes every filter except the facet named in `except`. */
function passes(e: HubEvent, f: TimelineFilter, q: string, except?: Facet): boolean {
  if (except !== 'lanes' && f.lanes.size > 0 && !f.lanes.has(e.lane)) return false;
  if (except !== 'kinds' && f.kinds.size > 0 && !f.kinds.has(e.kind)) return false;
  if (except !== 'confidences' && f.confidences.size > 0 && !f.confidences.has(e.confidence)) return false;
  const y = yearOf(e.date);
  if (f.from !== null && y < f.from) return false;
  if (f.to !== null && y > f.to) return false;
  if (q && !`${e.title} ${e.detail ?? ''} ${e.lane}`.toLowerCase().includes(q)) return false;
  return true;
}

const normalized = (query?: string): string => query?.trim().toLowerCase() ?? '';

const byDate = (a: HubEvent, b: HubEvent): number =>
  a.date.localeCompare(b.date) || a.lane.localeCompare(b.lane) || a.title.localeCompare(b.title);

/** Events that pass every filter, sorted by date then lane. An empty set means "no restriction". */
export function filterEvents(events: HubEvent[], f: TimelineFilter): HubEvent[] {
  const q = normalized(f.query);
  return events.filter((e) => passes(e, f, q)).sort(byDate);
}

export interface FacetCounts {
  lanes: Record<string, number>;
  kinds: Record<string, number>;
  confidences: Record<string, number>;
}

/**
 * Counts for the filter chips: each value of a facet counts the events that pass every other filter, so a chip
 * says how many events pressing it would show (the usual faceted-search count).
 */
export function facetCounts(events: HubEvent[], f: TimelineFilter): FacetCounts {
  const q = normalized(f.query);
  const out: FacetCounts = { lanes: {}, kinds: {}, confidences: {} };
  for (const e of events) {
    if (passes(e, f, q, 'lanes')) out.lanes[e.lane] = (out.lanes[e.lane] ?? 0) + 1;
    if (passes(e, f, q, 'kinds')) out.kinds[e.kind] = (out.kinds[e.kind] ?? 0) + 1;
    if (passes(e, f, q, 'confidences')) out.confidences[e.confidence] = (out.confidences[e.confidence] ?? 0) + 1;
  }
  return out;
}

export interface Range {
  from: number;
  to: number;
}

/** Resolves the zoom to concrete years using the data bounds. */
export function resolveRange(from: number | null, to: number | null, bounds: [number, number]): Range {
  const lo = from ?? bounds[0];
  const hi = to ?? bounds[1];
  return lo <= hi ? { from: lo, to: hi } : { from: hi, to: lo };
}

export type Bucketing = 'month' | 'year';

/** Month buckets for ranges of five years or fewer, year buckets otherwise. */
export function bucketing(range: Range): Bucketing {
  return range.to - range.from + 1 <= 5 ? 'month' : 'year';
}

// ---------------------------------------------------------------- months and the fitted axis

/** Months since year 0 for a YYYY-MM (or YYYY-MM-DD) string. */
export function monthNumber(month: string): number {
  return Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7)) - 1;
}

export function monthFromNumber(n: number): string {
  const y = Math.floor(n / 12);
  return `${y}-${String(n - y * 12 + 1).padStart(2, '0')}`;
}

export function addMonths(month: string, k: number): string {
  return monthFromNumber(monthNumber(month) + k);
}

/** The drawn time axis: its first and last month (YYYY-MM, both included) and how markers bucket along it. */
export interface Axis {
  start: string;
  end: string;
  mode: Bucketing;
}

/**
 * The axis for a set of events. When they span five calendar years or fewer it runs by month, from the month
 * before the first event to the month after the last one; otherwise by whole years. With no events left it
 * shows the zoom's own years.
 */
export function fitAxis(events: { date: string }[], fallback: Range): Axis {
  let lo = '';
  let hi = '';
  for (const e of events) {
    if (!lo || e.date < lo) lo = e.date;
    if (!hi || e.date > hi) hi = e.date;
  }
  if (!lo) return { start: `${fallback.from}-01`, end: `${fallback.to}-12`, mode: bucketing(fallback) };
  const y0 = yearOf(lo);
  const y1 = yearOf(hi);
  if (y1 - y0 + 1 <= 5) return { start: addMonths(monthOf(lo), -1), end: addMonths(monthOf(hi), 1), mode: 'month' };
  return { start: `${y0}-01`, end: `${y1}-12`, mode: 'year' };
}

/** Number of buckets on an axis: months on a month axis, years on a year axis. */
export function axisUnits(a: Axis): number {
  const months = monthNumber(a.end) - monthNumber(a.start) + 1;
  return a.mode === 'month' ? months : Math.max(1, Math.round(months / 12));
}

/** Percent (0 to 100) of a date along an axis, clamped; the axis ends on the first day after its last month. */
export function place(date: string, a: Axis): number {
  const start = dayNumber(`${a.start}-01`);
  const end = dayNumber(`${addMonths(a.end, 1)}-01`);
  const d = dayNumber(date);
  if (Number.isNaN(d) || end <= start) return 0;
  return Math.min(100, Math.max(0, ((d - start) / (end - start)) * 100));
}

/** True when the date falls on the axis (the build-date rule is drawn only then). */
export function onAxis(date: string, a: Axis): boolean {
  const d = dayNumber(date);
  return d >= dayNumber(`${a.start}-01`) && d < dayNumber(`${addMonths(a.end, 1)}-01`);
}

export const MONTH_LABELS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;

export interface AxisTick {
  /** The boundary the tick marks: the first day of a month (month axis) or a year (year axis). */
  date: string;
  /** Middle of the period that starts here, where its label is centered. */
  center: string;
  /** Text under the tick, or null when the tick is left unlabeled to keep labels apart. */
  label: string | null;
  /** A year boundary on a month axis, a decade boundary on a year axis. */
  major: boolean;
}

/**
 * Ticks for every month (month axis) or year (year axis). Month labels are thinned to every month on short axes,
 * every quarter up to 30 months and every half year beyond; year labels to at most about 12.
 */
export function axisTicks(a: Axis): AxisTick[] {
  const out: AxisTick[] = [];
  if (a.mode === 'month') {
    const n0 = monthNumber(a.start);
    const n1 = monthNumber(a.end);
    const count = n1 - n0 + 1;
    const every = count <= 8 ? 1 : count <= 30 ? 3 : 6;
    for (let n = n0; n <= n1; n++) {
      const m = monthFromNumber(n);
      const i = n % 12;
      out.push({ date: `${m}-01`, center: `${m}-15`, label: i % every === 0 ? MONTH_LABELS[i]! : null, major: i === 0 });
    }
    return out;
  }
  const y0 = yearOf(a.start);
  const y1 = yearOf(a.end);
  const span = y1 - y0 + 1;
  const step = span <= 12 ? 1 : span <= 24 ? 2 : span <= 60 ? 5 : 10;
  for (let y = y0; y <= y1; y++) {
    out.push({ date: `${y}-01-01`, center: `${y}-07-01`, label: (y - y0) % step === 0 ? String(y) : null, major: y % 10 === 0 });
  }
  return out;
}

export interface YearBand {
  year: number;
  /** Start and end of the year's stretch of the axis, in percent. */
  from: number;
  to: number;
}

/** The calendar years a month axis crosses, each clipped to the axis (for the year labels and alternate bands). */
export function yearBands(a: Axis): YearBand[] {
  if (a.mode !== 'month') return [];
  const out: YearBand[] = [];
  for (let y = yearOf(a.start); y <= yearOf(a.end); y++) {
    const from = place(`${y}-01-01`, a);
    const to = place(`${y + 1}-01-01`, a);
    if (to > from) out.push({ year: y, from, to });
  }
  return out;
}

// ---------------------------------------------------------------- markers

export interface Marker {
  key: string;
  lane: string;
  /** YYYY-MM or YYYY. */
  period: string;
  /** Position anchor (the middle of the period). */
  date: string;
  events: HubEvent[];
  /** Lowest confidence in the bucket, so a marker never looks more certain than its weakest event. */
  confidence: Confidence;
}

/** What the chart draws for a marker: everything but the events themselves (the island's first render uses it). */
export interface MarkerSummary {
  key: string;
  lane: string;
  period: string;
  date: string;
  n: number;
  confidence: Confidence;
}

const CONF_ORDER: Record<Confidence, number> = { unverified: 0, reported: 1, verified: 2 };

export function weakest(events: HubEvent[]): Confidence {
  let c: Confidence = 'verified';
  for (const e of events) if (CONF_ORDER[e.confidence] < CONF_ORDER[c]) c = e.confidence;
  return c;
}

/** Position anchor for a bucket: mid-month or mid-year, so neighbors sit one full period apart. */
export function periodCenter(period: string): string {
  return period.length === 7 ? `${period}-15` : `${period}-07-01`;
}

/** Groups filtered events into per-lane markers. */
export function buildMarkers(events: HubEvent[], mode: Bucketing): Marker[] {
  const map = new Map<string, Marker>();
  for (const e of events) {
    const period = mode === 'month' ? monthOf(e.date) : String(yearOf(e.date));
    const key = `${e.lane}::${period}`;
    const m = map.get(key);
    if (m) m.events.push(e);
    else map.set(key, { key, lane: e.lane, period, date: periodCenter(period), events: [e], confidence: e.confidence });
  }
  for (const m of map.values()) m.confidence = weakest(m.events);
  return [...map.values()].sort((a, b) => a.date.localeCompare(b.date) || a.lane.localeCompare(b.lane));
}

export function summarizeMarkers(markers: Marker[]): MarkerSummary[] {
  return markers.map((m) => ({ key: m.key, lane: m.lane, period: m.period, date: m.date, n: m.events.length, confidence: m.confidence }));
}

const CONF_CODE: Record<Confidence, string> = { verified: 'v', reported: 'r', unverified: 'u' };
const CODE_CONF: Record<string, Confidence> = { v: 'verified', r: 'reported', u: 'unverified' };

/**
 * Marker summaries as compact text for island props, one line per marker ("x402 2026-11 15 v"): as objects, every
 * key and quote of about 150 markers is escaped into the page. Lane ids hold no spaces (slugs and one-word lanes).
 */
export function encodeMarkers(markers: MarkerSummary[]): string {
  return markers.map((m) => `${m.lane} ${m.period} ${m.n} ${CONF_CODE[m.confidence]}`).join('\n');
}

export function decodeMarkers(text: string): MarkerSummary[] {
  const out: MarkerSummary[] = [];
  for (const line of text.split('\n')) {
    const [lane, period, n, c] = line.split(' ');
    if (!lane || !period || !n || !c) continue;
    out.push({ key: `${lane}::${period}`, lane, period, date: periodCenter(period), n: Number(n), confidence: CODE_CONF[c] ?? 'unverified' });
  }
  return out;
}

/** Newest first (date, then lane and title for a stable order). */
export function newestFirst(events: HubEvent[]): HubEvent[] {
  return [...events].sort((a, b) => b.date.localeCompare(a.date) || a.lane.localeCompare(b.lane) || a.title.localeCompare(b.title));
}

/** The `n` newest events dated on or before `until` (the build date: later dates are scheduled, not news). */
export function latestEvents(events: HubEvent[], until: string, n = LATEST_COUNT): HubEvent[] {
  return newestFirst(events.filter((e) => e.date <= until)).slice(0, n);
}

/** Everything the chart, the chips and the status line show for one filter state. */
export interface TimelineView {
  filtered: HubEvent[];
  axis: Axis;
  markers: Marker[];
  counts: FacetCounts;
  latest: HubEvent[];
}

export function computeView(events: HubEvent[], f: TimelineFilter, range: Range, until: string): TimelineView {
  const filtered = filterEvents(events, f);
  const axis = fitAxis(filtered, range);
  return { filtered, axis, markers: buildMarkers(filtered, axis.mode), counts: facetCounts(events, f), latest: latestEvents(filtered, until) };
}

/** The serializable part of a view: the island renders its first frame from it before the event data arrives. */
export interface ViewSummary {
  shown: number;
  /** Date of the first and last event that pass the filters ('' when none do). */
  first: string;
  last: string;
  axis: Axis;
  markers: MarkerSummary[];
  counts: FacetCounts;
  latest: HubEvent[];
}

/** A view summary as the page passes it to the island: the markers as compact text (encodeMarkers). */
export type InitialView = Omit<ViewSummary, 'markers'> & { markers: string };

export function toInitialView(v: ViewSummary): InitialView {
  return { ...v, markers: encodeMarkers(v.markers) };
}

export function fromInitialView(v: InitialView): ViewSummary {
  return { ...v, markers: decodeMarkers(v.markers) };
}

export function summarizeView(v: TimelineView): ViewSummary {
  return {
    shown: v.filtered.length,
    first: v.filtered[0]?.date ?? '',
    last: v.filtered.at(-1)?.date ?? '',
    axis: v.axis,
    markers: summarizeMarkers(v.markers),
    counts: v.counts,
    latest: v.latest,
  };
}

// ---------------------------------------------------------------- the event data file

/**
 * The timeline's event data as one compact file: events cite source ids, and each id's footer number and title
 * is listed once, since many events cite the same source.
 */
export interface TimelinePayload {
  events: (Omit<HubEvent, 'sources'> & { sources: string[] })[];
  sources: Record<string, [number, string]>;
}

export function packTimeline(events: HubEvent[]): TimelinePayload {
  const sources: Record<string, [number, string]> = {};
  const packed = events.map((e) => {
    for (const s of e.sources) sources[s.id] ??= [s.n, s.title];
    return { ...e, sources: e.sources.map((s) => s.id) };
  });
  return { events: packed, sources };
}

export function unpackTimeline(p: TimelinePayload): HubEvent[] {
  return p.events.map((e) => ({
    ...e,
    sources: e.sources.map((id) => {
      const [n, title] = p.sources[id] ?? [0, id];
      return { n, id, title };
    }),
  }));
}

// ---------------------------------------------------------------- list view and counts

/** Events grouped by year, newest year last (pass newestFirst output for the reverse). */
export function groupByYear(events: HubEvent[], order: 'asc' | 'desc' = 'asc'): [number, HubEvent[]][] {
  const map = new Map<number, HubEvent[]>();
  for (const e of events) {
    const y = yearOf(e.date);
    const list = map.get(y);
    if (list) list.push(e);
    else map.set(y, [e]);
  }
  return [...map.entries()].sort((a, b) => (order === 'asc' ? a[0] - b[0] : b[0] - a[0]));
}

export function countBy<T>(items: T[], key: (t: T) => string): Record<string, number> {
  const out: Record<string, number> = {};
  for (const i of items) {
    const k = key(i);
    out[k] = (out[k] ?? 0) + 1;
  }
  return out;
}

/** "1 event", "12 events". */
export function plural(n: number, word: string): string {
  return `${n} ${word}${n === 1 ? '' : 's'}`;
}

// ---------------------------------------------------------------- event text on narrow screens

/** A hyphenated token with a digit up to this long stays on one line (ERC-8004, draft-01), as in ui/Breakable.astro. */
const KEEP_MAX = 20;
/** A word this long with nowhere to break (a hex address) scrolls sideways in its own box instead of widening the page. */
const LONG_MIN = 24;

export interface TextSeg {
  s: string;
  /** date: a YYYY-MM-DD date (a <time>); keep: stays on one line; long: scrolls sideways when it does not fit. */
  kind?: 'date' | 'keep' | 'long';
}

/**
 * Event text as pieces with a break opportunity between consecutive pieces (long paths, dotted names and snake_case
 * fields split at their separators, lib/break-points.ts), each piece as segments. Joining every segment gives the
 * text back unchanged. Nothing breaks inside a word: hyphenated words still wrap at their hyphens.
 */
export function textPieces(text: string): TextSeg[][] {
  return breakParts(text).map((piece) =>
    piece.split(/(\d{4}-\d{2}-\d{2})/).flatMap((chunk, i): TextSeg[] => {
      if (i % 2 === 1) return [{ s: chunk, kind: 'date' }];
      return chunk.split(/(\S+)/).flatMap((w, j): TextSeg[] => {
        if (!w) return [];
        if (j % 2 === 0) return [{ s: w }];
        if (w.includes('-') && /\d/.test(w) && w.length <= KEEP_MAX) return [{ s: w, kind: 'keep' }];
        if (w.length >= LONG_MIN && !/[-/.:_]/.test(w)) return [{ s: w, kind: 'long' }];
        return [{ s: w }];
      });
    }),
  );
}
