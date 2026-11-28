/**
 * Relation lines on the portrait chart. The bands stack top to bottom, so a straight line from the top band to the
 * bottom one would pass behind the discs of the bands between and seem to end there. Each line is instead a gentle
 * curve that bends just enough to clear every other disc; two relations of one pair bow apart. Pure and
 * deterministic: the same nodes always give the same paths.
 */
import { round } from './relax';
import type { PlacedNode, UniverseRelation } from './types';

/** Half the curve's bow (units); tried from the straightest outward, on both sides. */
const BOWS = [0, 20, -20, 40, -40, 60, -60, 80, -80, 100, -100, 125, -125, 150, -150];
const SAMPLES = 28;
/** Air kept between a line and any other disc. */
const CLEAR = 6;
/** Gap between a line's end and the edge of its disc. */
const END_PAD = 6;
/** Two relations between the same pair start this far apart. */
const PAIR_BOW = 16;

export interface RoutedEdge {
  relation: UniverseRelation;
  d: string;
}

interface Pt {
  x: number;
  y: number;
}

function toward(from: PlacedNode, to: Pt, dist: number, fallback: Pt): Pt {
  let dx = to.x - from.x;
  let dy = to.y - from.y;
  let len = Math.hypot(dx, dy);
  if (len < 0.001) {
    dx = fallback.x - from.x;
    dy = fallback.y - from.y;
    len = Math.hypot(dx, dy) || 1;
  }
  return { x: from.x + (dx / len) * dist, y: from.y + (dy / len) * dist };
}

function quad(a: Pt, c: Pt, b: Pt, t: number): Pt {
  const u = 1 - t;
  return { x: u * u * a.x + 2 * u * t * c.x + t * t * b.x, y: u * u * a.y + 2 * u * t * c.y + t * t * b.y };
}

/**
 * The smallest clearance (units) between the curve and the other discs and the frame's edges; negative means the
 * curve touches something.
 */
export function clearance(a: Pt, c: Pt, b: Pt, others: readonly PlacedNode[], frame: { width: number; height: number }): number {
  let min = Number.POSITIVE_INFINITY;
  for (let i = 0; i <= SAMPLES; i++) {
    const s = quad(a, c, b, i / SAMPLES);
    min = Math.min(min, s.x - 2, frame.width - 2 - s.x, s.y - 2, frame.height - 2 - s.y);
    for (const q of others) min = Math.min(min, Math.hypot(s.x - q.x, s.y - q.y) - q.r - CLEAR);
  }
  return min;
}

/** Path data for one relation line from disc a to disc b, bent around `others`, starting from `bias` units of bow. */
export function routeCurve(
  a: PlacedNode,
  b: PlacedNode,
  others: readonly PlacedNode[],
  frame: { width: number; height: number },
  bias = 0,
): string {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy) || 1;
  // Unit normal, turned the same way for every pair so the choice of side is stable.
  const nx = -dy / len;
  const ny = dx / len;
  const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  let best: { p1: Pt; c: Pt; p2: Pt } | null = null;
  let bestScore = Number.NEGATIVE_INFINITY;
  for (const bow of BOWS) {
    const off = bow + bias;
    // A quadratic curve peaks at half its control point's offset.
    const c = { x: mid.x + nx * off * 2, y: mid.y + ny * off * 2 };
    const p1 = toward(a, c, a.r + END_PAD, b);
    const p2 = toward(b, c, b.r + END_PAD, a);
    const score = clearance(p1, c, p2, others, frame);
    if (score > bestScore) {
      bestScore = score;
      best = { p1, c, p2 };
    }
    if (score >= 0) break;
  }
  const { p1, c, p2 } = best!;
  return `M${round(p1.x)} ${round(p1.y)}Q${round(c.x)} ${round(c.y)} ${round(p2.x)} ${round(p2.y)}`;
}

/** Routed paths for the relation lines of the active bubble; a pair with several relations gets one bow each. */
export function routeEdges(
  edges: readonly UniverseRelation[],
  nodes: Readonly<Record<string, PlacedNode>>,
  frame: { width: number; height: number },
): RoutedEdge[] {
  const pairKey = (r: UniverseRelation) => [r.from, r.to].sort().join('|');
  const byPair = new Map<string, UniverseRelation[]>();
  for (const r of edges) {
    const k = pairKey(r);
    byPair.set(k, [...(byPair.get(k) ?? []), r]);
  }
  const out: RoutedEdge[] = [];
  for (const r of edges) {
    const a = nodes[r.from];
    const b = nodes[r.to];
    if (!a || !b) continue;
    const pair = byPair.get(pairKey(r))!;
    const i = pair.indexOf(r);
    // Bows are measured from the pair's own direction (lower slug first), so both relations of a pair split cleanly.
    const flip = [r.from, r.to].sort()[0] !== r.from ? -1 : 1;
    const bias = pair.length > 1 ? flip * PAIR_BOW * (i - (pair.length - 1) / 2) * 2 : 0;
    const others = Object.entries(nodes)
      .filter(([slug]) => slug !== r.from && slug !== r.to)
      .map(([, n]) => n);
    out.push({ relation: r, d: routeCurve(a, b, others, frame, bias) });
  }
  return out;
}
