/**
 * Portrait layouts for phones: the four views laid out top to bottom in a narrow frame, so every label keeps its
 * pixel floor without zooming. Pure and deterministic like layouts.ts. The island gives each bubble both geometries
 * (the wide one and this one) and CSS shows one by width, so the server markup is already right on a phone.
 *
 * Text under the discs is sized in CSS pixels while the frame scales with the phone's width, so the room kept for it
 * is budgeted at the narrowest canvas (a 320 px phone); wider phones only get more air.
 */
import { FAMILIES, LAYER_LABELS, LAYERS } from '../../../lib/taxonomy';
import type { Layer } from '../../../lib/schemas';
import { FAMILY_SHORT } from './labels';
import { bubbleRadius, layerIndex, railScore } from './encoding';
import { byOrder, emptyGuides, isLongWord, parseDate, RAILS_LAYERS, railsRow } from './layouts';
import { categoryCaption, groupByCategory, SATELLITE_R, type OrbitLayout } from './orbit';
import { round } from './relax';
import type { LayoutMode, LayoutResult, PlacedNode, UniverseOrbit, UniverseProtocol } from './types';

/** Frame width in units; the canvas is 272 px wide on a 320 px phone and at most 420 px. */
export const PORTRAIT_W = 320;
/** Canvas pixels per frame unit on the narrowest phone. */
export const PORTRAIT_MIN_SCALE = 0.84;
/** Widest portrait canvas in CSS pixels (universe.css caps it there). */
export const PORTRAIT_MAX_PX = 420;

/** CSS pixels to frame units at the narrowest scale. */
export function px(v: number): number {
  return v / PORTRAIT_MIN_SCALE;
}

// Caption metrics in CSS pixels (universe.css): the gap under a disc, line boxes and the widths that matter, at the
// 13 px the captions take on a phone: the status and date line (13 x 1.3), the widest name (ERC-8004, 66.4 px at 600)
// and the widest status with its dot (Mixed, 50.5 px), from the advance tables in layouts.ts.
const CAPTION_GAP = 6;
const LINE = 16.9;
const LINE_GAP = 2;
const NAME_W = 67;
const STATUS_W = 51;
/** Space between the frame's edge and the first or last band. */
const EDGE = 4;

export { isLongWord };

/** Whether the caption of a disc carries the protocol's name (when the disc shows its monogram). */
export function showsName(p: Pick<UniverseProtocol, 'bubbleLabel'>, mode: LayoutMode): boolean {
  return mode === 'layers' || isLongWord(p.bubbleLabel);
}

/** Height in pixels of a disc's caption: its name when the disc shows the monogram, its status, its date on Timeline. */
export function captionPx(p: Pick<UniverseProtocol, 'bubbleLabel'>, mode: LayoutMode): number {
  const lines = (showsName(p, mode) ? 1 : 0) + 1 + (mode === 'timeline' ? 1 : 0);
  return lines * LINE + (lines - 1) * LINE_GAP;
}

/** Widest line of a caption in frame units at the narrowest scale. */
function captionWidth(p: Pick<UniverseProtocol, 'bubbleLabel'>, mode: LayoutMode): number {
  return px(showsName(p, mode) ? NAME_W : STATUS_W);
}

function chunk<T>(list: readonly T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
}

// ---------------------------------------------------------------- Constellation: four family bands

const BAND_TOP = 33;
const BAND_BOTTOM = 11;
const BAND_GAP = 8;
const BAND_ROW_GAP = 14;
/** The middle disc of three sits this much lower, so a line between the outer two passes above it. */
export const BAND_ZIG = 52;
const PER_ROW = 3;

/** Horizontal slots (fractions of the frame) for one row of a band. */
export function bandSlots(n: number): number[] {
  if (n <= 1) return [0.5];
  if (n === 2) return [0.3, 0.7];
  return [0.18, 0.5, 0.82];
}

function constellationPortrait(protocols: readonly UniverseProtocol[]): LayoutResult {
  const sorted = [...protocols].sort(byOrder);
  const nodes: Record<string, PlacedNode> = {};
  const guides = emptyGuides();
  guides.bands = [];
  let top = EDGE;
  for (const f of FAMILIES) {
    const members = sorted.filter((p) => p.family === f);
    if (members.length === 0) continue;
    let y = top + BAND_TOP;
    let bottom = y;
    for (const row of chunk(members, PER_ROW)) {
      const radii = row.map((p) => round(bubbleRadius(p, 33)));
      const rmax = Math.max(...radii);
      const xs = bandSlots(row.length);
      let rowBottom = y;
      row.forEach((p, i) => {
        const r = radii[i]!;
        const cy = y + rmax + (row.length === 3 && i === 1 ? BAND_ZIG : 0);
        nodes[p.slug] = { x: round(xs[i]! * PORTRAIT_W), y: round(cy), r };
        rowBottom = Math.max(rowBottom, cy + r + px(CAPTION_GAP + captionPx(p, 'constellation')));
      });
      bottom = rowBottom;
      y = rowBottom + BAND_ROW_GAP;
    }
    const h = round(bottom + BAND_BOTTOM - top);
    guides.bands.push({ x: 0, y: round(top), w: PORTRAIT_W, h, family: f });
    guides.labels.push({ x: 14, y: round(top + 21), text: FAMILY_SHORT[f], anchor: 'start', kind: 'band', family: f });
    top += h + BAND_GAP;
  }
  const height = round(Math.max(top - BAND_GAP + EDGE, 120));
  return { mode: 'constellation', width: PORTRAIT_W, height, compact: false, nodes, guides };
}

// ---------------------------------------------------------------- Layers: eight layer rows, one column per protocol

/** Room at each side for the captions of the outer columns (a name is up to 66 px wide). */
const LAYER_PAD_X = 24;
const LAYER_LABEL_ROOM = 30;
const LAYER_EMPTY_ROW = 44;
const LAYER_ROW_GAP = 10;
const SPAN_MARK_W = 12;

/**
 * Column order for portrait Layers: protocols are dealt round-robin across the layer groups (the first of every
 * group, then the second of every group), so two discs that share a row are never in neighboring columns.
 */
export function layerColumns(protocols: readonly UniverseProtocol[]): UniverseProtocol[] {
  const sorted = [...protocols].sort((a, b) => layerIndex(a.layerPrimary) - layerIndex(b.layerPrimary) || byOrder(a, b));
  const groups = LAYERS.map((l) => sorted.filter((p) => p.layerPrimary === l)).filter((g) => g.length > 0);
  const out: UniverseProtocol[] = [];
  for (let k = 0; out.length < sorted.length; k++) {
    for (const g of groups) {
      const p = g[k];
      if (p) out.push(p);
    }
  }
  return out;
}

function layersPortrait(protocols: readonly UniverseProtocol[]): LayoutResult {
  const columns = layerColumns(protocols);
  const n = columns.length;
  const colW = n > 0 ? (PORTRAIT_W - 2 * LAYER_PAD_X) / n : 0;
  const colX = new Map(columns.map((p, i) => [p.slug, round(LAYER_PAD_X + colW * (i + 0.5))]));
  const nodes: Record<string, PlacedNode> = {};
  const guides = emptyGuides();
  const rowY = new Map<Layer, number>();
  let top = EDGE;
  for (const l of LAYERS) {
    const members = columns.filter((p) => p.layerPrimary === l);
    guides.hlines.push({ x1: 8, x2: PORTRAIT_W - 8, y: round(top) });
    guides.labels.push({ x: 12, y: round(top + 18), text: LAYER_LABELS[l], anchor: 'start', kind: 'layer' });
    if (members.length === 0) {
      rowY.set(l, round(top + 31));
      top += LAYER_EMPTY_ROW;
      continue;
    }
    const radii = members.map((p) => round(bubbleRadius(p, 24)));
    const cy = top + LAYER_LABEL_ROOM + Math.max(...radii);
    rowY.set(l, round(cy));
    let bottom = cy;
    members.forEach((p, i) => {
      // A neighbor column is never in the same row, but a crowded subset can still be: keep discs inside their column pair.
      const r = Math.min(radii[i]!, colW - 3);
      nodes[p.slug] = { x: colX.get(p.slug)!, y: round(cy), r: round(r) };
      bottom = Math.max(bottom, cy + r + px(CAPTION_GAP + captionPx(p, 'layers')));
    });
    top = bottom + LAYER_ROW_GAP;
  }
  guides.hlines.push({ x1: 8, x2: PORTRAIT_W - 8, y: round(top) });
  for (const p of columns) {
    const y = rowY.get(p.layerPrimary)!;
    const secondary = [...new Set(p.layersSecondary)].filter((l) => l !== p.layerPrimary).map((l) => rowY.get(l)!);
    if (secondary.length === 0) continue;
    const all = [y, ...secondary];
    guides.spans.push({
      slug: p.slug,
      x: colX.get(p.slug)!,
      y1: Math.min(...all),
      y2: Math.max(...all),
      marks: secondary.sort((a, b) => a - b),
      markW: SPAN_MARK_W,
    });
  }
  return { mode: 'layers', width: PORTRAIT_W, height: round(top + EDGE), compact: true, nodes, guides };
}

// ---------------------------------------------------------------- Rails map: five layer rows across the rails axis

export const RAILS_P_X0 = 56;
export const RAILS_P_X1 = PORTRAIT_W - 56;
const RAILS_HEAD = 48;
const RAILS_LABEL_ROOM = 28;
const RAILS_ROW_GAP = 10;

export function railsPortraitX(score: number): number {
  return round(RAILS_P_X0 + Math.min(1, Math.max(0, score)) * (RAILS_P_X1 - RAILS_P_X0));
}

/**
 * Spread the discs of one row apart along x: each pair keeps room for both discs and both captions, the row keeps its
 * mean position where it can, and nothing leaves the frame.
 */
export function spreadRow(items: { id: string; x: number; half: number }[], lo: number, hi: number, gap: number): Record<string, number> {
  const list = [...items].sort((a, b) => a.x - b.x || a.id.localeCompare(b.id)).map((i) => ({ ...i }));
  for (let i = 1; i < list.length; i++) {
    const a = list[i - 1]!;
    const b = list[i]!;
    b.x = Math.max(b.x, a.x + a.half + b.half + gap);
  }
  const target = items.reduce((s, i) => s + i.x, 0) / Math.max(1, items.length);
  const now = list.reduce((s, i) => s + i.x, 0) / Math.max(1, list.length);
  for (const i of list) i.x += target - now;
  // Clamp to the frame from the right, then from the left, keeping the gaps.
  for (let i = list.length - 1; i >= 0; i--) {
    const it = list[i]!;
    const next = list[i + 1];
    const max = next ? next.x - next.half - it.half - gap : hi - it.half;
    it.x = Math.min(it.x, max);
  }
  for (let i = 0; i < list.length; i++) {
    const it = list[i]!;
    const prev = list[i - 1];
    const min = prev ? prev.x + prev.half + it.half + gap : lo + it.half;
    it.x = Math.max(it.x, min);
  }
  return Object.fromEntries(list.map((i) => [i.id, round(i.x)]));
}

function railsPortrait(protocols: readonly UniverseProtocol[]): LayoutResult {
  const sorted = [...protocols].sort(byOrder);
  const nodes: Record<string, PlacedNode> = {};
  const guides = emptyGuides();
  const headY = 30;
  guides.labels.push({ x: 12, y: headY + 5, text: 'Crypto-native', anchor: 'start', kind: 'rail' });
  guides.labels.push({ x: PORTRAIT_W / 2, y: headY, text: 'Rail-agnostic or multi-rail', anchor: 'middle', kind: 'rail', lines: ['Rail-agnostic', 'or multi-rail'] });
  guides.labels.push({ x: PORTRAIT_W - 12, y: headY + 5, text: 'Card network', anchor: 'end', kind: 'rail' });
  let top = RAILS_HEAD;
  RAILS_LAYERS.forEach((l, row) => {
    const members = sorted.filter((p) => railsRow(p.layerPrimary) === row);
    guides.labels.push({ x: 12, y: round(top + 16), text: LAYER_LABELS[l], anchor: 'start', kind: 'layer' });
    const radii = new Map(members.map((p) => [p.slug, round(bubbleRadius(p, 26))]));
    const rmax = members.length ? Math.max(...radii.values()) : 26;
    const cy = top + RAILS_LABEL_ROOM + rmax;
    guides.hlines.push({ x1: 8, x2: PORTRAIT_W - 8, y: round(cy) });
    const xs = spreadRow(
      members.map((p) => ({
        id: p.slug,
        x: railsPortraitX(railScore(p.rails)),
        half: Math.max(radii.get(p.slug)!, captionWidth(p, 'rails') / 2),
      })),
      4,
      PORTRAIT_W - 4,
      8,
    );
    let bottom = cy + rmax;
    for (const p of members) {
      const r = radii.get(p.slug)!;
      nodes[p.slug] = { x: xs[p.slug]!, y: round(cy), r };
      bottom = Math.max(bottom, cy + r + px(CAPTION_GAP + captionPx(p, 'rails')));
    }
    top = bottom + RAILS_ROW_GAP;
  });
  for (const score of [0, 0.5, 1]) guides.vlines.push({ x: railsPortraitX(score), y1: RAILS_HEAD - 4, y2: round(top - 4) });
  return { mode: 'rails', width: PORTRAIT_W, height: round(top + EDGE), compact: true, nodes, guides };
}

// ---------------------------------------------------------------- Timeline: quarter bands in date order

export const TIMELINE_P_X = 46;
const QUARTER_HEAD = 30;
const QUARTER_EMPTY = 36;
const ITEM_GAP = 12;

export interface Quarter {
  year: number;
  q: number;
  label: string;
}

/** Every quarter from the one holding `from` to the one holding `to`, named as on the wide chart ("2025 Q3"). */
export function quarterRange(from: string, to: string): Quarter[] {
  const a = parseDate(from);
  const b = parseDate(to);
  const out: Quarter[] = [];
  let y = a.getUTCFullYear();
  let q = Math.floor(a.getUTCMonth() / 3);
  const endY = b.getUTCFullYear();
  const endQ = Math.floor(b.getUTCMonth() / 3);
  while (y < endY || (y === endY && q <= endQ)) {
    out.push({ year: y, q: q + 1, label: `${y} Q${q + 1}` });
    q += 1;
    if (q === 4) {
      q = 0;
      y += 1;
    }
  }
  return out;
}

function quarterOf(date: string): string {
  const d = parseDate(date);
  return `${d.getUTCFullYear()} Q${Math.floor(d.getUTCMonth() / 3) + 1}`;
}

function timelinePortrait(protocols: readonly UniverseProtocol[]): LayoutResult {
  const sorted = [...protocols].sort((a, b) => a.firstAnnounced.localeCompare(b.firstAnnounced) || byOrder(a, b));
  const nodes: Record<string, PlacedNode> = {};
  const guides = emptyGuides();
  if (sorted.length === 0) return { mode: 'timeline', width: PORTRAIT_W, height: 120, compact: true, nodes, guides };
  let top = EDGE;
  let first = Number.NaN;
  let last = Number.NaN;
  for (const quarter of quarterRange(sorted[0]!.firstAnnounced, sorted[sorted.length - 1]!.firstAnnounced)) {
    guides.hlines.push({ x1: 8, x2: PORTRAIT_W - 8, y: round(top) });
    guides.labels.push({ x: 12, y: round(top + 19), text: quarter.label, anchor: 'start', kind: 'quarter' });
    const members = sorted.filter((p) => quarterOf(p.firstAnnounced) === quarter.label);
    if (members.length === 0) {
      top += QUARTER_EMPTY;
      continue;
    }
    let cursor = top + QUARTER_HEAD;
    for (const p of members) {
      const r = round(bubbleRadius(p, 24));
      // The caption sits beside the disc, centered on it: the taller of the two sets the row.
      const half = Math.max(r, px(captionPx(p, 'timeline')) / 2);
      const cy = cursor + half;
      nodes[p.slug] = { x: TIMELINE_P_X, y: round(cy), r };
      if (Number.isNaN(first)) first = cy;
      last = cy;
      cursor = cy + half + ITEM_GAP;
    }
    top = cursor - ITEM_GAP + 10;
  }
  guides.hlines.push({ x1: 8, x2: PORTRAIT_W - 8, y: round(top) });
  // The spine: one line through every disc, oldest at the top.
  if (!Number.isNaN(first)) guides.vlines.push({ x: TIMELINE_P_X, y1: round(first), y2: round(last), spine: true });
  return { mode: 'timeline', width: PORTRAIT_W, height: round(top + EDGE), compact: true, nodes, guides };
}

export function computePortrait(mode: LayoutMode, protocols: readonly UniverseProtocol[]): LayoutResult {
  switch (mode) {
    case 'layers':
      return layersPortrait(protocols);
    case 'rails':
      return railsPortrait(protocols);
    case 'timeline':
      return timelinePortrait(protocols);
    default:
      return constellationPortrait(protocols);
  }
}

// ---------------------------------------------------------------- Orbit: one counted row per category

/** Dot pitch in units: 25 px at the narrowest scale, so every 24 px satellite target keeps its own room. */
export const PORTRAIT_SAT_PITCH = 30;
const ORBIT_X0 = 14;
const ORBIT_TOP_GAP = 18;
const ORBIT_LABEL_ROOM = 28;
const ORBIT_GROUP_GAP = 12;

/** Satellites per line of a category row. */
export function portraitSatsPerLine(width = PORTRAIT_W): number {
  return Math.max(3, Math.floor((width - 2 * ORBIT_X0 - 2 * SATELLITE_R) / PORTRAIT_SAT_PITCH) + 1);
}

/** Under the portrait chart in every view: each category's name and count, then its standards as dots. */
export function portraitOrbitLayout(items: readonly UniverseOrbit[], frame: { width: number; height: number }): OrbitLayout {
  const groups = groupByCategory(items);
  const nodes: Record<string, PlacedNode> = {};
  const labels: OrbitLayout['labels'] = [];
  if (groups.length === 0) return { nodes, labels, ring: null, arcs: [], extraHeight: 0 };
  const perLine = portraitSatsPerLine(frame.width);
  let top = frame.height + ORBIT_TOP_GAP;
  for (const [cat, list] of groups) {
    labels.push({ x: ORBIT_X0, y: round(top + 15), text: categoryCaption(cat, list.length), anchor: 'start', kind: 'group' });
    list.forEach((item, i) => {
      nodes[item.slug] = {
        x: round(ORBIT_X0 + SATELLITE_R + (i % perLine) * PORTRAIT_SAT_PITCH),
        y: round(top + ORBIT_LABEL_ROOM + SATELLITE_R + Math.floor(i / perLine) * PORTRAIT_SAT_PITCH),
        r: SATELLITE_R,
      };
    });
    top += ORBIT_LABEL_ROOM + Math.ceil(list.length / perLine) * PORTRAIT_SAT_PITCH + ORBIT_GROUP_GAP;
  }
  return { nodes, labels, ring: null, arcs: [], extraHeight: round(top - frame.height) };
}
