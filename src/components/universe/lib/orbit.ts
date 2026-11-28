/**
 * Orbit satellites: small bubbles for related standards (ATLAS_PROMPT.md 6),
 * grouped by category. In Constellation they sit on an outer ellipse in one
 * arc per category; in the other modes they sit in a band under the chart.
 * Every category label carries its count ("Agent identity, 15"), computed here
 * from the items, so no count is ever typed.
 */
import { ORBIT_CATEGORY_SHORT_LABELS } from '../../../lib/labels';
import { round } from './relax';
import { ORBIT_CATEGORIES, type GuideLabel, type LayoutMode, type OrbitCategoryId, type PlacedNode, type UniverseOrbit } from './types';

export const SATELLITE_R = 7;
/** Band views: categories in rows of three columns, dots on a 30-unit pitch under each label. */
export const ORBIT_BAND_COLUMNS = 3;
export const ORBIT_BAND_PITCH = 30;
const BAND_TOP_GAP = 24;
const BAND_LABEL_ROOM = 34;
const BAND_ROW_GAP = 22;
/** Height the ring adds under the chart; enough for the lowest family label to clear the arc labels. */
export const ORBIT_RING_EXTRA = 150;
/** Room under the ring for the category names set outside it on the lower half. */
export const ORBIT_LABEL_ROOM = 36;
/**
 * Half-angle of the invisible path a ring label is set on. The text is centered on the path, so the
 * path only has to be longer than the label at the smallest chart scale; glyphs past its ends would drop.
 */
export const ARC_LABEL_HALF = 0.62;

export interface OrbitLayout {
  nodes: Record<string, PlacedNode>;
  labels: GuideLabel[];
  ring: { cx: number; cy: number; rx: number; ry: number } | null;
  /** Constellation: category names set along the ring (SVG path data for a textPath). */
  arcs: { key: OrbitCategoryId; text: string; d: string }[];
  /** Extra height the ring or the band adds under the chart. */
  extraHeight: number;
}

export function groupByCategory(items: readonly UniverseOrbit[]): [OrbitCategoryId, UniverseOrbit[]][] {
  const groups: [OrbitCategoryId, UniverseOrbit[]][] = [];
  for (const c of ORBIT_CATEGORIES) {
    const list = items.filter((i) => i.category === c).sort((a, b) => a.name.localeCompare(b.name));
    if (list.length > 0) groups.push([c, list]);
  }
  return groups;
}

/** Satellites in reading order: category by category, then by name (the ring runs clockwise from the top). */
export function orbitOrder(items: readonly UniverseOrbit[]): UniverseOrbit[] {
  return groupByCategory(items).flatMap(([, list]) => list);
}

/** "Agent identity, 15": the short category name and how many standards it holds. */
export function categoryCaption(category: OrbitCategoryId, count: number): string {
  return `${ORBIT_CATEGORY_SHORT_LABELS[category]}, ${count}`;
}

export function orbitLayout(
  items: readonly UniverseOrbit[],
  mode: LayoutMode,
  frame: { width: number; height: number },
): OrbitLayout {
  const groups = groupByCategory(items);
  const nodes: Record<string, PlacedNode> = {};
  const labels: GuideLabel[] = [];
  const arcs: OrbitLayout['arcs'] = [];
  if (groups.length === 0) return { nodes, labels, ring: null, arcs, extraHeight: 0 };

  if (mode === 'constellation') {
    // The ring grows the canvas a little so satellites clear the text under the bubbles.
    const extra = ORBIT_RING_EXTRA;
    const cx = frame.width / 2;
    const cy = (frame.height + extra) / 2;
    // A little inside the frame, so the names set outside the ring on the sides stay on the chart.
    const rx = frame.width * 0.46;
    const ry = (frame.height + extra) / 2 - 20;
    const total = groups.reduce((n, [, list]) => n + list.length, 0);
    const gapSlots = 2.2;
    const slots = total + gapSlots * groups.length;
    const step = (2 * Math.PI) / slots;
    // Start at the top, go clockwise.
    let a = -Math.PI / 2 + (gapSlots * step) / 2;
    for (const [cat, list] of groups) {
      const start = a;
      for (const item of list) {
        nodes[item.slug] = { x: round(cx + rx * Math.cos(a)), y: round(cy + ry * Math.sin(a)), r: SATELLITE_R };
        a += step;
      }
      const mid = (start + a - step) / 2;
      // Names on the top of the ring sit inside it, clear of the family labels; elsewhere they sit
      // outside, so they never meet a family label or a caption on the lower half and the sides.
      const outside = Math.sin(mid) > -0.5;
      arcs.push({ key: cat, text: categoryCaption(cat, list.length), d: labelArc(cx, cy, rx, ry, mid, ARC_LABEL_HALF, outside) });
      a += gapSlots * step;
    }
    return { nodes, labels, ring: { cx, cy, rx: round(rx), ry: round(ry) }, arcs, extraHeight: extra + ORBIT_LABEL_ROOM };
  }

  // Band: rows of three category columns, so a long label never runs into its neighbor.
  const x0 = 40;
  const colW = (frame.width - 2 * x0) / ORBIT_BAND_COLUMNS;
  const perRow = Math.max(3, Math.floor((colW - 24) / ORBIT_BAND_PITCH));
  let top = frame.height + BAND_TOP_GAP;
  for (let r = 0; r * ORBIT_BAND_COLUMNS < groups.length; r++) {
    const row = groups.slice(r * ORBIT_BAND_COLUMNS, (r + 1) * ORBIT_BAND_COLUMNS);
    let dotRows = 1;
    row.forEach(([cat, list], ci) => {
      const left = x0 + ci * colW;
      labels.push({ x: round(left), y: top + 14, text: categoryCaption(cat, list.length), anchor: 'start', kind: 'category' });
      list.forEach((item, i) => {
        nodes[item.slug] = {
          x: round(left + SATELLITE_R + (i % perRow) * ORBIT_BAND_PITCH),
          y: round(top + BAND_LABEL_ROOM + SATELLITE_R + Math.floor(i / perRow) * ORBIT_BAND_PITCH),
          r: SATELLITE_R,
        };
      });
      dotRows = Math.max(dotRows, Math.ceil(list.length / perRow));
    });
    top += BAND_LABEL_ROOM + dotRows * ORBIT_BAND_PITCH + BAND_ROW_GAP;
  }
  return { nodes, labels, ring: null, arcs, extraHeight: round(top - frame.height) };
}

/**
 * Path for a category name set along the ring, centered on angle `mid`: just inside it, or just
 * outside it when `outside` is set. The path always runs left to right on screen so the text is
 * never upside down: clockwise on the upper half, counterclockwise on the lower half (where the
 * glyphs face the center). The offsets leave room for the dots and for the glyphs' height.
 */
export function labelArc(cx: number, cy: number, rx: number, ry: number, mid: number, half: number, outside = false): string {
  const lower = Math.sin(mid) > 0;
  const inset = outside ? (lower ? -34 : -16) : lower ? 17 : 27;
  const ex = rx - inset;
  const ey = ry - inset;
  const pt = (t: number) => `${round(cx + ex * Math.cos(t))} ${round(cy + ey * Math.sin(t))}`;
  const [from, to, sweep] = lower ? [mid + half, mid - half, 0] : [mid - half, mid + half, 1];
  return `M ${pt(from)} A ${round(ex)} ${round(ey)} 0 0 ${sweep} ${pt(to)}`;
}
