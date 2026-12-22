/**
 * Layout math for the four universe modes (ATLAS_PROMPT.md 4.3). Pure and
 * deterministic: the same input always yields the same coordinates, so the
 * server-rendered HTML matches the hydrated island. Coordinates live in a
 * fixed frame (FRAME_W by the mode height) that the island scales to fit.
 */
import { FAMILIES, LAYER_LABELS, LAYERS } from '../../../lib/taxonomy';
import type { Family, Layer } from '../../../lib/schemas';
import { FAMILY_SHORT } from './labels';
import { bubbleRadius, layerIndex, railScore, STATUS_LABELS } from './encoding';
import { relax, round, type Box } from './relax';
import type { LayoutGuides, LayoutMode, LayoutResult, PlacedNode, UniverseProtocol } from './types';

export const FRAME_W = 1200;
export const FRAME_H = 720;

/** Room under a compact bubble for the status line. */
const TEXT_ROOM_COMPACT = 22;
/** Room under a full bubble kept inside its collision circle; its caption boxes (below) keep the captions clear. */
const TEXT_ROOM_FULL = 44;

// ---------------------------------------------------------------- captions of the wide chart

/**
 * The captions under the wide chart's discs are set in CSS pixels (universe.css) while the frame scales with the
 * canvas, so a narrower canvas gives them more frame units. Each caption form is largest at the narrowest canvas that
 * shows it: the tagline over the status line from 901 px (universe.css hides taglines up to 900 px), and the status
 * line alone at the narrowest wide chart, 600 px (a window 600 px tall; the portrait chart takes over under 710 px
 * of width). There a long one-word name (ERC-8004) also leaves its disc and shares the status line's row.
 */
export const CAPTION_CANVAS = { tagline: 901, compact: 600 } as const;

/** Caption metrics in CSS pixels on a canvas of the given width: universe.css, .ub__below and the lines in it. */
export function captionMetrics(canvasPx: number) {
  const cq = canvasPx / 100;
  const clamp = (lo: number, v: number, hi: number) => Math.min(hi, Math.max(lo, v));
  const tagFont = clamp(13, 1.1 * cq, 15);
  const statusFont = clamp(13, 1.05 * cq, 14);
  const nameFont = clamp(13, 1.2 * cq, 16);
  return {
    /** Space between the disc and the caption, between the caption's rows, and between a name and a status in one row. */
    gap: 6,
    rowGap: 2,
    columnGap: 8,
    /** The knockout patch under each row reaches this far past its text (a spread shadow). */
    knockout: 3,
    maxWidth: Math.max(160, 18.2 * cq),
    tagFont,
    tagLine: tagFont * 1.25,
    statusFont,
    statusLine: statusFont * 1.3,
    nameFont,
    nameLine: nameFont * 1.2,
    dateFont: statusFont,
    dateLine: statusFont * 1.3,
  };
}

/**
 * Advance widths of the printable ASCII characters (space to tilde), in thousandths of an em, measured in the browser
 * without kerning and rounded up: the text face at the weight of the taglines and statuses (Instrument Sans at 400) and
 * at the weight of the names (600). Kerning only tightens text, so these sums are never narrower than the line the
 * browser sets. The dates take tabular figures, 0.6 em each, and their hyphens are narrower, so 0.6 em a character
 * covers them.
 */
const ADVANCE = {
  body:
    '200,273,384,716,608,786,755,232,406,406,408,531,255,506,255,443,666,391,545,574,600,574,599,532,582,610,255,255,' +
    '531,531,531,567,853,728,636,741,752,638,602,765,736,255,455,692,588,906,736,786,656,787,656,608,648,712,728,' +
    '1089,688,676,623,406,443,406,531,426,354,533,606,533,606,564,354,606,599,240,240,535,240,922,599,584,606,606,' +
    '375,473,377,589,523,767,551,523,496,406,242,406,531',
  heading:
    '194,296,450,727,638,786,768,257,440,440,431,545,276,493,276,445,677,387,558,580,615,582,616,561,599,620,276,276,' +
    '545,545,545,581,868,734,645,748,755,630,594,764,726,255,427,713,590,898,726,795,667,806,665,638,665,704,734,' +
    '1087,707,701,632,440,445,440,545,467,354,559,621,553,621,571,371,621,613,261,261,558,261,941,613,598,621,621,' +
    '391,494,407,604,537,800,588,537,514,440,234,440,545',
};
const ADVANCES = { body: ADVANCE.body.split(',').map(Number), heading: ADVANCE.heading.split(',').map(Number) };
/** Any other character: a little wider than the widest lowercase letters. */
const OTHER_ADVANCE = 0.9;
const EM_MONO = 0.6;
/** The status dot and the space after it, in em of the status font. */
const STATUS_DOT_EM = 1.02;

/** Width in pixels of a line of text in the body or the heading face. */
export function textWidth(text: string, fontPx: number, face: 'body' | 'heading' = 'body'): number {
  const table = ADVANCES[face];
  let em = 0;
  for (const ch of text) {
    const c = ch.charCodeAt(0);
    em += c >= 32 && c < 127 ? table[c - 32]! / 1000 : OTHER_ADVANCE;
  }
  return em * fontPx;
}

/** Width in pixels of a line of body text. */
export function bodyWidth(text: string, fontPx: number): number {
  return textWidth(text, fontPx, 'body');
}

/** Widths of the lines of a body text wrapped at spaces into a width, as the browser breaks it. */
export function wrapLines(text: string, width: number, fontPx: number): number[] {
  const space = bodyWidth(' ', fontPx);
  const lines: number[] = [];
  let line = 0;
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const w = bodyWidth(word, fontPx);
    if (line > 0 && line + space + w > width) {
      lines.push(line);
      line = w;
    } else line = line > 0 ? line + space + w : w;
  }
  if (line > 0) lines.push(line);
  return lines;
}

/** A one-word label too long for a small disc (ERC-8004): the disc shows the monogram and the name goes under it. */
export function isLongWord(label: string): boolean {
  return !/\s/.test(label) && label.length > 6;
}

/**
 * The box a disc's caption takes, as offsets from the disc's center in frame units, on a canvas of the given width:
 * the rows universe.css draws there (a name, a tagline, the status, a date), their knockout patch and `air` pixels
 * around it.
 */
export function captionBox(
  p: Pick<UniverseProtocol, 'bubbleLabel' | 'tagline' | 'status' | 'firstAnnounced'>,
  r: number,
  mode: LayoutMode,
  canvasPx: number,
  air = 3,
): Box {
  const m = captionMetrics(canvasPx);
  const compact = mode !== 'constellation';
  const tagline = !compact && canvasPx > 900;
  const mono = mode === 'layers' || (compact && isLongWord(p.bubbleLabel));
  const alt = !compact && isLongWord(p.bubbleLabel) && canvasPx < 870;
  const statusW = STATUS_DOT_EM * m.statusFont + bodyWidth(STATUS_LABELS[p.status], m.statusFont);
  const nameW = textWidth(p.bubbleLabel, m.nameFont, 'heading');
  const rows: { w: number; h: number }[] = [];
  if (mono) rows.push({ w: nameW, h: m.nameLine });
  if (alt && canvasPx >= 431) {
    // Under 870 px the name and the status share one row (universe.css, .ub__below[data-alt]).
    rows.push({ w: nameW + m.columnGap + statusW, h: Math.max(m.nameLine, m.statusLine) });
  } else {
    if (alt) rows.push({ w: nameW, h: m.nameLine });
    if (tagline) {
      const lines = wrapLines(p.tagline, m.maxWidth, m.tagFont);
      // A wrapped tagline's patch spans the caption's whole width.
      rows.push({ w: lines.length > 1 ? m.maxWidth : Math.min(m.maxWidth, lines[0] ?? 0), h: lines.length * m.tagLine });
    }
    rows.push({ w: statusW, h: m.statusLine });
  }
  if (mode === 'timeline') rows.push({ w: p.firstAnnounced.length * EM_MONO * m.dateFont, h: m.dateLine });
  const unit = FRAME_W / canvasPx;
  const width = Math.min(m.maxWidth, Math.max(...rows.map((row) => row.w)));
  const height = rows.reduce((s, row) => s + row.h, 0) + (rows.length - 1) * m.rowGap;
  const pad = m.knockout + air;
  return {
    x0: round(-(width / 2 + pad) * unit),
    x1: round((width / 2 + pad) * unit),
    y0: round(r + (m.gap - pad) * unit),
    y1: round(r + (m.gap + height + pad) * unit),
  };
}

/** Space between the captions of a lower cluster and its family label (beyond the air around the captions). */
const FAMILY_LABEL_GAP = 4;
/** Cap height and descent of the family label (13 px uppercase mono, universe.css) in pixels. */
const FAMILY_LABEL_ASCENT = 10;
const FAMILY_LABEL_DESCENT = 4;

export function emptyGuides(): LayoutGuides {
  return { rings: [], labels: [], hlines: [], vlines: [], spans: [] };
}

/**
 * A label broken into two lines of about equal length at a space, for narrow charts where one long
 * line would run under the first column of bubbles. Undefined for a single word.
 */
export function twoLines(text: string): [string, string] | undefined {
  const words = text.split(' ');
  if (words.length < 2) return undefined;
  let best: [string, string] = [words[0]!, words.slice(1).join(' ')];
  for (let i = 1; i < words.length; i++) {
    const pair: [string, string] = [words.slice(0, i).join(' '), words.slice(i).join(' ')];
    if (Math.max(pair[0].length, pair[1].length) < Math.max(best[0].length, best[1].length)) best = pair;
  }
  return best;
}

function rowLabel(x: number, y: number, text: string): LayoutGuides['labels'][number] {
  const lines = twoLines(text);
  return { x, y, text, anchor: 'start', kind: 'row', ...(lines ? { lines } : {}) };
}

export function byOrder(a: UniverseProtocol, b: UniverseProtocol): number {
  return a.order - b.order || a.slug.localeCompare(b.slug);
}

/** Cluster centers for the four families, on an ellipse around the frame center. */
export function familyCenters(width = FRAME_W, height = FRAME_H): Record<Family, { x: number; y: number }> {
  const cx = width / 2;
  const cy = height / 2;
  const rx = width * 0.23;
  const ry = height * 0.24;
  const angles: Record<Family, number> = {
    'identity-trust': -150,
    'authorization-intent': -30,
    'checkout-orders': 35,
    'payment-execution': 150,
  };
  const out = {} as Record<Family, { x: number; y: number }>;
  for (const f of FAMILIES) {
    const a = (angles[f] * Math.PI) / 180;
    out[f] = { x: round(cx + rx * Math.cos(a)), y: round(cy + ry * Math.sin(a)) };
  }
  return out;
}

/** The caption forms the wide Constellation keeps clear: the tagline form and the compact one, each at its narrowest canvas. */
const CONSTELLATION_FORMS = [CAPTION_CANVAS.tagline, CAPTION_CANVAS.compact] as const;

export function constellationLayout(protocols: readonly UniverseProtocol[]): LayoutResult {
  const width = FRAME_W;
  const height = FRAME_H;
  const centers = familyCenters(width, height);
  const sorted = [...protocols].sort(byOrder);
  const radii = new Map(sorted.map((p) => [p.slug, bubbleRadius(p)]));
  const boxes = new Map(sorted.map((p) => [p.slug, CONSTELLATION_FORMS.map((c) => captionBox(p, radii.get(p.slug) ?? 54, 'constellation', c))]));
  const inFamily = new Map<Family, number>();
  const placed = relax(
    sorted.map((p) => {
      const k = inFamily.get(p.family) ?? 0;
      inFamily.set(p.family, k + 1);
      const c = centers[p.family];
      const r = radii.get(p.slug) ?? 54;
      // Spread family members on a small arc so the relaxation starts untangled, wide enough that the captions'
      // final nudge stays small and each family keeps together.
      const a = (k * 2 * Math.PI) / 3 + (p.family === 'payment-execution' ? Math.PI / 2 : 0);
      return {
        id: p.slug,
        tx: c.x + (k === 0 && countFamily(sorted, p.family) === 1 ? 0 : Math.cos(a) * 90),
        ty: c.y + (k === 0 && countFamily(sorted, p.family) === 1 ? 0 : Math.sin(a) * 50),
        cr: r + TEXT_ROOM_FULL / 2 + 14,
        r,
        // Each caption, in each of its forms, stays clear of the other discs and captions.
        boxes: boxes.get(p.slug),
      };
    }),
    { strengthX: 0.08, strengthY: 0.1, ticks: 320, bounds: { x0: 40, y0: 30, x1: width - 40, y1: height - 40 } },
  );
  const nodes: Record<string, PlacedNode> = {};
  for (const p of sorted) {
    const pos = placed[p.slug] ?? centers[p.family];
    nodes[p.slug] = { x: pos.x, y: pos.y, r: radii.get(p.slug) ?? 54 };
  }
  const guides = emptyGuides();
  const cx = width / 2;
  const cy = height / 2;
  guides.rings = [0.16, 0.3, 0.44].map((f) => ({ cx, cy, rx: round(width * f), ry: round(height * f * 0.95) }));
  for (const f of FAMILIES) {
    const members = sorted.filter((p) => p.family === f);
    if (members.length === 0) continue;
    const xs = members.map((p) => nodes[p.slug]!.x);
    const top = Math.min(...members.map((p) => nodes[p.slug]!.y - nodes[p.slug]!.r));
    const upper = centers[f].y < cy;
    // A lower cluster's name sits under the lowest of its captions, in every caption form.
    const below = Math.max(
      ...CONSTELLATION_FORMS.flatMap((c, k) =>
        members.map((p) => nodes[p.slug]!.y + boxes.get(p.slug)![k]!.y1 + ((FAMILY_LABEL_GAP + FAMILY_LABEL_ASCENT) * FRAME_W) / c),
      ),
    );
    const floor = height - (FAMILY_LABEL_DESCENT * FRAME_W) / CAPTION_CANVAS.compact;
    guides.labels.push({
      x: round(xs.reduce((s, v) => s + v, 0) / xs.length),
      y: round(upper ? top - 16 : Math.min(below, floor)),
      text: FAMILY_SHORT[f],
      anchor: 'middle',
      kind: 'family',
    });
  }
  return { mode: 'constellation', width, height, compact: false, nodes, guides };
}

function countFamily(list: readonly UniverseProtocol[], f: Family): number {
  return list.filter((p) => p.family === f).length;
}

export const LAYERS_TOP = 46;
export const LAYERS_ROW = 82;
export const LAYERS_LABEL_X = 24;
export const LAYERS_X0 = 300;
export const LAYERS_X1 = 1140;

export function layerRowY(layer: Layer): number {
  return LAYERS_TOP + layerIndex(layer) * LAYERS_ROW + LAYERS_ROW / 2;
}

export function layersLayout(protocols: readonly UniverseProtocol[]): LayoutResult {
  const width = FRAME_W;
  const height = LAYERS_TOP + LAYERS.length * LAYERS_ROW + 24;
  const sorted = [...protocols].sort(
    (a, b) => layerIndex(a.layerPrimary) - layerIndex(b.layerPrimary) || byOrder(a, b),
  );
  const n = sorted.length;
  const step = n > 1 ? (LAYERS_X1 - LAYERS_X0) / (n - 1) : 0;
  const nodes: Record<string, PlacedNode> = {};
  const guides = emptyGuides();
  sorted.forEach((p, i) => {
    const x = round(n > 1 ? LAYERS_X0 + i * step : (LAYERS_X0 + LAYERS_X1) / 2);
    const y = layerRowY(p.layerPrimary);
    nodes[p.slug] = { x, y, r: round(bubbleRadius(p, 27)) };
    const secondary = [...new Set(p.layersSecondary)].filter((l) => l !== p.layerPrimary).map(layerRowY);
    if (secondary.length > 0) {
      const all = [y, ...secondary];
      guides.spans.push({ slug: p.slug, x, y1: Math.min(...all), y2: Math.max(...all), marks: secondary.sort((a, b) => a - b) });
    }
  });
  LAYERS.forEach((l, i) => {
    const yTop = LAYERS_TOP + i * LAYERS_ROW;
    guides.hlines.push({ x1: LAYERS_LABEL_X, x2: width - 24, y: yTop });
    guides.labels.push(rowLabel(LAYERS_LABEL_X, yTop + LAYERS_ROW / 2 + 4, LAYER_LABELS[l]));
  });
  guides.hlines.push({ x1: LAYERS_LABEL_X, x2: width - 24, y: LAYERS_TOP + LAYERS.length * LAYERS_ROW });
  return { mode: 'layers', width, height, compact: true, nodes, guides };
}

/** Rails map rows: identity at the top, settlement at the bottom. */
export const RAILS_LAYERS: readonly Layer[] = [
  'identity-trust',
  'intent-authorization',
  'checkout-orders',
  'payment-credential',
  'settlement-rails',
];
export const RAILS_X0 = 300;
export const RAILS_X1 = 1110;
export const RAILS_Y0 = 90;
export const RAILS_ROW = 118;

/** Row of a layer on the Rails map; layers outside the identity-to-settlement span snap to the nearest end. */
export function railsRow(layer: Layer): number {
  const i = RAILS_LAYERS.indexOf(layer);
  return i >= 0 ? i : layerIndex(layer) < layerIndex('identity-trust') ? 0 : RAILS_LAYERS.length - 1;
}

export function railsY(layer: Layer): number {
  return RAILS_Y0 + railsRow(layer) * RAILS_ROW;
}

export function railsX(score: number): number {
  return round(RAILS_X0 + Math.min(1, Math.max(0, score)) * (RAILS_X1 - RAILS_X0));
}

export function railsLayout(protocols: readonly UniverseProtocol[]): LayoutResult {
  const width = FRAME_W;
  const height = FRAME_H;
  const sorted = [...protocols].sort(byOrder);
  const radii = new Map(sorted.map((p) => [p.slug, round(bubbleRadius(p, 36))]));
  const placed = relax(
    sorted.map((p) => ({
      id: p.slug,
      tx: railsX(railScore(p.rails)),
      ty: railsY(p.layerPrimary),
      cr: (radii.get(p.slug) ?? 36) + TEXT_ROOM_COMPACT / 2 + 12,
    })),
    { strengthX: 0.35, strengthY: 0.5, ticks: 300, bounds: { x0: 230, y0: 30, x1: width - 20, y1: height - 70 } },
  );
  const nodes: Record<string, PlacedNode> = {};
  for (const p of sorted) {
    const pos = placed[p.slug]!;
    nodes[p.slug] = { x: pos.x, y: pos.y, r: radii.get(p.slug) ?? 36 };
  }
  const guides = emptyGuides();
  RAILS_LAYERS.forEach((l) => {
    const y = railsY(l);
    guides.hlines.push({ x1: 230, x2: width - 20, y });
    guides.labels.push(rowLabel(24, y + 4, LAYER_LABELS[l]));
  });
  const axisY = height - 34;
  for (const [score, text, anchor] of [
    [0, 'Crypto-native', 'middle'],
    [0.5, 'Rail-agnostic or multi-rail', 'middle'],
    [1, 'Card network', 'middle'],
  ] as const) {
    guides.vlines.push({ x: railsX(score), y1: 30, y2: axisY - 18 });
    guides.labels.push({ x: railsX(score), y: axisY, text, anchor, kind: 'axis' });
  }
  return { mode: 'rails', width, height, compact: true, nodes, guides };
}

export const TIMELINE_X0 = 110;
export const TIMELINE_X1 = 1110;
export const TIMELINE_LANES = [140, 306, 460, 220, 380] as const;
const DAY = 86_400_000;

export function parseDate(d: string): Date {
  return new Date(`${d}T00:00:00Z`);
}

/** Greedy lane assignment: the first lane whose last bubble is far enough to the left. */
export function assignLanes(xs: readonly number[], minGap: number, laneCount: number): number[] {
  const lastX: number[] = Array.from({ length: laneCount }, () => Number.NEGATIVE_INFINITY);
  return xs.map((x) => {
    let lane = lastX.findIndex((lx) => x - lx >= minGap);
    if (lane < 0) lane = lastX.indexOf(Math.min(...lastX));
    lastX[lane] = x;
    return lane;
  });
}

export function quarterTicks(from: Date, to: Date): { date: Date; label: string }[] {
  const out: { date: Date; label: string }[] = [];
  let y = from.getUTCFullYear();
  let q = Math.floor(from.getUTCMonth() / 3);
  for (;;) {
    const d = new Date(Date.UTC(y, q * 3, 1));
    if (d > to) break;
    if (d >= from) out.push({ date: d, label: `${y} Q${q + 1}` });
    q += 1;
    if (q === 4) {
      q = 0;
      y += 1;
    }
  }
  return out;
}

/** Linear date-to-x mapping (a tiny stand-in for d3-scale's scaleUtc, which would add the time-format modules). */
export function linearTime(domain: [Date, Date], range: [number, number]): (d: Date) => number {
  const t0 = domain[0].getTime();
  const span = domain[1].getTime() - t0 || 1;
  return (d) => range[0] + ((d.getTime() - t0) / span) * (range[1] - range[0]);
}

export function timelineLayout(protocols: readonly UniverseProtocol[]): LayoutResult {
  const width = FRAME_W;
  const height = FRAME_H;
  const sorted = [...protocols].sort((a, b) => a.firstAnnounced.localeCompare(b.firstAnnounced) || byOrder(a, b));
  const guides = emptyGuides();
  const nodes: Record<string, PlacedNode> = {};
  if (sorted.length === 0) return { mode: 'timeline', width, height, compact: true, nodes, guides };
  const first = parseDate(sorted[0]!.firstAnnounced).getTime();
  const last = parseDate(sorted[sorted.length - 1]!.firstAnnounced).getTime();
  const pad = Math.max(30 * DAY, (last - first) * 0.06);
  const domain: [Date, Date] = [new Date(first - pad), new Date(last + pad)];
  const x = linearTime(domain, [TIMELINE_X0, TIMELINE_X1]);
  const xs = sorted.map((p) => round(x(parseDate(p.firstAnnounced))));
  const radius = 34;
  const lanes = assignLanes(xs, radius * 2 + 64, TIMELINE_LANES.length);
  const axisY = height - 70;
  sorted.forEach((p, i) => {
    const r = round(bubbleRadius(p, radius));
    const y = TIMELINE_LANES[lanes[i] ?? 0] ?? TIMELINE_LANES[0];
    nodes[p.slug] = { x: xs[i]!, y, r };
    // Stem from under the status and date lines down to the axis.
    guides.vlines.push({ x: xs[i]!, y1: y + r + TEXT_ROOM_COMPACT + 30, y2: axisY });
  });
  guides.hlines.push({ x1: TIMELINE_X0 - 30, x2: TIMELINE_X1 + 30, y: axisY });
  for (const t of quarterTicks(domain[0], domain[1])) {
    guides.labels.push({ x: round(x(t.date)), y: axisY + 24, text: t.label, anchor: 'middle', kind: 'tick' });
  }
  return { mode: 'timeline', width, height, compact: true, nodes, guides };
}

export function computeLayout(mode: LayoutMode, protocols: readonly UniverseProtocol[]): LayoutResult {
  switch (mode) {
    case 'layers':
      return layersLayout(protocols);
    case 'rails':
      return railsLayout(protocols);
    case 'timeline':
      return timelineLayout(protocols);
    default:
      return constellationLayout(protocols);
  }
}

