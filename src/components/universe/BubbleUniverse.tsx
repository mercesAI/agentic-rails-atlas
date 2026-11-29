/**
 * Home bubble universe (ATLAS_PROMPT.md 4.3, ARCHITECTURE.md Section 6).
 * React island, hydrated with client:visible. Bubbles are HTML links laid
 * over an SVG guide layer, so focus, Enter, the ClientRouter and the view
 * transition morph (bubble-<slug> into the monogram of the protocol page) all work natively.
 * Layout math is in ./lib and runs the same on the server and the client.
 *
 * One set of bubbles carries two geometries: the wide chart and, under 710 px, a portrait chart (./lib/portrait)
 * whose positions ride along as CSS variables, so the server markup already draws the right one on a phone. There
 * the inspector is a card at the foot of the screen, and a dialog still offers the wide chart with pan and zoom.
 */
import {
  Fragment,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type FocusEvent,
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
  type RefObject,
} from 'react';
import { select, zoom, zoomIdentity, type ZoomBehavior, type ZoomTransform } from 'd3';
import { FAMILIES, FAMILY_LABELS, LAYER_LABELS } from '../../lib/taxonomy';
import type { RelationType, Status } from '../../lib/schemas';
import { versionParts } from '../../lib/version-label';
import { shortName } from '../site/protocol-groups';
import {
  RAIL_LABELS,
  RELATION_DASH,
  RELATION_LABELS,
  RING_LABELS,
  ORBIT_CATEGORY_LABELS,
  STATUS_LABELS,
  relationsFor,
  relevanceOf,
  ringStyle,
  type RingStyle,
} from './lib/encoding';
import { computeLayout } from './lib/layouts';
import { KEY_DIRECTIONS, nextInDirection } from './lib/nav';
import { orbitLayout, orbitOrder, type OrbitLayout } from './lib/orbit';
import { computePortrait, isLongWord, portraitOrbitLayout } from './lib/portrait';
import { routeEdges } from './lib/route';
import {
  LAYOUT_LABELS,
  LAYOUT_MODES,
  type LayoutMode,
  type LayoutResult,
  type PersonaMap,
  type PlacedNode,
  type UniverseOrbit,
  type UniversePersona,
  type UniverseProtocol,
  type UniverseRelation,
} from './lib/types';
import './universe.css';

export interface BubbleUniverseProps {
  protocols: UniverseProtocol[];
  relations: UniverseRelation[];
  orbit: UniverseOrbit[];
  personas: UniversePersona[];
  personaMap: PersonaMap;
  initialMode?: LayoutMode;
}

/** What the inspector shows: one of the eight protocols or one orbit satellite. */
interface Target {
  kind: 'protocol' | 'orbit';
  slug: string;
}

/** One drawing of the chart: its layout, its orbit and the frame both sit in. */
interface Geometry {
  layout: LayoutResult;
  orbit: OrbitLayout | null;
  W: number;
  H: number;
}

const STATUS_ORDER: Status[] = ['draft', 'beta', 'pilot', 'live', 'mixed'];
const RING_ORDER: RingStyle[] = ['solid', 'dashed', 'double', 'dotted'];
/** Under this width the inline chart is drawn in portrait (universe.css uses the same query). */
const PORTRAIT_QUERY = '(max-width: 709.98px)';
const DIRECTED: ReadonlySet<RelationType> = new Set<RelationType>(['embeds', 'uses-as-rail', 'lineage']);
/** The leaving guide layer is removed after its fade even if no animationend arrives. */
const LEAVE_FALLBACK_MS = 700;
/**
 * While a card is shown, the pointer must rest this long on another bubble or satellite before the card switches
 * to it: a pointer crossing bubbles on its way to the card's link never swaps the card under it.
 */
const HOVER_INTENT_MS = 160;
/** On a phone the card sits at the foot of the screen: a pointer crossing from the chart to it keeps it this long. */
const SHEET_LEAVE_MS = 450;

const useIsoLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect;

function pct(v: number, total: number): string {
  return `${((v / total) * 100).toFixed(3)}%`;
}

function reducedMotion(): boolean {
  return typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/**
 * Text whose hyphenated tokens (dates, identifiers such as ERC-8004 or draft-httpauth-payment-01)
 * never break at a hyphen: lines wrap only at spaces.
 */
function Unbroken({ text }: { text: string }) {
  const parts = text.split(/(\s+)/);
  return (
    <>
      {parts.map((part, i) =>
        part.includes('-') ? (
          <span key={i} className="ucard__nowrap">
            {part}
          </span>
        ) : (
          part
        ),
      )}
    </>
  );
}

function ExternalGlyph() {
  return (
    <svg className="u-ext" viewBox="0 0 12 12" width="0.7em" height="0.7em" aria-hidden="true" focusable="false">
      <path d="M4.5 2.5h5v5M9.5 2.5 3 9" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function edgePath(a: PlacedNode, b: PlacedNode, pad = 4): { x1: number; y1: number; x2: number; y2: number } {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const d = Math.hypot(dx, dy) || 1;
  const ux = dx / d;
  const uy = dy / d;
  return {
    x1: a.x + ux * (a.r + pad),
    y1: a.y + uy * (a.r + pad),
    x2: b.x - ux * (b.r + pad),
    y2: b.y - uy * (b.r + pad),
  };
}

/** The pan-and-zoom transform that shows the whole canvas width, centered in the viewport. */
function fitTransform(vp: HTMLElement, canvas: HTMLElement): ZoomTransform {
  const vpw = vp.clientWidth || window.innerWidth;
  const cw = canvas.offsetWidth || 1000;
  const k = vpw / cw;
  const ty = Math.max(0, ((vp.clientHeight || 0) - canvas.offsetHeight * k) / 2);
  return zoomIdentity.translate(0, ty).scale(k);
}

export default function BubbleUniverse({
  protocols,
  relations,
  orbit,
  personas,
  personaMap,
  initialMode = 'constellation',
}: BubbleUniverseProps) {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const [mode, setMode] = useState<LayoutMode>(initialMode);
  const [showOrbit, setShowOrbit] = useState(false);
  const [persona, setPersona] = useState<string>('');
  const [hovered, setHovered] = useState<Target | null>(null);
  const [focused, setFocused] = useState<Target | null>(null);
  const [rovingSat, setRovingSat] = useState<string | null>(null);
  const [rovingBubble, setRovingBubble] = useState<string | null>(null);
  // Unknown until the island runs (the server draws both geometries and CSS picks); then whether the portrait is on.
  const [portrait, setPortrait] = useState<boolean | null>(null);
  const [open, setOpen] = useState(false);
  const [announce, setAnnounce] = useState('');
  const dialogRef = useRef<HTMLDialogElement>(null);

  const sorted = useMemo(() => [...protocols].sort((a, b) => a.order - b.order), [protocols]);
  const bySlug = useMemo(() => new Map(sorted.map((p) => [p.slug, p])), [sorted]);
  const present = useMemo(() => new Set(sorted.map((p) => p.slug)), [sorted]);
  const order = useMemo(() => sorted.map((p) => p.slug), [sorted]);
  const satellites = useMemo(() => orbitOrder(orbit), [orbit]);
  const satBySlug = useMemo(() => new Map(orbit.map((o) => [o.slug, o])), [orbit]);

  const layout = useMemo(() => computeLayout(mode, sorted), [mode, sorted]);
  const tallLayout = useMemo(() => computePortrait(mode, sorted), [mode, sorted]);
  const wide = useMemo<Geometry>(() => {
    const placed = showOrbit ? orbitLayout(orbit, mode, { width: layout.width, height: layout.height }) : null;
    return { layout, orbit: placed, W: layout.width, H: layout.height + (placed?.extraHeight ?? 0) };
  }, [showOrbit, orbit, mode, layout]);
  const tall = useMemo<Geometry>(() => {
    const placed = showOrbit ? portraitOrbitLayout(orbit, { width: tallLayout.width, height: tallLayout.height }) : null;
    return { layout: tallLayout, orbit: placed, W: tallLayout.width, H: tallLayout.height + (placed?.extraHeight ?? 0) };
  }, [showOrbit, orbit, tallLayout]);

  // Focus wins over hover: a pointer resting on the canvas must not override the bubble a keyboard user moved to.
  const current = focused ?? hovered;
  const active = current?.kind === 'protocol' && bySlug.has(current.slug) ? current.slug : null;
  const activeProtocol = active ? bySlug.get(active) ?? null : null;
  const activeSat = current?.kind === 'orbit' && showOrbit ? satBySlug.get(current.slug) ?? null : null;
  const activeEdges = useMemo(
    () => (active ? relationsFor(active, relations, present) : []),
    [active, relations, present],
  );
  const allEdges = useMemo(
    () => relations.filter((r) => present.has(r.from) && present.has(r.to) && r.from !== r.to),
    [relations, present],
  );
  const edgeTypes = useMemo(() => [...new Set(allEdges.map((r) => r.type))], [allEdges]);
  const neighbors = useMemo(() => {
    const s = new Set<string>();
    for (const r of activeEdges) s.add(r.from === active ? r.to : r.from);
    return s;
  }, [activeEdges, active]);
  const satTabStop = rovingSat && satBySlug.has(rovingSat) ? rovingSat : satellites[0]?.slug ?? null;
  // The bubbles are one Tab stop too (arrow keys, Home and End move between them), so Tab from a bubble reaches its card.
  const bubbleTabStop = rovingBubble && bySlug.has(rovingBubble) ? rovingBubble : order[0] ?? null;

  const personaName = personas.find((p) => p.id === persona)?.name ?? '';

  // Under 710 px the inline chart turns portrait, and the wide chart lives in a dialog behind a button.
  useEffect(() => {
    const mq = window.matchMedia(PORTRAIT_QUERY);
    const update = () => setPortrait(mq.matches);
    update();
    mq.addEventListener('change', update);
    return () => mq.removeEventListener('change', update);
  }, []);

  useEffect(() => {
    if (portrait === false) setOpen(false);
  }, [portrait]);

  useEffect(() => {
    const d = dialogRef.current;
    if (!d) return;
    if (open && portrait && !d.open) d.showModal();
    if ((!open || !portrait) && d.open) d.close();
  }, [open, portrait]);

  const changeMode = (m: LayoutMode) => {
    setMode(m);
    setAnnounce(`Layout: ${LAYOUT_LABELS[m]}.`);
  };

  const toggleOrbit = () => {
    if (showOrbit) {
      // Satellites leave the chart: whatever the inspector showed of them goes too.
      setHovered((h) => (h?.kind === 'orbit' ? null : h));
      setFocused((f) => (f?.kind === 'orbit' ? null : f));
    }
    setShowOrbit((v) => !v);
    setAnnounce(showOrbit ? 'Orbit hidden.' : `Orbit shown: ${orbit.length} related standards around the eight protocols.`);
  };

  const changePersona = (id: string) => {
    setPersona(id);
    if (!id) {
      setAnnounce('Persona filter cleared. All protocols shown at full strength.');
      return;
    }
    const name = personas.find((p) => p.id === id)?.name ?? id;
    const n = sorted.filter((p) => relevanceOf(personaMap, id, p.slug) !== 'low').length;
    setAnnounce(`${n} of ${sorted.length} protocols are relevant to ${name}. The rest are dimmed.`);
  };

  const clearTargets = useCallback(() => {
    setFocused(null);
    setHovered(null);
  }, []);

  const focusTarget = useCallback((t: Target) => {
    if (t.kind === 'orbit') setRovingSat(t.slug);
    else setRovingBubble(t.slug);
    setFocused(t);
  }, []);

  const shared: SharedProps = {
    mode,
    wide,
    tall,
    orbit,
    satellites,
    satTabStop,
    bubbleTabStop,
    sorted,
    order,
    bySlug,
    edgeTypes,
    current,
    hovered,
    active,
    activeProtocol,
    activeSat,
    activeEdges,
    neighbors,
    persona,
    personaName,
    personaMap,
    personas,
    showOrbit,
    onMode: changeMode,
    onOrbit: toggleOrbit,
    onPersona: changePersona,
    setHovered,
    onFocusTarget: focusTarget,
    clearFocus: () => setFocused(null),
    clearTargets,
  };

  return (
    <div className="universe" data-portrait={portrait ? 'true' : undefined}>
      <p className="sr-only" aria-live="polite">{announce}</p>
      {/* After hydration on a phone the inline chart is the portrait one; the wide chart is only in the dialog. */}
      <div className={portrait ? 'universe__portrait' : 'universe__inline'}>
        <Stage {...shared} uid={uid} variant="inline" portrait={portrait} dialogOpen={open} />
      </div>
      <div className="universe__wide" data-print="hide">
        <button type="button" className="btn" onClick={() => setOpen(true)}>
          View universe as a wide chart
        </button>
        <p className="universe__wide-note">The same four views in their wide arrangement, with pan and zoom.</p>
      </div>
      {portrait ? (
        <dialog
          ref={dialogRef}
          className="universe__dialog"
          aria-labelledby={`${uid}-dialog-title`}
          onClose={() => setOpen(false)}
        >
          <div className="universe__dialog-bar">
            <h2 id={`${uid}-dialog-title`} className="universe__dialog-title">Protocol universe</h2>
            <button type="button" className="btn" onClick={() => setOpen(false)}>
              Close
            </button>
          </div>
          {open ? <Stage {...shared} uid={`${uid}d`} variant="dialog" portrait={false} dialogOpen={false} /> : null}
        </dialog>
      ) : null}
    </div>
  );
}

/** State and handlers both drawings of the chart share (the inline one and the one in the phone dialog). */
interface SharedProps {
  mode: LayoutMode;
  wide: Geometry;
  tall: Geometry;
  orbit: UniverseOrbit[];
  satellites: UniverseOrbit[];
  satTabStop: string | null;
  bubbleTabStop: string | null;
  sorted: UniverseProtocol[];
  order: string[];
  bySlug: Map<string, UniverseProtocol>;
  edgeTypes: RelationType[];
  current: Target | null;
  hovered: Target | null;
  active: string | null;
  activeProtocol: UniverseProtocol | null;
  activeSat: UniverseOrbit | null;
  activeEdges: UniverseRelation[];
  neighbors: Set<string>;
  persona: string;
  personaName: string;
  personaMap: PersonaMap;
  personas: UniversePersona[];
  showOrbit: boolean;
  onMode: (m: LayoutMode) => void;
  onOrbit: () => void;
  onPersona: (id: string) => void;
  setHovered: (t: Target | null) => void;
  onFocusTarget: (t: Target) => void;
  clearFocus: () => void;
  clearTargets: () => void;
}

interface StageProps extends SharedProps {
  uid: string;
  /** The chart on the page, or the wide chart in the phone dialog (always wide, with pan and zoom). */
  variant: 'inline' | 'dialog';
  /** Inline only: whether the portrait geometry is on (null before the island has measured: both are drawn). */
  portrait: boolean | null;
  dialogOpen: boolean;
}

/**
 * The persona picker: a details element holding a radio group. Arrow keys move the choice without
 * closing it; a pointer choice, Enter or Escape closes it, and so does a press outside or focus
 * leaving it. Focus returns to the summary, never to the page body. Under 640 px its twenty names
 * would make a panel taller than the screen, so there the same control face holds a native list
 * instead (universe.css shows one of the two): one tap opens the system's own picker.
 */
function PersonaPicker({
  uid,
  persona,
  personaName,
  personas,
  onPersona,
}: Pick<StageProps, 'uid' | 'persona' | 'personaName' | 'personas' | 'onPersona'>) {
  const ref = useRef<HTMLDetailsElement>(null);
  const pointerChoice = useRef(false);
  const options = [{ id: '', name: 'All personas' }, ...personas];

  const close = useCallback((refocus: boolean) => {
    const d = ref.current;
    if (!d) return;
    d.removeAttribute('open');
    if (refocus) d.querySelector('summary')?.focus();
  }, []);

  // A press anywhere outside closes the open panel.
  useEffect(() => {
    const onDown = (e: PointerEvent) => {
      const d = ref.current;
      if (d?.open && !d.contains(e.target as Node)) close(false);
    };
    document.addEventListener('pointerdown', onDown);
    return () => document.removeEventListener('pointerdown', onDown);
  }, [close]);

  // Escape closes the open panel; Enter on a choice confirms it. Both return focus to the summary.
  // Tabbing out of the panel closes it too, so it never covers the chart behind the reader's back.
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape' && d.open) {
        e.preventDefault();
        e.stopPropagation();
        close(true);
      } else if (e.key === 'Enter' && (e.target as HTMLElement).tagName === 'INPUT') {
        e.preventDefault();
        close(true);
      }
    };
    const onOut = (e: globalThis.FocusEvent) => {
      const next = e.relatedTarget as Node | null;
      if (d.open && next && !d.contains(next)) close(false);
    };
    d.addEventListener('keydown', onKey);
    d.addEventListener('focusout', onOut);
    return () => {
      d.removeEventListener('keydown', onKey);
      d.removeEventListener('focusout', onOut);
    };
  }, [close]);

  return (
    <>
      <details ref={ref} className="u-persona" data-active={persona ? 'true' : undefined}>
        <summary>
          <span className="u-persona__lead">Persona</span> <span className="u-persona__current">{persona ? personaName : 'All personas'}</span>
        </summary>
        <fieldset
          className="u-persona__panel"
          style={{ '--rows': Math.ceil(options.length / 2) } as CSSProperties}
          onPointerDown={() => {
            pointerChoice.current = true;
          }}
        >
          <legend className="sr-only">Dim protocols by relevance to a persona</legend>
          {options.map((p) => (
            <label key={p.id || 'all'} className="u-persona__option" data-checked={persona === p.id ? 'true' : undefined}>
              <input
                type="radio"
                name={`${uid}-persona`}
                value={p.id}
                checked={persona === p.id}
                onChange={() => {
                  onPersona(p.id);
                  // A pointer choice closes the panel so it does not cover the bubbles; arrow keys keep it open.
                  if (pointerChoice.current) close(true);
                  pointerChoice.current = false;
                }}
              />
              <span>{p.name}</span>
            </label>
          ))}
        </fieldset>
      </details>
      {/* The phone form: the face shows the choice, the native list over it takes the taps and the keys. */}
      <label className="u-persona-select" data-active={persona ? 'true' : undefined}>
        <span className="u-persona__lead" id={`${uid}-persona-lead`}>Persona</span>{' '}
        <span className="u-persona-select__current" aria-hidden="true">{persona ? personaName : 'All personas'}</span>
        <select
          className="u-persona-select__field"
          aria-labelledby={`${uid}-persona-lead`}
          value={persona}
          onChange={(e) => onPersona(e.currentTarget.value)}
        >
          {options.map((p) => (
            <option key={p.id || 'all'} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
      </label>
    </>
  );
}

/**
 * Rings, bands, grid lines, layer spans, orbit arcs and guide labels of one view. The portrait chart draws the shapes
 * and the labels as two parts, so its relation lines pass between them: under every label, never over its letters.
 */
function Guides({
  id,
  geometry,
  bySlug,
  active,
  leaving,
  entering,
  onDone,
  part = 'all',
}: {
  id: string;
  geometry: Geometry;
  bySlug: Map<string, UniverseProtocol>;
  active: string | null;
  leaving?: boolean;
  /** Set after a view switch: the new layer starts just after the old one begins to fade. */
  entering?: boolean;
  onDone?: () => void;
  part?: 'all' | 'shapes' | 'labels';
}) {
  const { layout, orbit: orbitPlaced } = geometry;
  const shapes = part !== 'labels';
  const labels = part !== 'shapes';
  return (
    <g
      className={leaving ? 'u-guides u-guides--leaving' : 'u-guides'}
      data-enter={entering ? '' : undefined}
      onAnimationEnd={leaving ? (e) => e.target === e.currentTarget && onDone?.() : undefined}
    >
      {shapes ? (
        <>
      {(layout.guides.bands ?? []).map((b) => (
        <rect key={`band-${b.family}`} className="u-band" data-family={b.family} x={b.x} y={b.y} width={b.w} height={b.h} rx={14} />
      ))}
      {layout.guides.rings.map((r, i) => (
        <ellipse key={`ring-${i}`} className="u-ring" cx={r.cx} cy={r.cy} rx={r.rx} ry={r.ry} />
      ))}
      {orbitPlaced?.ring ? (
        <ellipse className="u-ring u-ring--orbit" cx={orbitPlaced.ring.cx} cy={orbitPlaced.ring.cy} rx={orbitPlaced.ring.rx} ry={orbitPlaced.ring.ry} />
      ) : null}
      {layout.guides.hlines.map((l, i) => (
        <line key={`h-${i}`} className="u-grid" x1={l.x1} x2={l.x2} y1={l.y} y2={l.y} />
      ))}
      {layout.guides.vlines.map((l, i) => (
        <line key={`v-${i}`} className={l.spine ? 'u-grid u-grid--spine' : 'u-grid u-grid--v'} x1={l.x} x2={l.x} y1={l.y1} y2={l.y2} />
      ))}
      {layout.guides.spans.map((s) => {
        const p = bySlug.get(s.slug);
        const w = s.markW ?? 18;
        return (
          <g key={`span-${s.slug}`} className="u-span" data-family={p?.family} data-active={!leaving && active === s.slug ? 'true' : undefined}>
            <line x1={s.x} x2={s.x} y1={s.y1} y2={s.y2} />
            {s.marks.map((y) => (
              <rect key={y} x={s.x - w / 2} y={y - 3} width={w} height={6} rx={3} />
            ))}
          </g>
        );
      })}
        </>
      ) : null}
      {labels ? (
        <>
      {(orbitPlaced?.arcs ?? []).map((arc) => (
        <g key={`arc-${arc.key}`}>
          <path id={`${id}-arc-${arc.key}`} d={arc.d} fill="none" stroke="none" />
          <text className="u-label u-label--category">
            <textPath href={`#${id}-arc-${arc.key}`} startOffset="50%" textAnchor="middle">
              {arc.text}
            </textPath>
          </text>
        </g>
      ))}
      {[...layout.guides.labels, ...(orbitPlaced?.labels ?? [])].map((g, i) => (
        <text key={`lbl-${i}`} className={`u-label u-label--${g.kind}`} data-family={g.family} x={g.x} y={g.y} textAnchor={g.anchor}>
          {g.lines ? (
            <>
              {/* One line on a wide chart, two on a narrow one (switched by a container query). */}
              <tspan className="u-line u-line--one">{g.text}</tspan>
              <tspan className="u-line u-line--two" x={g.x} dy="-0.45em">{g.lines[0]}</tspan>
              <tspan className="u-line u-line--two" x={g.x} dy="1.15em">{g.lines[1]}</tspan>
            </>
          ) : (
            g.text
          )}
        </text>
      ))}
        </>
      ) : null}
    </g>
  );
}

/**
 * Marks the relation list when it scrolls (so it gets a tab stop and a bottom fade) and when the
 * reader has reached its end (the fade goes away). Attributes are set on the node directly.
 */
function useScrollHint(ref: RefObject<HTMLElement | null>, key: string) {
  useIsoLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const update = () => {
      const more = el.scrollHeight > el.clientHeight + 1;
      el.toggleAttribute('data-scrolls', more);
      el.toggleAttribute('data-more', more && el.scrollTop + el.clientHeight < el.scrollHeight - 2);
      if (more) el.setAttribute('tabindex', '0');
      else el.removeAttribute('tabindex');
    };
    update();
    el.addEventListener('scroll', update, { passive: true });
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(update);
    ro?.observe(el);
    return () => {
      el.removeEventListener('scroll', update);
      ro?.disconnect();
    };
  }, [ref, key]);
}

/** The card's close button on a phone, where the card covers the foot of the screen. */
function CloseCard({ onClose }: { onClose: () => void }) {
  return (
    <button type="button" className="ucard__close" onClick={onClose} aria-label="Close the details">
      <svg viewBox="0 0 12 12" width="14" height="14" aria-hidden="true" focusable="false">
        <path d="M2.5 2.5 9.5 9.5M9.5 2.5 2.5 9.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
      </svg>
    </button>
  );
}

function ProtocolCard({
  uid,
  protocol,
  edges,
  bySlug,
  onClose,
}: {
  uid: string;
  protocol: UniverseProtocol;
  edges: UniverseRelation[];
  bySlug: Map<string, UniverseProtocol>;
  onClose?: () => void;
}) {
  const listRef = useRef<HTMLUListElement>(null);
  useScrollHint(listRef, `${protocol.slug}-${edges.length}`);
  const version = versionParts(protocol.latestVersion.label, protocol.latestVersion.date);
  const relTitle = `${uid}-rel-title`;
  const label = (slug: string) => bySlug.get(slug)?.bubbleLabel ?? slug;
  return (
    <div className="ucard" id={`${uid}-card`} data-family={protocol.family}>
      <div className="ucard__main">
        <div className="ucard__head">
          <span className="ucard__disc" data-ring={ringStyle(protocol.rails)} aria-hidden="true">
            {protocol.monogram}
          </span>
          <span className="ucard__titles">
            <span className="ucard__eyebrow">{FAMILY_LABELS[protocol.family]}</span>
            <span className="ucard__name"><Unbroken text={protocol.name} /></span>
            <span className="ucard__tagline">{protocol.tagline}</span>
          </span>
          {onClose ? <CloseCard onClose={onClose} /> : null}
        </div>
        <p className="ucard__intro"><Unbroken text={protocol.intro} /></p>
      </div>
      <dl className="ucard__facts">
        <div>
          <dt>Status</dt>
          <dd>
            <span className="ub__status" data-status={protocol.status}>
              <span className="ub__dot" aria-hidden="true" />
              {STATUS_LABELS[protocol.status]}
            </span>
          </dd>
        </div>
        <div>
          <dt>First announced</dt>
          <dd className="ucard__date">{protocol.firstAnnounced}</dd>
        </div>
        <div>
          <dt>Rails</dt>
          <dd>
            {protocol.rails.map((r, i) => (
              <Fragment key={r}>
                <span className="ucard__nowrap">{RAIL_LABELS[r]}</span>
                {i < protocol.rails.length - 1 ? ', ' : ''}
              </Fragment>
            ))}
          </dd>
        </div>
        <div>
          <dt>Layer</dt>
          <dd>{LAYER_LABELS[protocol.layerPrimary]}</dd>
        </div>
        <div className="ucard__wide">
          <dt>Latest version</dt>
          <dd>
            <Unbroken text={version.head} />
            {version.showDate ? (
              <>
                {' '}
                <span className="ucard__muted ucard__nowrap">
                  {version.dateLabel.toLowerCase()} <span className="ucard__date">{version.date}</span>
                </span>
              </>
            ) : null}
          </dd>
        </div>
        <div className="ucard__wide">
          <dt>Stewards</dt>
          <dd><Unbroken text={protocol.stewards.join('; ')} /></dd>
        </div>
      </dl>
      {edges.length > 0 ? (
        <div className="ucard__relations">
          <p className="ucard__sub" id={relTitle}>
            Relations on the chart <span className="ucard__count">{edges.length}</span>
          </p>
          <ul className="ucard__rel-list" ref={listRef} aria-labelledby={relTitle}>
            {edges.map((r, i) => (
              <li key={`${r.from}-${r.type}-${r.to}-${i}`}>
                <svg className="ulegend__line" viewBox="0 0 28 8" width="28" height="8" aria-hidden="true" focusable="false">
                  <line x1="1" y1="4" x2="27" y2="4" strokeDasharray={RELATION_DASH[r.type] || undefined} />
                </svg>
                <span>
                  <span className="ucard__nowrap">{label(r.from)}</span> <em>{RELATION_LABELS[r.type].toLowerCase()}</em>{' '}
                  <span className="ucard__nowrap">{label(r.to)}</span>
                </span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      <a className="more-link ucard__open" href={`/p/${protocol.slug}/`}>
        Open {shortName(protocol.name)}
      </a>
    </div>
  );
}

function SatelliteCard({ uid, item, onClose }: { uid: string; item: UniverseOrbit; onClose?: () => void }) {
  return (
    <div className="ucard ucard--sat" id={`${uid}-sat-card`}>
      <div className="ucard__main">
        <div className="ucard__head">
          <span className="ucard__disc ucard__disc--sat" aria-hidden="true" />
          <span className="ucard__titles">
            <span className="ucard__eyebrow">Orbit: {ORBIT_CATEGORY_LABELS[item.category]}</span>
            <span className="ucard__name"><Unbroken text={item.name} /></span>
          </span>
          {onClose ? <CloseCard onClose={onClose} /> : null}
        </div>
        <p className="ucard__intro ucard__intro--full"><Unbroken text={item.oneLiner} /></p>
      </div>
      {item.external ? (
        <a className="more-link ucard__open ucard__open--ext" href={item.href} rel="noopener noreferrer external">
          Open the source
          <ExternalGlyph />
          <span className="sr-only"> of {item.name} (external link)</span>
        </a>
      ) : (
        <a className="more-link ucard__open" href={item.href}>
          Open its page
          <span className="sr-only"> on {item.name}</span>
        </a>
      )}
    </div>
  );
}

function EmptyCard({ showOrbit }: { showOrbit: boolean }) {
  return (
    <div className="ucard ucard--empty">
      <span className="ucard__orbit" aria-hidden="true" />
      <p className="ucard__name">Eight protocols, one chart</p>
      <p className="ucard__intro">
        <span className="ucard__hint-pointer">Hover over or focus a bubble to see its summary, status, rails, layer, dates and the protocols it relates to.</span>
        <span className="ucard__hint-touch">Tap a bubble to see its summary, status, rails, layer, dates and relations here. Tap it again to open its page.</span>
      </p>
      <ul className="ucard__keys">
        <li><kbd>Tab</kbd> reaches the bubbles</li>
        <li><kbd>&larr;</kbd> <kbd>&rarr;</kbd> <kbd>&uarr;</kbd> <kbd>&darr;</kbd> move between them</li>
        <li><kbd>Enter</kbd> opens a protocol</li>
        {showOrbit ? <li><kbd>Tab</kbd> again reaches the orbit; arrows move along it</li> : null}
      </ul>
    </div>
  );
}

function Stage(props: StageProps) {
  const {
    uid,
    variant,
    portrait,
    mode,
    wide,
    tall,
    orbit,
    satellites,
    satTabStop,
    sorted,
    order,
    bySlug,
    edgeTypes,
    current,
    active,
    activeProtocol,
    activeSat,
    activeEdges,
    neighbors,
    persona,
    personaName,
    personaMap,
    personas,
    showOrbit,
  } = props;
  const inline = variant === 'inline';
  const zoomable = variant === 'dialog';
  // The inline chart draws both guide layers until the island knows the width, then only the one on screen.
  const isPortrait = inline && portrait === true;
  const drawWide = !inline || portrait !== true;
  const drawTall = inline && portrait !== false;
  // On a phone the inspector is a card at the foot of the screen.
  const sheet = isPortrait;
  const { W, H, layout } = wide;
  const viewportRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLDivElement>(null);
  const plateRef = useRef<HTMLDivElement>(null);
  const asideRef = useRef<HTMLElement>(null);
  const zoomRef = useRef<ZoomBehavior<HTMLDivElement, unknown> | null>(null);
  const bubbleRefs = useRef(new Map<string, HTMLAnchorElement>());
  const satRefs = useRef(new Map<string, HTMLAnchorElement>());
  /** Touch screens without hover: the first tap on a bubble shows its card, a second tap opens it. */
  const armed = useRef<string | null>(null);
  /** Set while Close puts focus back on its bubble, so the card does not open again for that focus. */
  const quietFocus = useRef(false);
  const cardId = `${uid}-card`;
  const satCardId = `${uid}-sat-card`;
  const markerId = `${uid}-arrow`;
  const modeIndex = Math.max(0, LAYOUT_MODES.indexOf(mode));
  const navNodes = isPortrait ? tall.layout.nodes : layout.nodes;

  // Hover intent: the shown card switches only after the pointer rests on another target.
  const hoveredRef = useRef<Target | null>(props.hovered);
  hoveredRef.current = props.hovered;
  const hoverTimer = useRef(0);
  const leaveTimer = useRef(0);
  useEffect(
    () => () => {
      window.clearTimeout(hoverTimer.current);
      window.clearTimeout(leaveTimer.current);
    },
    [],
  );
  const { setHovered } = props;
  const onHover = useCallback(
    (t: Target | null) => {
      window.clearTimeout(hoverTimer.current);
      window.clearTimeout(leaveTimer.current);
      const shown = hoveredRef.current;
      if (!t || !shown || (shown.kind === t.kind && shown.slug === t.slug)) {
        setHovered(t);
        return;
      }
      hoverTimer.current = window.setTimeout(() => {
        const el = t.kind === 'protocol' ? bubbleRefs.current.get(t.slug) : satRefs.current.get(t.slug);
        if (el?.matches(':hover')) setHovered(t);
      }, HOVER_INTENT_MS);
    },
    [setHovered],
  );
  const onPlateLeave = () => {
    if (!sheet) {
      onHover(null);
      return;
    }
    // The card sits apart from the chart on a phone: give a pointer on its way there a moment.
    window.clearTimeout(leaveTimer.current);
    leaveTimer.current = window.setTimeout(() => onHover(null), SHEET_LEAVE_MS);
  };

  /** A bubble or satellite lost focus: keep the inspector when focus moved into it (its link and list). */
  const { clearFocus } = props;
  const onTargetBlur = useCallback(
    (e: FocusEvent<HTMLElement>) => {
      const next = e.relatedTarget as Node | null;
      if (next && asideRef.current?.contains(next)) return;
      clearFocus();
    },
    [clearFocus],
  );

  const onFocusTarget = (t: Target) => {
    if (quietFocus.current) return;
    props.onFocusTarget(t);
  };

  const { clearTargets } = props;
  const onBubbleKey = (e: KeyboardEvent<HTMLAnchorElement>, slug: string) => {
    let target: string | null = null;
    const dir = KEY_DIRECTIONS[e.key];
    if (dir) target = nextInDirection(navNodes, order, slug, dir);
    else if (e.key === 'Home') target = order[0] ?? null;
    else if (e.key === 'End') target = order[order.length - 1] ?? null;
    else if (e.key === 'Escape') {
      clearTargets();
      return;
    }
    if (target) {
      e.preventDefault();
      bubbleRefs.current.get(target)?.focus();
    }
  };

  /** Satellites are one tab stop: arrow keys move along the ring (or through the band), Home and End jump. */
  const onSatKey = (e: KeyboardEvent<HTMLAnchorElement>, slug: string) => {
    const n = satellites.length;
    const i = satellites.findIndex((s) => s.slug === slug);
    if (i < 0 || n === 0) return;
    let j = -1;
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') j = (i + 1) % n;
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') j = (i - 1 + n) % n;
    else if (e.key === 'Home') j = 0;
    else if (e.key === 'End') j = n - 1;
    else if (e.key === 'Escape') {
      clearTargets();
      return;
    }
    if (j < 0) return;
    e.preventDefault();
    const next = satellites[j]!.slug;
    satRefs.current.get(next)?.focus();
  };

  /** On a touch screen the first tap selects (the inspector shows it); a second tap, or its link, opens it. */
  const armTap = (e: MouseEvent<HTMLAnchorElement>, t: Target) => {
    const id = `${t.kind}:${t.slug}`;
    if (e.detail === 0 || !window.matchMedia('(hover: none)').matches) return;
    if (armed.current === id) return;
    e.preventDefault();
    armed.current = id;
    e.currentTarget.focus();
    // A tap after Close lands on a bubble that still has focus: select it again.
    props.onFocusTarget(t);
  };

  // ------------------------------------------------------------ the card at the foot of a phone screen
  const [plateInView, setPlateInView] = useState(true);
  useEffect(() => {
    const el = plateRef.current;
    if (!sheet || !el || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver(([entry]) => setPlateInView(Boolean(entry?.isIntersecting)));
    io.observe(el);
    return () => io.disconnect();
  }, [sheet]);
  const sheetOpen = sheet && !props.dialogOpen && plateInView && Boolean(activeProtocol || activeSat);
  const targetKey = current ? `${current.kind}:${current.slug}` : '';

  // While the card is up, the back-to-top button rides above it and a focused bubble scrolls clear of it.
  useIsoLayoutEffect(() => {
    const el = asideRef.current;
    if (!sheetOpen || !el) return;
    const root = document.documentElement;
    const host = el.closest<HTMLElement>('.universe');
    const set = () => {
      const h = `${Math.round(el.getBoundingClientRect().height)}px`;
      root.style.setProperty('--bottom-bar', h);
      host?.style.setProperty('--u-sheet', h);
    };
    set();
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(set);
    ro?.observe(el);
    return () => {
      ro?.disconnect();
      root.style.removeProperty('--bottom-bar');
      host?.style.removeProperty('--u-sheet');
    };
  }, [sheetOpen]);

  useEffect(() => {
    if (!sheetOpen) return;
    const raf = requestAnimationFrame(() => {
      const el = document.activeElement as HTMLElement | null;
      const card = asideRef.current;
      if (!el || !card || !plateRef.current?.contains(el) || !el.matches('.ub, .usat')) return;
      const limit = window.innerHeight - card.getBoundingClientRect().height - 12;
      // The caption hangs under the disc, outside the link's own box: keep both above the card.
      const caption = el.querySelector('.ub__below');
      const bottom = Math.max(el.getBoundingClientRect().bottom, caption?.getBoundingClientRect().bottom ?? 0);
      if (bottom > limit) window.scrollBy({ top: bottom - limit, behavior: reducedMotion() ? 'auto' : 'smooth' });
    });
    return () => cancelAnimationFrame(raf);
  }, [sheetOpen, targetKey]);

  /** Close the phone card: focus goes back to the bubble or satellite it described, and the card stays down. */
  const closeSheet = () => {
    const t = current;
    const el = t ? (t.kind === 'protocol' ? bubbleRefs.current.get(t.slug) : satRefs.current.get(t.slug)) : null;
    clearTargets();
    armed.current = null;
    quietFocus.current = true;
    el?.focus({ preventScroll: true });
    quietFocus.current = false;
  };
  const closeRef = useRef(closeSheet);
  closeRef.current = closeSheet;

  // On the phone card, Escape closes it, and a pointer arriving from the chart keeps it up.
  useEffect(() => {
    const el = asideRef.current;
    if (!sheet || !el) return;
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      closeRef.current();
    };
    const onEnter = () => window.clearTimeout(leaveTimer.current);
    el.addEventListener('keydown', onKey);
    el.addEventListener('mouseenter', onEnter);
    return () => {
      el.removeEventListener('keydown', onKey);
      el.removeEventListener('mouseenter', onEnter);
    };
  }, [sheet]);

  // The guide layer of the previous view fades out while the new one fades in.
  const guideKey = `${mode}${showOrbit ? '-orbit' : ''}`;
  const [shown, setShown] = useState({ key: guideKey, wide, tall });
  const [leaving, setLeaving] = useState<typeof shown | null>(null);
  const [changed, setChanged] = useState(false);
  if (shown.key !== guideKey) {
    setLeaving(shown);
    setShown({ key: guideKey, wide, tall });
    setChanged(true);
  } else if (shown.wide !== wide || shown.tall !== tall) {
    setShown({ key: guideKey, wide, tall });
  }
  useEffect(() => {
    if (!leaving) return;
    const t = window.setTimeout(() => setLeaving(null), LEAVE_FALLBACK_MS);
    return () => window.clearTimeout(t);
  }, [leaving]);

  // Relation lines of the active bubble: straight on the wide chart, routed around the other discs in portrait.
  const tallEdges = useMemo(
    () => (drawTall && activeEdges.length ? routeEdges(activeEdges, tall.layout.nodes, { width: tall.W, height: tall.layout.height }) : []),
    [drawTall, activeEdges, tall],
  );

  // Pan and zoom (the dialog on phones only). Buttons give a non-drag alternative. It opens fitted:
  // the whole chart width shows, and the zoom buttons or a pinch bring the labels up to reading size.
  useEffect(() => {
    const vp = viewportRef.current;
    const canvas = canvasRef.current;
    if (!zoomable || !vp || !canvas) return;
    const z = zoom<HTMLDivElement, unknown>()
      .scaleExtent([0.25, 3])
      .on('zoom', (ev: { transform: { x: number; y: number; k: number } }) => {
        const t = ev.transform;
        // CSS needs units (d3's toString() is SVG syntax).
        canvas.style.transform = `translate(${t.x}px, ${t.y}px) scale(${t.k})`;
      });
    zoomRef.current = z;
    const sel = select(vp);
    sel.call(z);
    // A double tap must not zoom: the first tap on a bubble selects it and the second opens it.
    sel.on('dblclick.zoom', null);
    // The dialog opens after this effect runs, so measure on the next frame.
    const raf = requestAnimationFrame(() => sel.call(z.transform, fitTransform(vp, canvas)));
    return () => {
      cancelAnimationFrame(raf);
      sel.on('.zoom', null);
      canvas.style.transform = '';
      zoomRef.current = null;
    };
  }, [zoomable]);

  // A new view has a new height: fit it again.
  useEffect(() => {
    const vp = viewportRef.current;
    const canvas = canvasRef.current;
    if (!zoomable || !vp || !canvas || !zoomRef.current) return;
    const z = zoomRef.current;
    const raf = requestAnimationFrame(() => select(vp).call(z.transform, fitTransform(vp, canvas)));
    return () => cancelAnimationFrame(raf);
  }, [zoomable, mode, showOrbit]);

  const zoomBy = (k: number) => {
    const vp = viewportRef.current;
    if (vp && zoomRef.current) select(vp).call(zoomRef.current.scaleBy, k);
  };
  const zoomReset = () => {
    const vp = viewportRef.current;
    const canvas = canvasRef.current;
    if (vp && canvas && zoomRef.current) select(vp).call(zoomRef.current.transform, fitTransform(vp, canvas));
  };

  const marker = (id: string) => (
    <defs>
      <marker id={id} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
        <path d="M0 1 9 5 0 9z" className="u-arrow" />
      </marker>
    </defs>
  );

  const guideLayers = (which: 'wide' | 'tall', part: 'all' | 'shapes' | 'labels' = 'all') => (
    <>
      {leaving ? (
        <Guides
          key={`leaving-${which}-${part}-${leaving.key}`}
          id={`${uid}-old-${which}-${part}-${leaving.key}`}
          geometry={leaving[which]}
          bySlug={bySlug}
          active={null}
          leaving
          part={part}
          onDone={part === 'labels' ? undefined : () => setLeaving(null)}
        />
      ) : null}
      <Guides
        key={`guides-${which}-${part}-${shown.key}`}
        id={`${uid}-${which}-${part}-${shown.key}`}
        geometry={props[which]}
        bySlug={bySlug}
        active={active}
        entering={changed}
        part={part}
      />
    </>
  );

  let hint: ReactNode = null;
  if (inline) {
    hint = (
      <p className="universe__hint">
        <span className="ucard__hint-pointer">Hover over or focus a bubble for its details at the foot of the screen; Enter opens its page.</span>
        <span className="ucard__hint-touch">Tap a bubble for its details at the foot of the screen; tap it again to open its page.</span>
      </p>
    );
  }

  return (
    <div className={`universe__stage universe__stage--${variant}`} data-mode={mode}>
      <div className="universe__toolbar" data-print="hide">
        <div
          className="segmented u-seg"
          role="group"
          aria-label="Layout"
          style={{ '--seg-n': LAYOUT_MODES.length, '--seg-i': modeIndex } as CSSProperties}
        >
          {LAYOUT_MODES.map((m) => (
            <button
              key={m}
              type="button"
              className="segmented__btn u-seg__btn"
              aria-pressed={mode === m}
              data-mode-button={m}
              onClick={() => props.onMode(m)}
            >
              {LAYOUT_LABELS[m]}
            </button>
          ))}
        </div>
        <button type="button" className="toggle-chip u-toggle" aria-pressed={showOrbit} onClick={props.onOrbit} disabled={orbit.length === 0}>
          <span className="toggle-chip__check" aria-hidden="true" />
          Orbit
          <span className="toggle-chip__count">
            {orbit.length}
            <span className="sr-only"> related standards</span>
          </span>
        </button>
        <PersonaPicker uid={uid} persona={persona} personaName={personaName} personas={personas} onPersona={props.onPersona} />
        {persona ? <p className="universe__note">Dimmed bubbles are less relevant to {personaName}.</p> : null}
      </div>
      {hint}

      <div className="universe__body" ref={plateRef} onMouseLeave={onPlateLeave}>
        <div className="universe__chart" style={{ '--ratio': W / H } as CSSProperties}>
          <div className="universe__viewport" ref={viewportRef}>
            <div
              className="universe__canvas"
              ref={canvasRef}
              data-has-active={active ? 'true' : undefined}
              style={{ aspectRatio: `${W} / ${H}`, '--ratio': W / H, '--pratio': tall.W / tall.H } as CSSProperties}
            >
              {drawWide ? (
                <svg className="universe__svg universe__svg--wide" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden="true" focusable="false">
                  {marker(markerId)}
                  {guideLayers('wide')}
                  <g className="u-edges u-edges--active">
                    {activeEdges.map((r, i) => {
                      const a = layout.nodes[r.from];
                      const b = layout.nodes[r.to];
                      if (!a || !b) return null;
                      const e = edgePath(a, b, 6);
                      return (
                        <g key={`a-${r.from}-${r.to}-${r.type}-${i}`} data-type={r.type}>
                          <line
                            {...e}
                            strokeDasharray={RELATION_DASH[r.type] || undefined}
                            markerEnd={DIRECTED.has(r.type) ? `url(#${markerId})` : undefined}
                          />
                        </g>
                      );
                    })}
                  </g>
                </svg>
              ) : null}
              {drawTall ? (
                <svg
                  className="universe__svg universe__svg--portrait"
                  viewBox={`0 0 ${tall.W} ${tall.H}`}
                  preserveAspectRatio="none"
                  aria-hidden="true"
                  focusable="false"
                >
                  {marker(`${markerId}-p`)}
                  {guideLayers('tall', 'shapes')}
                  <g className="u-edges u-edges--active">
                    {tallEdges.map(({ relation: r, d }, i) => (
                      <g key={`p-${r.from}-${r.to}-${r.type}-${i}`} data-type={r.type}>
                        <path
                          d={d}
                          strokeDasharray={RELATION_DASH[r.type] || undefined}
                          markerEnd={DIRECTED.has(r.type) ? `url(#${markerId}-p)` : undefined}
                        />
                      </g>
                    ))}
                  </g>
                  {guideLayers('tall', 'labels')}
                </svg>
              ) : null}

              {sorted.map((p, i) => {
                const n = layout.nodes[p.slug];
                if (!n) return null;
                const pn = inline ? tall.layout.nodes[p.slug] : undefined;
                const long = isLongWord(p.bubbleLabel);
                // Layers draws small discs: the monogram fits inside, the name goes under it. So do the small discs
                // of the other compact views for a one-word label too long for them (ERC-8004): it never breaks at
                // its hyphen and never runs into the ring. In Constellation such a disc switches to the monogram only
                // where the chart is too narrow for the word (a container query), as on a phone.
                const mono = mode === 'layers' || (layout.compact && long);
                const alt = !mono && long;
                const rel = relevanceOf(personaMap, persona || null, p.slug);
                const ring = ringStyle(p.rails);
                const style = {
                  left: pct(n.x - n.r, W),
                  top: pct(n.y - n.r, H),
                  width: pct(n.r * 2, W),
                  ...(pn ? { '--pl': pct(pn.x - pn.r, tall.W), '--pt': pct(pn.y - pn.r, tall.H), '--pw': pct(pn.r * 2, tall.W) } : {}),
                  '--i': i,
                } as CSSProperties;
                const target: Target = { kind: 'protocol', slug: p.slug };
                return (
                  <a
                    key={p.slug}
                    href={`/p/${p.slug}/`}
                    className="ub"
                    data-slug={p.slug}
                    data-family={p.family}
                    data-ring={ring}
                    data-relevance={rel}
                    data-active={active === p.slug ? 'true' : undefined}
                    data-neighbor={neighbors.has(p.slug) ? 'true' : undefined}
                    data-compact={layout.compact ? 'true' : undefined}
                    aria-describedby={active === p.slug ? cardId : undefined}
                    tabIndex={p.slug === props.bubbleTabStop ? 0 : -1}
                    style={style}
                    ref={(el) => {
                      if (el) bubbleRefs.current.set(p.slug, el);
                      else bubbleRefs.current.delete(p.slug);
                    }}
                    onMouseEnter={() => onHover(target)}
                    onClick={(e) => armTap(e, target)}
                    onFocus={() => onFocusTarget(target)}
                    onBlur={(e) => {
                      armed.current = null;
                      onTargetBlur(e);
                    }}
                    onKeyDown={(e) => onBubbleKey(e, p.slug)}
                  >
                    <span className="ub__disc" style={{ viewTransitionName: `bubble-${p.slug}` }}>
                      {mono ? (
                        <span className="ub__label ub__label--mono" aria-hidden="true">{p.monogram}</span>
                      ) : (
                        <>
                          <span className={alt ? 'ub__label ub__label--full' : 'ub__label'}>
                            <Unbroken text={p.bubbleLabel} />
                          </span>
                          {alt ? <span className="ub__label ub__label--mono ub__label--alt" aria-hidden="true">{p.monogram}</span> : null}
                        </>
                      )}
                    </span>
                    <span className="ub__below" key={mode} data-fade={changed ? 'true' : undefined} data-alt={alt ? 'true' : undefined}>
                      {mono ? <span className="ub__name">{p.bubbleLabel}</span> : null}
                      {alt ? <span className="ub__name ub__name--alt">{p.bubbleLabel}</span> : null}
                      {layout.compact ? null : <span className="ub__tagline">{p.tagline}</span>}
                      <span className="ub__status" data-status={p.status}>
                        <span className="ub__dot" aria-hidden="true" />
                        <span className="sr-only">Status: </span>
                        {STATUS_LABELS[p.status]}
                      </span>
                      {mode === 'timeline' ? (
                        <span className="ub__date">
                          <span className="sr-only">First announced </span>
                          <time dateTime={p.firstAnnounced}>{p.firstAnnounced}</time>
                        </span>
                      ) : null}
                      {rel === 'low' ? <span className="sr-only">Less relevant</span> : null}
                    </span>
                  </a>
                );
              })}

              {wide.orbit && satellites.length > 0 ? (
                <div className="usats" role="group" aria-label={`Orbit, ${satellites.length} related standards`}>
                  {satellites.map((o) => {
                    const n = wide.orbit!.nodes[o.slug];
                    if (!n) return null;
                    const pn = inline ? tall.orbit?.nodes[o.slug] : undefined;
                    const isActive = activeSat?.slug === o.slug;
                    const target: Target = { kind: 'orbit', slug: o.slug };
                    return (
                      <a
                        key={o.slug}
                        href={o.href}
                        className="usat"
                        data-category={o.category}
                        data-side={n.x < W / 2 ? 'left' : 'right'}
                        data-low={n.y < H * 0.3 ? 'true' : undefined}
                        data-active={isActive ? 'true' : undefined}
                        rel={o.external ? 'noopener noreferrer external' : undefined}
                        tabIndex={o.slug === satTabStop ? 0 : -1}
                        aria-label={`${o.name}, ${ORBIT_CATEGORY_LABELS[o.category]}${o.external ? ' (external link)' : ''}`}
                        aria-describedby={isActive ? satCardId : undefined}
                        style={{ left: pct(n.x, W), top: pct(n.y, H), ...(pn ? { '--sl': pct(pn.x, tall.W), '--st': pct(pn.y, tall.H) } : {}) } as CSSProperties}
                        ref={(el) => {
                          if (el) satRefs.current.set(o.slug, el);
                          else satRefs.current.delete(o.slug);
                        }}
                        onMouseEnter={() => onHover(target)}
                        onClick={(e) => armTap(e, target)}
                        onFocus={() => onFocusTarget(target)}
                        onBlur={(e) => {
                          armed.current = null;
                          onTargetBlur(e);
                        }}
                        onKeyDown={(e) => onSatKey(e, o.slug)}
                      >
                        <span className="usat__dot" aria-hidden="true" />
                        <span className="usat__tip" aria-hidden="true">
                          {o.name}
                          {o.external ? <ExternalGlyph /> : null}
                        </span>
                      </a>
                    );
                  })}
                </div>
              ) : null}
            </div>
          </div>
          {zoomable ? (
            <div className="u-zoom" role="group" aria-label="Zoom" data-print="hide">
              <button type="button" className="u-zoom__btn" onClick={() => zoomBy(1.4)} aria-label="Zoom in">+</button>
              <button type="button" className="u-zoom__btn" onClick={() => zoomBy(1 / 1.4)} aria-label="Zoom out">-</button>
              <button type="button" className="u-zoom__btn" onClick={zoomReset}>Fit</button>
            </div>
          ) : null}
          <p className="u-plate__foot">
            <span className="u-plate__view" aria-hidden="true">{LAYOUT_LABELS[mode]} view</span>
            <span className="u-plate__caveat">Bubble size is not adoption</span>
          </p>
        </div>
        <aside
          className="universe__aside"
          aria-label="Chart details"
          data-print="hide"
          data-open={sheetOpen ? 'true' : undefined}
          ref={asideRef}
          onBlur={(e) => {
            const next = e.relatedTarget as Node | null;
            if (!next || !e.currentTarget.contains(next)) clearFocus();
          }}
        >
          {activeProtocol ? (
            <ProtocolCard
              key={activeProtocol.slug}
              uid={uid}
              protocol={activeProtocol}
              edges={activeEdges}
              bySlug={bySlug}
              onClose={sheet ? closeSheet : undefined}
            />
          ) : activeSat ? (
            <SatelliteCard key={activeSat.slug} uid={uid} item={activeSat} onClose={sheet ? closeSheet : undefined} />
          ) : (
            <EmptyCard showOrbit={showOrbit} />
          )}
        </aside>
      </div>

      <Legend edgeTypes={edgeTypes} showOrbit={showOrbit} />
    </div>
  );
}

/**
 * The legend sits in a disclosure that is closed in the markup: from 710 px it always shows (universe.css), and
 * on a phone it is one tap away, so the chart is not followed by a screen of keys. The server markup is the same
 * at every width, so nothing changes height when the island wakes.
 */
function Legend({ edgeTypes, showOrbit }: { edgeTypes: RelationType[]; showOrbit: boolean }) {
  return (
    <details className="disclosure ulegend-fold">
      <summary>Legend</summary>
      <div className="ulegend" aria-label="Legend" role="group">
        <div className="ulegend__group">
          <p className="ulegend__title">Fill: layer family</p>
          <ul>
            {FAMILIES.map((f) => (
              <li key={f} data-family={f}>
                <span className="ulegend__swatch" aria-hidden="true" />
                {FAMILY_LABELS[f]}
              </li>
            ))}
          </ul>
        </div>
        <div className="ulegend__group">
          <p className="ulegend__title">Ring: rails</p>
          <ul>
            {RING_ORDER.map((r) => (
              <li key={r}>
                <span className="ulegend__ring" data-ring={r} aria-hidden="true" />
                {RING_LABELS[r]}
              </li>
            ))}
          </ul>
        </div>
        <div className="ulegend__group">
          <p className="ulegend__title">Status</p>
          <ul>
            {STATUS_ORDER.map((s) => (
              <li key={s}>
                <span className="ub__status" data-status={s}>
                  <span className="ub__dot" aria-hidden="true" />
                  {STATUS_LABELS[s]}
                </span>
              </li>
            ))}
          </ul>
        </div>
        <div className="ulegend__group">
          <p className="ulegend__title">Relation lines, on hover or focus</p>
          <ul>
            {edgeTypes.map((t) => (
              <li key={t}>
                <svg className="ulegend__line" viewBox="0 0 36 8" width="36" height="8" aria-hidden="true" focusable="false">
                  <line x1="1" y1="4" x2="35" y2="4" strokeDasharray={RELATION_DASH[t] || undefined} />
                </svg>
                {RELATION_LABELS[t]}
              </li>
            ))}
          </ul>
        </div>
        <div className="ulegend__group">
          <p className="ulegend__title">Size</p>
          <p className="ulegend__note">Equal base size, a little larger for each extra layer covered. Not sized by adoption.</p>
          {showOrbit ? <p className="ulegend__note"><span className="usat__dot usat__dot--legend" aria-hidden="true" /> Orbit: related standards, grouped by category.</p> : null}
        </div>
      </div>
    </details>
  );
}
