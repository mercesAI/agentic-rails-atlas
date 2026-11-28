import { describe, expect, it } from 'vitest';
import {
  addMonths,
  axisTicks,
  axisUnits,
  buildLanes,
  buildMarkers,
  bucketing,
  computeView,
  decodeMarkers,
  encodeMarkers,
  facetCounts,
  filterEvents,
  fitAxis,
  fromInitialView,
  groupByYear,
  latestEvents,
  monthFromNumber,
  monthNumber,
  newestFirst,
  onAxis,
  packTimeline,
  periodCenter,
  place,
  plural,
  resolveRange,
  summarizeMarkers,
  summarizeView,
  textPieces,
  toInitialView,
  unpackTimeline,
  weakest,
  yearBands,
  yearBounds,
  type HubEvent,
  type TimelineFilter,
} from '../../../src/components/hub/lib/timeline';
import { dayNumber, shiftDays } from '../../../src/components/hub/lib/dates';

const ev = (date: string, lane: string, kind = 'release', confidence: HubEvent['confidence'] = 'verified', title = `${lane} ${date}`): HubEvent => ({
  id: `${lane}-${date}-${title}`,
  date,
  lane,
  title,
  kind,
  confidence,
  sources: [{ n: 1, id: 'src-a', title: 'A' }],
});

const events = [
  ev('1997-01-01', 'Prehistory', 'prehistory'),
  ev('2025-05-06', 'x402', 'announce'),
  ev('2025-05-20', 'x402', 'release', 'reported'),
  ev('2026-03-09', 'Policy', 'policy', 'unverified'),
  ev('2026-08-04', 'Policy', 'policy'),
];

const none: TimelineFilter = { lanes: new Set(), kinds: new Set(), confidences: new Set(), from: null, to: null };

describe('dates', () => {
  it('computes day numbers and shifts', () => {
    expect(dayNumber('1970-01-02')).toBe(1);
    expect(Number.isNaN(dayNumber('2026-1-1'))).toBe(true);
    expect(shiftDays('2026-10-11', 90)).toBe('2026-07-13');
  });
});

describe('timeline model', () => {
  it('orders protocol lanes first, then the four global lanes, then strays', () => {
    const lanes = buildLanes([{ slug: 'x402', name: 'x402' }], [...events, ev('2026-01-01', 'Other')]);
    expect(lanes.map((l) => l.id)).toEqual(['x402', 'Standards', 'Policy', 'Market', 'Prehistory', 'Other']);
  });

  it('filters by lane, kind, confidence, year range and query', () => {
    expect(filterEvents(events, none)).toHaveLength(5);
    expect(filterEvents(events, { ...none, lanes: new Set(['x402']) })).toHaveLength(2);
    expect(filterEvents(events, { ...none, kinds: new Set(['policy']) })).toHaveLength(2);
    expect(filterEvents(events, { ...none, confidences: new Set(['unverified']) })).toHaveLength(1);
    expect(filterEvents(events, { ...none, from: 2026 })).toHaveLength(2);
    expect(filterEvents(events, { ...none, to: 2019 })).toHaveLength(1);
    expect(filterEvents(events, { ...none, query: 'no such thing' })).toHaveLength(0);
    expect(filterEvents(events, { ...none, query: 'prehistory' })).toHaveLength(1);
  });

  it('counts each facet against every other filter, so a chip says what pressing it shows', () => {
    const c = facetCounts(events, { ...none, lanes: new Set(['x402']), from: 2025 });
    // Lanes ignore the lane filter itself but keep the year range: 1997 is out.
    expect(c.lanes).toEqual({ x402: 2, Policy: 2 });
    // Kinds and confidences count only the pressed lane.
    expect(c.kinds).toEqual({ announce: 1, release: 1 });
    expect(c.confidences).toEqual({ verified: 1, reported: 1 });
  });

  it('resolves the zoom to years', () => {
    expect(yearBounds(events)).toEqual([1997, 2026]);
    expect(yearBounds([])).toEqual([2025, 2026]);
    expect(resolveRange(2025, null, [1997, 2026])).toEqual({ from: 2025, to: 2026 });
    expect(resolveRange(2026, 2020, [0, 0])).toEqual({ from: 2020, to: 2026 });
  });

  it('does month arithmetic on YYYY-MM', () => {
    expect(monthFromNumber(monthNumber('2026-11'))).toBe('2026-11');
    expect(addMonths('2026-12', 1)).toBe('2027-01');
    expect(addMonths('2025-01', -1)).toBe('2024-12');
    expect(monthNumber('2026-03-09')).toBe(monthNumber('2026-03'));
  });

  it('fits the axis to the events with one empty month on each side, so one late event leaves no blank year', () => {
    const recent = filterEvents(events, { ...none, from: 2025 });
    const axis = fitAxis(recent, { from: 2025, to: 2026 });
    expect(axis).toEqual({ start: '2025-04', end: '2026-09', mode: 'month' });
    expect(axisUnits(axis)).toBe(18);
    // A single event in a later year adds its months, not the whole year.
    const late = fitAxis([...recent, ev('2027-01-18', 'Policy')], { from: 2025, to: 2027 });
    expect(late.end).toBe('2027-02');
    // More than five calendar years: whole years.
    const all = fitAxis(events, { from: 1997, to: 2026 });
    expect(all).toEqual({ start: '1997-01', end: '2026-12', mode: 'year' });
    expect(axisUnits(all)).toBe(30);
    // Nothing left: the zoom's own years.
    expect(fitAxis([], { from: 2020, to: 2026 })).toEqual({ start: '2020-01', end: '2026-12', mode: 'year' });
  });

  it('places dates along the axis and knows what falls on it', () => {
    const axis = { start: '2025-01', end: '2026-12', mode: 'month' as const };
    expect(place('2025-01-01', axis)).toBe(0);
    expect(place('2026-01-01', axis)).toBeCloseTo(50, 0);
    expect(place('2030-01-01', axis)).toBe(100);
    expect(place('not a date', axis)).toBe(0);
    expect(onAxis('2026-11-28', axis)).toBe(true);
    expect(onAxis('2027-01-01', axis)).toBe(false);
  });

  it('ticks every month, labels quarters on mid-length axes and marks year boundaries', () => {
    const ticks = axisTicks({ start: '2025-12', end: '2026-11', mode: 'month' });
    expect(ticks).toHaveLength(12);
    expect(ticks.filter((t) => t.major).map((t) => t.date)).toEqual(['2026-01-01']);
    expect(ticks.filter((t) => t.label).map((t) => t.label)).toEqual(['Jan', 'Apr', 'Jul', 'Oct']);
    expect(ticks[0]).toEqual({ date: '2025-12-01', center: '2025-12-15', label: null, major: false });
    // Short axes label every month.
    expect(axisTicks({ start: '2026-01', end: '2026-03', mode: 'month' }).map((t) => t.label)).toEqual(['Jan', 'Feb', 'Mar']);
    // Year axes thin their labels.
    const years = axisTicks({ start: '1983-01', end: '2027-12', mode: 'year' });
    expect(years.filter((t) => t.label).map((t) => t.label)).toEqual(['1983', '1988', '1993', '1998', '2003', '2008', '2013', '2018', '2023']);
    expect(years.find((t) => t.date === '1990-01-01')?.major).toBe(true);
  });

  it('splits a month axis into calendar-year bands', () => {
    const bands = yearBands({ start: '2025-12', end: '2026-11', mode: 'month' });
    expect(bands.map((b) => b.year)).toEqual([2025, 2026]);
    expect(bands[0]!.from).toBe(0);
    expect(bands[1]!.to).toBe(100);
    expect(yearBands({ start: '2020-01', end: '2026-12', mode: 'year' })).toEqual([]);
  });

  it('buckets by month for short ranges and by year for long ones', () => {
    expect(bucketing({ from: 2025, to: 2026 })).toBe('month');
    expect(bucketing({ from: 1990, to: 2026 })).toBe('year');
    const monthly = buildMarkers(events, 'month');
    expect(monthly.find((m) => m.lane === 'x402')?.events).toHaveLength(2);
    expect(monthly.find((m) => m.lane === 'x402')?.confidence).toBe('reported');
    const yearly = buildMarkers(events, 'year');
    expect(yearly.filter((m) => m.lane === 'Policy')).toHaveLength(1);
    expect(yearly.find((m) => m.lane === 'Policy')?.confidence).toBe('unverified');
  });

  it('anchors markers at the middle of their period', () => {
    expect(periodCenter('2025-05')).toBe('2025-05-15');
    expect(periodCenter('2025')).toBe('2025-07-01');
    expect(buildMarkers(events, 'month').find((m) => m.lane === 'x402')?.date).toBe('2025-05-15');
  });

  it('carries marker summaries as compact text and back', () => {
    const summary = summarizeMarkers(buildMarkers(events, 'month'));
    const text = encodeMarkers(summary);
    expect(text.split('\n')[1]).toBe('x402 2025-05 2 r');
    expect(decodeMarkers(text)).toEqual(summary);
    expect(decodeMarkers('broken line\n')).toEqual([]);
  });

  it('reports the weakest confidence and groups by year either way', () => {
    expect(weakest([events[1]!, events[2]!])).toBe('reported');
    expect(groupByYear(events).map(([y, list]) => [y, list.length])).toEqual([
      [1997, 1],
      [2025, 2],
      [2026, 2],
    ]);
    expect(groupByYear(newestFirst(events), 'desc').map(([y]) => y)).toEqual([2026, 2025, 1997]);
    expect(newestFirst(events)[0]?.date).toBe('2026-08-04');
  });

  it('lists the latest events up to the build date only', () => {
    const later = [...events, ev('2027-01-18', 'Policy', 'policy', 'verified', 'Scheduled')];
    expect(latestEvents(later, '2026-11-28', 2).map((e) => e.date)).toEqual(['2026-08-04', '2026-03-09']);
  });

  it('computes the same opening view on the server and in the island', () => {
    const range = resolveRange(2025, null, yearBounds(events));
    const view = summarizeView(computeView(events, { ...none, from: range.from, to: range.to }, range, '2026-11-28'));
    expect(view.shown).toBe(4);
    expect(view.first).toBe('2025-05-06');
    expect(view.last).toBe('2026-08-04');
    expect(view.axis.mode).toBe('month');
    expect(view.counts.lanes).toEqual({ x402: 2, Policy: 2 });
    expect(fromInitialView(toInitialView(view))).toEqual(view);
  });

  it('packs the event data with each source once and unpacks it unchanged', () => {
    const list = [ev('2025-05-06', 'x402'), ev('2025-05-20', 'x402')];
    const packed = packTimeline(list);
    expect(packed.sources).toEqual({ 'src-a': [1, 'A'] });
    expect(packed.events[0]?.sources).toEqual(['src-a']);
    expect(unpackTimeline(packed)).toEqual(list);
    expect(unpackTimeline({ events: [{ ...packed.events[0]!, sources: ['src-gone'] }], sources: {} })[0]?.sources).toEqual([{ n: 0, id: 'src-gone', title: 'src-gone' }]);
  });

  it('pluralizes counts', () => {
    expect(plural(1, 'event')).toBe('1 event');
    expect(plural(3, 'event')).toBe('3 events');
  });
});

describe('event text on narrow screens', () => {
  const join = (text: string) =>
    textPieces(text)
      .map((p) => p.map((s) => s.s).join(''))
      .join('');
  const kinds = (text: string) => textPieces(text).flatMap((p) => p.filter((s) => s.kind).map((s) => `${s.kind}:${s.s}`));

  it('gives the text back unchanged', () => {
    const t = 'ERC-8478 merged on 2026-11-27; dev.ucp.common.payment.ap2_mandate and 0x547289319C3e6aedB179C0b8e8aF0B5ACd062603.';
    expect(join(t)).toBe(t);
  });

  it('keeps dates and short hyphenated ids whole, scrolls a long word with nowhere to break', () => {
    expect(kinds('ERC-8004 lists it (published 2026-10-23).')).toEqual(['keep:ERC-8004', 'date:2026-10-23']);
    expect(kinds('owner 0x547289319C3e6aedB179C0b8e8aF0B5ACd062603 moved')).toEqual(['long:0x547289319C3e6aedB179C0b8e8aF0B5ACd062603']);
    // Long hyphenated names wrap at their hyphens; they are neither kept whole nor boxed.
    expect(kinds('draft-ietf-oauth-delegate-sd-jwt-00 was posted')).toEqual([]);
  });

  it('breaks long dotted names between their parts', () => {
    expect(textPieces('the dev.ucp.common.payment.ap2_mandate extension').length).toBeGreaterThan(1);
    expect(textPieces('a short sentence')).toHaveLength(1);
  });
});
