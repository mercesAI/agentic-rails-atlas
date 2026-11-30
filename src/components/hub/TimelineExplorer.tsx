import { Fragment, useEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from 'react';
import { ConfBadge } from '../ui/ConfBadge';
import { toggleInSet } from '../../lib/set-toggle';
import { nextRadioValue } from '../../lib/client/roving-radio';
import { citeLabel } from '../../lib/cite-format';
import { fragmentId } from '../../lib/url-fragment';
import { revealFocusedChip } from './lib/chip-row';
import {
  CONFIDENCES,
  CONFIDENCE_LABELS,
  DEFAULT_ZOOM,
  KIND_LABELS,
  LIST_PAGE,
  ZOOM_PRESETS,
  axisTicks,
  axisUnits,
  computeView,
  countBy,
  fromInitialView,
  groupByYear,
  newestFirst,
  onAxis,
  place,
  plural,
  resolveRange,
  summarizeView,
  textPieces,
  unpackTimeline,
  yearBands,
  type Confidence,
  type HubEvent,
  type InitialView,
  type LaneInfo,
  type MarkerSummary,
  type TimelinePayload,
  type ViewSummary,
} from './lib/timeline';

interface Props {
  lanes: LaneInfo[];
  kinds: string[];
  /** Events in the whole timeline. */
  total: number;
  /** First and last year with an event (the From and To choices). */
  bounds: [number, number];
  /** The build date: a dashed rule marks it, and later events are scheduled ones. */
  buildDate: string;
  /** The opening view (default zoom, no filter), drawn before the event data arrives. */
  initial: InitialView;
  /** Content-hashed JSON with every event (TimelinePayload). */
  dataUrl: string;
}

/** One fetch per data file and page session; a failed fetch is forgotten so a later mount can retry. */
const loads = new Map<string, Promise<HubEvent[]>>();
function loadEvents(url: string): Promise<HubEvent[]> {
  let p = loads.get(url);
  if (!p) {
    p = fetch(url)
      .then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.json() as Promise<TimelinePayload>;
      })
      .then(unpackTimeline);
    p.catch(() => loads.delete(url));
    loads.set(url, p);
  }
  return p;
}

const vars = (v: Record<string, string | number>): CSSProperties => v as CSSProperties;
const reduceMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * Event text for narrow screens (textPieces): long identifiers may wrap between their parts, dates are <time>
 * elements, short ids such as ERC-8004 never break, and a long word with nowhere to break scrolls in its own box.
 */
function Text({ text }: { text: string }) {
  return (
    <>
      {textPieces(text).map((segs, i) => (
        <Fragment key={i}>
          {i > 0 && <wbr />}
          {segs.map((x, k) =>
            x.kind === 'date' ? (
              <time key={k} dateTime={x.s}>
                {x.s}
              </time>
            ) : x.kind === 'keep' ? (
              <span key={k} className="keep-id">
                {x.s}
              </span>
            ) : x.kind === 'long' ? (
              // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- a box that scrolls must take focus to scroll by keyboard
              <span key={k} className="tl-long" tabIndex={0}>
                {x.s}
              </span>
            ) : (
              x.s
            ),
          )}
        </Fragment>
      ))}
    </>
  );
}

/** A citation marker like ui/Cite.astro: ranges in the visible text, every number for screen readers. */
function CiteMarker({ e }: { e: HubEvent }) {
  const ns = [...new Set(e.sources.map((s) => s.n).filter((n) => n > 0))].sort((a, b) => a - b);
  if (ns.length === 0) return null;
  const full = ns.join(', ');
  const label = citeLabel(ns);
  return (
    <sup className="cite">
      <a href={`#src-${ns[0]}`} data-cite={e.sources.map((s) => s.id).join(' ')}>
        {label === full ? (
          <>
            <span className="sr-only">{ns.length === 1 ? 'Source ' : 'Sources '}</span>[{full}]
          </>
        ) : (
          <>
            <span className="sr-only">Sources {full}</span>
            <span aria-hidden="true">[{label}]</span>
          </>
        )}
      </a>
    </sup>
  );
}

function EventCard({ e, lane, showLane }: { e: HubEvent; lane: LaneInfo | undefined; showLane: boolean }) {
  return (
    <li className="tl-event" data-family={lane?.family}>
      <div className="tl-event__head">
        <time dateTime={e.date} className="tl-event__date">
          {e.date}
        </time>
        {showLane && <span className="tl-event__lane">{lane?.short ?? e.lane}</span>}
        <span className="tl-event__kind">{KIND_LABELS[e.kind] ?? e.kind}</span>
        <ConfBadge confidence={e.confidence} />
      </div>
      <p className="tl-event__title">
        <Text text={e.title} /> <CiteMarker e={e} />
      </p>
      {e.detail && (
        <p className="tl-event__detail">
          <Text text={e.detail} />
        </p>
      )}
    </li>
  );
}

function ChipRow({ id, label, lanes, children }: { id: string; label: string; lanes?: boolean; children: ReactNode }) {
  return (
    <div className={lanes ? 'tl-chips tl-chips--lanes' : 'tl-chips'} role="group" aria-labelledby={id}>
      <span className="tl-chips__label" id={id}>
        {label}
      </span>
      {/* On phones the row scrolls sideways: the chip with keyboard focus scrolls whole into view (chip-row.ts). */}
      <div className="tl-chips__list" onFocus={(e) => revealFocusedChip(e.currentTarget, e.target)}>
        {children}
      </div>
    </div>
  );
}

function Count({ n }: { n: number }) {
  return (
    <span className="toggle-chip__count">
      <span className="sr-only">, </span>
      {n}
      <span className="sr-only"> {n === 1 ? 'event' : 'events'}</span>
    </span>
  );
}

/**
 * Multi-lane timeline with filters (lanes, kinds and confidence as toggle chips, text, a year zoom), a lane view
 * whose axis fits the events shown, and a list view. The first frame is drawn from `initial`; the controls start
 * once the event data has loaded. Marker shape encodes the weakest confidence in its bucket (filled, half, dashed
 * ring), a number inside counts its events, and every marker has a text label, so color is never needed. Each lane
 * is one tab stop: arrow keys move between markers (Up and Down to the nearest marker of the next lane), Enter
 * shows a marker's events in the panel, which sits beside the chart from 1200 px and below it otherwise.
 */
export default function TimelineExplorer({ lanes, kinds, total, bounds, buildDate, initial, dataUrl }: Props) {
  const preset = ZOOM_PRESETS.find((z) => z.id === DEFAULT_ZOOM) ?? ZOOM_PRESETS[0]!;
  const years = useMemo(() => {
    const out: number[] = [];
    for (let y = bounds[0]; y <= bounds[1]; y += 1) out.push(y);
    return out;
  }, [bounds]);
  const laneById = useMemo(() => new Map(lanes.map((l) => [l.id, l])), [lanes]);

  // Ask for the event data as soon as the island starts rendering in the browser, not after it has hydrated: the
  // request is cached per page session, so the effect below waits on the same one.
  if (typeof window !== 'undefined') loadEvents(dataUrl).catch(() => undefined);
  const [events, setEvents] = useState<HubEvent[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [view, setView] = useState<'lanes' | 'list'>('lanes');
  const [laneSel, setLaneSel] = useState<Set<string>>(() => new Set());
  const [kindSel, setKindSel] = useState<Set<string>>(() => new Set());
  const [confSel, setConfSel] = useState<Set<Confidence>>(() => new Set());
  const [from, setFrom] = useState<number | null>(preset.from);
  const [to, setTo] = useState<number | null>(preset.to);
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<string | null>(null);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [listLimit, setListLimit] = useState(LIST_PAGE);
  const [laneStops, setLaneStops] = useState<Record<string, string>>({});
  const [jumpLane, setJumpLane] = useState<string | null>(null);
  const [announcement, setAnnouncement] = useState('');
  const rootRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLElement>(null);
  const panelHeadRef = useRef<HTMLHeadingElement>(null);
  const revealPanel = useRef(false);

  useEffect(() => {
    let live = true;
    loadEvents(dataUrl).then(
      (list) => live && setEvents(list),
      () => live && setFailed(true),
    );
    return () => {
      live = false;
    };
  }, [dataUrl]);

  // Deep link: #lane-<id> preselects one lane over all years (used by the learning path).
  useEffect(() => {
    const m = /^#lane-(.+)$/.exec(window.location.hash);
    if (!m) return;
    // A malformed fragment comes back as typed (lib/url-fragment.ts) and names no lane.
    const id = fragmentId(m[1] ?? '');
    if (!lanes.some((l) => l.id === id)) return;
    setLaneSel(new Set([id]));
    setFrom(null);
    setTo(null);
    setJumpLane(id);
  }, [lanes]);

  const ready = events !== null;
  // The range is resolved first so a "from" later than "to" filters with the swapped pair the status line shows.
  const range = useMemo(() => resolveRange(from, to, bounds), [from, to, bounds]);
  const filter = useMemo(
    () => ({ lanes: laneSel, kinds: kindSel, confidences: confSel, from: range.from, to: range.to, query }),
    [laneSel, kindSel, confSel, range, query],
  );
  const computed = useMemo(() => (events ? computeView(events, filter, range, buildDate) : null), [events, filter, range, buildDate]);
  const opening = useMemo(() => fromInitialView(initial), [initial]);
  const shown: ViewSummary = useMemo(() => (computed ? summarizeView(computed) : opening), [computed, opening]);
  const { axis, counts } = shown;
  const units = axisUnits(axis);
  const ticks = useMemo(() => axisTicks(axis), [axis]);
  const bands = useMemo(() => yearBands(axis), [axis]);
  const todayX = onAxis(buildDate, axis) ? place(buildDate, axis) : null;

  const byLane = useMemo(() => {
    const map = new Map<string, MarkerSummary[]>();
    for (const m of shown.markers) {
      const list = map.get(m.lane);
      if (list) list.push(m);
      else map.set(m.lane, [m]);
    }
    return map;
  }, [shown.markers]);
  const visibleLanes = lanes.filter((l) => (laneSel.size === 0 || laneSel.has(l.id)) && byLane.has(l.id));
  // A marker works from the first frame: its lane, period and count come from the summary, its events from the
  // data once it has loaded (the panel says it is loading them until then).
  const current = selected ? shown.markers.find((m) => m.key === selected) : undefined;
  const currentEvents = current && computed ? (computed.markers.find((m) => m.key === current.key)?.events ?? null) : null;
  const pressed = current ? current.key : null;
  const zoomIndex = ZOOM_PRESETS.findIndex((z) => z.from === from && z.to === to);
  const active = laneSel.size + kindSel.size + confSel.size;
  const isDefault = active === 0 && query === '' && from === preset.from && to === preset.to;

  // Bring a deep-linked lane into view once its row is drawn from the loaded data (the controls sit above it): the
  // chart with its axis, opened at its earliest end so the lane reads from its start (the frame runs right to left).
  useEffect(() => {
    if (!jumpLane || !ready) return;
    const row = document.getElementById(`lane-${jumpLane}`);
    if (!row) return;
    const chart = row.closest<HTMLElement>('.tl-chart');
    chart?.scrollTo({ left: -chart.scrollWidth });
    (row.closest<HTMLElement>('.tl-body') ?? row).scrollIntoView({ behavior: reduceMotion() ? 'auto' : 'smooth', block: 'start' });
    setJumpLane(null);
  }, [jumpLane, ready, visibleLanes.length]);

  // After a marker is chosen: beside the chart (1200 px and up) the panel is already in view, so the choice is only
  // announced; below that the panel is scrolled into view and focus moves to its heading.
  useEffect(() => {
    if (!revealPanel.current || !current) return;
    revealPanel.current = false;
    const lane = laneById.get(current.lane);
    if (window.matchMedia('(min-width: 1200px)').matches) {
      setAnnouncement(`${lane?.label ?? current.lane}, ${current.period}: ${plural(current.n, 'event')} shown beside the chart.`);
      return;
    }
    panelRef.current?.scrollIntoView({ block: 'nearest', behavior: reduceMotion() ? 'auto' : 'smooth' });
    panelHeadRef.current?.focus({ preventScroll: true });
  }, [current, laneById]);

  const reset = () => {
    setLaneSel(new Set());
    setKindSel(new Set());
    setConfSel(new Set());
    setFrom(preset.from);
    setTo(preset.to);
    setQuery('');
    setSelected(null);
    setListLimit(LIST_PAGE);
  };
  const choose = (key: string) => {
    const next = pressed === key ? null : key;
    setSelected(next);
    revealPanel.current = next !== null;
  };
  const stopFor = (laneId: string, list: MarkerSummary[]): string | undefined => {
    if (pressed && list.some((m) => m.key === pressed)) return pressed;
    const remembered = laneStops[laneId];
    if (remembered && list.some((m) => m.key === remembered)) return remembered;
    return list.at(-1)?.key;
  };
  const focusMarker = (laneId: string, key: string) => {
    setLaneStops((s) => (s[laneId] === key ? s : { ...s, [laneId]: key }));
    rootRef.current?.querySelector<HTMLButtonElement>(`.tl-marker[data-key="${CSS.escape(key)}"]`)?.focus();
  };
  const onMarkerKey = (e: KeyboardEvent<HTMLButtonElement>, laneId: string, m: MarkerSummary) => {
    const list = byLane.get(laneId) ?? [];
    if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      const i = visibleLanes.findIndex((l) => l.id === laneId);
      const next = visibleLanes[i + (e.key === 'ArrowDown' ? 1 : -1)];
      if (!next) return;
      const there = byLane.get(next.id) ?? [];
      const x = place(m.date, axis);
      const nearest = there.reduce<MarkerSummary | undefined>(
        (best, c) => (!best || Math.abs(place(c.date, axis) - x) < Math.abs(place(best.date, axis) - x) ? c : best),
        undefined,
      );
      if (!nearest) return;
      e.preventDefault();
      focusMarker(next.id, nearest.key);
      return;
    }
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight' && e.key !== 'Home' && e.key !== 'End') return;
    const target = nextRadioValue(
      list.map((x) => x.key),
      m.key,
      e.key,
    );
    if (!target) return;
    e.preventDefault();
    focusMarker(laneId, target);
  };
  const backToChart = () => {
    if (!current) return;
    focusMarker(current.lane, current.key);
  };

  const statusText = failed ? (
    'The event data did not load, so the chart cannot be filtered. Reload the page to try again.'
  ) : (
    <>
      {shown.shown} of {total} events
      {shown.shown > 0 && (
        <>
          {' '}
          from <time dateTime={shown.first}>{shown.first}</time> to <time dateTime={shown.last}>{shown.last}</time>
        </>
      )}
      {view === 'lanes' && <span className="tl-status__mode">, grouped by {axis.mode}</span>}.
    </>
  );

  const panelEvents = current ? (currentEvents ? newestFirst(currentEvents) : []) : shown.latest;
  const panelBusy = Boolean(current && !currentEvents && !failed);
  const currentLane = current ? laneById.get(current.lane) : undefined;
  const listEvents = useMemo(() => (computed && view === 'list' ? newestFirst(computed.filtered) : []), [computed, view]);
  const perYear = useMemo(() => countBy(listEvents, (e) => e.date.slice(0, 4)), [listEvents]);
  const more = Math.max(0, listEvents.length - listLimit);

  // The empty state goes away with the filters, so a keyboard press on its button moves focus to the search field
  // (a pointer press leaves focus alone: no keyboard pops up on a phone).
  const empty = (
    <div className="tl-empty">
      <p>No events match these filters.</p>
      <button
        type="button"
        className="btn btn--sm"
        onClick={(e) => {
          reset();
          if (e.detail === 0) rootRef.current?.querySelector<HTMLInputElement>('.tl-search__input')?.focus();
        }}
      >
        Reset the filters
      </button>
    </div>
  );

  return (
    <div ref={rootRef} className="tl" data-no-copy-link="" data-ready={ready ? '' : undefined} data-failed={failed ? '' : undefined}>
      <div className="tl-toolbar" data-print="hide" data-open={filtersOpen ? '' : undefined} aria-busy={!ready && !failed ? true : undefined}>
        <div className="tl-toolbar__row">
          <label className="tl-search">
            <span className="sr-only">Search events</span>
            <svg className="tl-search__icon" viewBox="0 0 20 20" width="16" height="16" aria-hidden="true" focusable="false">
              <circle cx="8.5" cy="8.5" r="5.75" fill="none" stroke="currentColor" strokeWidth="1.8" />
              <path d="m13 13 4.5 4.5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
            </svg>
            <input
              className="input tl-search__input"
              type="search"
              value={query}
              placeholder="Search events"
              disabled={!ready}
              onChange={(e) => {
                setQuery(e.currentTarget.value);
                setListLimit(LIST_PAGE);
              }}
            />
          </label>
          <div className="segmented tl-seg" role="group" aria-label="View" style={vars({ '--seg-n': 2, '--seg-i': view === 'lanes' ? 0 : 1 })}>
            <button type="button" className="segmented__btn" aria-pressed={view === 'lanes'} disabled={!ready} onClick={() => setView('lanes')}>
              Lanes
            </button>
            <button type="button" className="segmented__btn" aria-pressed={view === 'list'} disabled={!ready} onClick={() => setView('list')}>
              List
            </button>
          </div>
          <div className="tl-toolbar__acts">
            <button
              type="button"
              className="btn btn--sm tl-filters-btn"
              aria-expanded={filtersOpen}
              aria-controls="tl-years tl-filters"
              disabled={!ready}
              onClick={() => setFiltersOpen(!filtersOpen)}
            >
              <span className="tl-filters-btn__more">More filters</span>
              <span className="tl-filters-btn__all">Filters</span>{' '}
              {/* The count keeps a slot of fixed width, there but hidden at zero, so a chip press never resizes the toolbar. */}
              <span className="tl-filters-btn__n" data-zero={active === 0 ? '' : undefined} aria-hidden="true">{active}</span>
              {active > 0 && <span className="sr-only">({active} active)</span>}
            </button>
            {/* aria-disabled once the data is here: the button keeps focus after it resets everything (disabled drops it). */}
            <button
              type="button"
              className="btn btn--ghost btn--sm tl-reset"
              disabled={!ready}
              aria-disabled={ready && isDefault ? true : undefined}
              onClick={() => !isDefault && reset()}
            >
              Reset
            </button>
          </div>
          <div className="tl-range">
            <div
              className="segmented tl-seg tl-zoom"
              role="group"
              aria-label="Zoom"
              data-none={zoomIndex < 0 ? '' : undefined}
              style={vars({ '--seg-n': ZOOM_PRESETS.length, '--seg-i': Math.max(0, zoomIndex) })}
            >
              {ZOOM_PRESETS.map((z) => (
                <button
                  key={z.id}
                  type="button"
                  className="segmented__btn"
                  aria-pressed={zoomIndex >= 0 && ZOOM_PRESETS[zoomIndex]!.id === z.id}
                  disabled={!ready}
                  onClick={() => {
                    setFrom(z.from);
                    setTo(z.to);
                    setSelected(null);
                    setListLimit(LIST_PAGE);
                  }}
                >
                  {z.label}
                </button>
              ))}
            </div>
            <div className="tl-years" id="tl-years">
              <label className="tl-years__field">
                <span>From</span>
                <select
                  className="select"
                  value={from ?? ''}
                  disabled={!ready}
                  onChange={(e) => {
                    setFrom(e.currentTarget.value ? Number(e.currentTarget.value) : null);
                    setSelected(null);
                  }}
                >
                  <option value="">Earliest</option>
                  {years.map((y) => (
                    <option key={y} value={y}>
                      {y}
                    </option>
                  ))}
                </select>
              </label>
              <label className="tl-years__field">
                <span>to</span>
                <select
                  className="select"
                  value={to ?? ''}
                  disabled={!ready}
                  onChange={(e) => {
                    setTo(e.currentTarget.value ? Number(e.currentTarget.value) : null);
                    setSelected(null);
                  }}
                >
                  <option value="">Latest</option>
                  {years.map((y) => (
                    <option key={y} value={y}>
                      {y}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          </div>
        </div>
        <div className="tl-filters" id="tl-filters">
          <ChipRow id="tl-f-lanes" label="Lanes" lanes>
            {lanes.map((l) => {
              const n = counts.lanes[l.id] ?? 0;
              const on = laneSel.has(l.id);
              return (
                <button
                  key={l.id}
                  type="button"
                  className="toggle-chip tl-chip"
                  data-family={l.family}
                  data-group={l.group}
                  aria-pressed={on}
                  disabled={!ready || (n === 0 && !on)}
                  onClick={() => {
                    setLaneSel(toggleInSet(laneSel, l.id));
                    setListLimit(LIST_PAGE);
                  }}
                >
                  <span className="toggle-chip__check" aria-hidden="true" />
                  {l.short}
                  <Count n={n} />
                </button>
              );
            })}
          </ChipRow>
          <ChipRow id="tl-f-kinds" label="Kinds">
            {kinds.map((k) => {
              const n = counts.kinds[k] ?? 0;
              const on = kindSel.has(k);
              return (
                <button
                  key={k}
                  type="button"
                  className="toggle-chip tl-chip"
                  aria-pressed={on}
                  disabled={!ready || (n === 0 && !on)}
                  onClick={() => {
                    setKindSel(toggleInSet(kindSel, k));
                    setListLimit(LIST_PAGE);
                  }}
                >
                  <span className="toggle-chip__check" aria-hidden="true" />
                  {KIND_LABELS[k] ?? k}
                  <Count n={n} />
                </button>
              );
            })}
          </ChipRow>
          <ChipRow id="tl-f-conf" label="Confidence">
            {CONFIDENCES.map((c) => {
              const n = counts.confidences[c] ?? 0;
              const on = confSel.has(c);
              return (
                <button
                  key={c}
                  type="button"
                  className="toggle-chip tl-chip"
                  aria-pressed={on}
                  disabled={!ready || (n === 0 && !on)}
                  onClick={() => {
                    setConfSel(toggleInSet(confSel, c));
                    setListLimit(LIST_PAGE);
                  }}
                >
                  <span className="toggle-chip__check" aria-hidden="true" />
                  <span className="tl-dot" data-confidence={c} aria-hidden="true" />
                  {CONFIDENCE_LABELS[c]}
                  <Count n={n} />
                </button>
              );
            })}
          </ChipRow>
          <p className="tl-filters__hint">With no chip pressed in a row, every value of that row is shown.</p>
        </div>
      </div>

      <p className="tl-status" role="status">
        {statusText}
      </p>
      <p className="tl-nojs">Without JavaScript the chart shows its opening view only: the filters, the event panel and the list need it.</p>

      {view === 'lanes' ? (
        <div className="tl-body" data-breakout="">
          <div className="tl-main">
            <a className="tl-skip" href="#tl-panel" data-print="hide">
              Skip the lanes
            </a>
            <div
              className="tl-chart"
              role="region"
              aria-label="Timeline lanes"
              data-mode={axis.mode}
              data-axis-start={axis.start}
              data-axis-end={axis.end}
              style={vars({ '--units': units })}
            >
              <div className="tl-chart__inner">
                <div className="tl-axis" aria-hidden="true">
                  <span className="tl-corner" />
                  <div className="tl-axis__track">
                    {bands
                      .filter((b) => ((b.to - b.from) / 100) * units >= 2)
                      .map((b) => (
                        <span key={b.year} className="tl-axis__year" style={{ left: `${b.from}%` }}>
                          {b.year}
                        </span>
                      ))}
                    {ticks.map((t) => (
                      <span key={t.date} className="tl-axis__tick" data-major={t.major ? '' : undefined} style={{ left: `${place(t.date, axis)}%` }} />
                    ))}
                    {ticks
                      .filter((t) => t.label)
                      .map((t) => (
                        <span key={`l-${t.date}`} className="tl-axis__label" style={{ left: `${place(t.center, axis)}%` }}>
                          {t.label}
                        </span>
                      ))}
                  </div>
                </div>
                <div className="tl-plot">
                  <div className="tl-grid" aria-hidden="true">
                    {bands.map((b, i) =>
                      i % 2 === 1 ? <span key={b.year} className="tl-grid__band" style={{ left: `${b.from}%`, width: `${b.to - b.from}%` }} /> : null,
                    )}
                    {ticks.map((t) => (
                      <span key={t.date} className="tl-grid__line" data-major={t.major ? '' : undefined} style={{ left: `${place(t.date, axis)}%` }} />
                    ))}
                    {todayX !== null && <span className="tl-grid__today" style={{ left: `${todayX}%` }} />}
                  </div>
                  {visibleLanes.length === 0 && empty}
                  {visibleLanes.map((l) => {
                    const list = byLane.get(l.id) ?? [];
                    const stop = stopFor(l.id, list);
                    const n = list.reduce((sum, m) => sum + m.n, 0);
                    return (
                      <div key={l.id} className="tl-row" id={`lane-${l.id}`} data-family={l.family} data-group={l.group}>
                        <div className="tl-row__label">
                          {l.group === 'protocol' ? (
                            <a className="tl-row__name" href={`/p/${l.id}/`}>
                              {l.short}
                            </a>
                          ) : (
                            <span className="tl-row__name">{l.short}</span>
                          )}
                        </div>
                        <div className="tl-row__track" role="group" aria-label={`${l.label}, ${plural(n, 'event')}`}>
                          {list.map((m) => (
                            <button
                              key={m.key}
                              type="button"
                              className="tl-marker"
                              data-key={m.key}
                              data-confidence={m.confidence}
                              data-count={m.n > 1 ? '' : undefined}
                              aria-pressed={pressed === m.key}
                              aria-controls="tl-panel"
                              aria-label={`${l.label}, ${m.period}: ${plural(m.n, 'event')}, lowest confidence ${CONFIDENCE_LABELS[m.confidence].toLowerCase()}`}
                              tabIndex={m.key === stop ? 0 : -1}
                              style={{ left: `${place(m.date, axis)}%` }}
                              onClick={() => choose(m.key)}
                              onFocus={() => setLaneStops((s) => (s[l.id] === m.key ? s : { ...s, [l.id]: m.key }))}
                              onKeyDown={(e) => onMarkerKey(e, l.id, m)}
                            >
                              {m.n > 1 && (
                                <span className="tl-marker__n" aria-hidden="true">
                                  {m.n}
                                </span>
                              )}
                            </button>
                          ))}
                        </div>
                      </div>
                    );
                  })}
                </div>
                {todayX !== null && (
                  <div className="tl-chart__foot" aria-hidden="true">
                    <span className="tl-corner" />
                    <div className="tl-chart__foot-track">
                      <span className="tl-today" data-edge={todayX > 86 ? 'end' : todayX < 14 ? 'start' : undefined} style={{ left: `${todayX}%` }}>
                        {buildDate}
                      </span>
                    </div>
                  </div>
                )}
              </div>
            </div>
            <ul className="tl-legend" aria-label="How to read the chart">
              {CONFIDENCES.map((c) => (
                <li key={c}>
                  <span className="tl-glyph" data-confidence={c} aria-hidden="true" />
                  <span>{CONFIDENCE_LABELS[c]}</span>
                </li>
              ))}
              <li>
                <span className="tl-glyph tl-glyph--count" aria-hidden="true">
                  <span>3</span>
                </span>
                <span>Events in one {axis.mode}; the ring shows the weakest confidence among them</span>
              </li>
              {todayX !== null && (
                <li>
                  <span className="tl-glyph tl-glyph--today" aria-hidden="true" />
                  <span>
                    Build date, <time dateTime={buildDate}>{buildDate}</time>; later events are scheduled
                  </span>
                </li>
              )}
              <li>
                <span className="tl-glyph tl-glyph--global" aria-hidden="true" />
                <span>Gray lanes in italics are not protocols</span>
              </li>
            </ul>
            <p className="tl-keys">Tab moves from lane to lane, the arrow keys from marker to marker, and Enter shows a marker&rsquo;s events.</p>
          </div>

          <section
            className="tl-panel"
            id="tl-panel"
            ref={panelRef}
            aria-labelledby="tl-panel-h"
            aria-busy={panelBusy || undefined}
            data-selected={current ? '' : undefined}
          >
            <div className="tl-panel__head">
              <h2 id="tl-panel-h" ref={panelHeadRef} tabIndex={-1}>
                {current ? `${currentLane?.label ?? current.lane}, ${current.period}` : 'Latest events'}
              </h2>
              <p className="tl-panel__sub">
                {current ? (
                  panelBusy ? (
                    `${plural(current.n, 'event')}; loading them.`
                  ) : (
                    `${plural(current.n, 'event')}, newest first.`
                  )
                ) : panelEvents.length > 0 ? (
                  <>
                    The {plural(panelEvents.length, 'newest event')} in this view.
                    <span className="tl-js-only"> Select a marker to read the events of one {axis.mode}.</span>
                  </>
                ) : (
                  'No events in this view.'
                )}
              </p>
              {current && (
                <div className="tl-panel__actions">
                  <button type="button" className="btn btn--sm tl-panel__back" onClick={backToChart}>
                    Back to the marker
                  </button>
                  <button type="button" className="btn btn--ghost btn--sm" onClick={() => setSelected(null)}>
                    Show the latest
                  </button>
                </div>
              )}
            </div>
            {panelBusy ? (
              <div className="tl-panel__busy" aria-hidden="true" />
            ) : (
              <ol className="tl-panel__list" key={current?.key ?? 'latest'}>
                {panelEvents.map((e) => (
                  <EventCard key={e.id} e={e} lane={laneById.get(e.lane)} showLane={!current} />
                ))}
              </ol>
            )}
          </section>
        </div>
      ) : (
        <div className="tl-list">
          {listEvents.length === 0 && empty}
          {groupByYear(listEvents.slice(0, listLimit), 'desc').map(([year, list]) => (
            <section key={year} className="tl-list__year">
              <h2 className="tl-list__h">
                {year} <span className="tl-list__n">{plural(perYear[String(year)] ?? list.length, 'event')}</span>
              </h2>
              <ol className="tl-list__events">
                {list.map((e) => (
                  <EventCard key={e.id} e={e} lane={laneById.get(e.lane)} showLane />
                ))}
              </ol>
            </section>
          ))}
          {more > 0 && (
            <button type="button" className="btn tl-list__more" onClick={() => setListLimit((n) => n + LIST_PAGE)}>
              Show {Math.min(more, LIST_PAGE)} more <span className="tl-list__left">({more} not shown)</span>
            </button>
          )}
        </div>
      )}
      <p className="sr-only" aria-live="polite">
        {announcement}
      </p>
    </div>
  );
}
