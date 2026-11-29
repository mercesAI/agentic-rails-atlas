/**
 * Deterministic collision relaxation with d3-force: nodes are pulled toward
 * their targets and pushed apart by radius. The simulation never runs on a
 * timer; it is ticked a fixed number of times so server and client agree.
 *
 * A node can also carry boxes hung off its center (the captions under a disc, one box per caption form). Once the
 * simulation has settled, a final pass nudges the nodes as little as it takes for each box to clear the other nodes'
 * discs and their boxes of the same form, with the bounds holding the boxes inside the frame. The simulation itself
 * runs as it would without boxes, so the arrangement stays the same wherever the captions already fit.
 */
import { forceCollide, forceManyBody, forceSimulation, forceX, forceY, type SimulationNodeDatum } from 'd3';

/** A rectangle as offsets from its node's center (y grows downward). */
export interface Box {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export interface RelaxInput {
  id: string;
  tx: number;
  ty: number;
  /** Collision radius (bubble radius plus room for the text under it). */
  cr: number;
  /** Radius of the drawn disc, which the other nodes' boxes keep clear of (defaults to cr). */
  r?: number;
  /**
   * Boxes hung off the node, one per caption form: the same index is the same form on every node, for example the
   * caption at the narrowest chart width with a tagline and at the narrowest without one.
   */
  boxes?: readonly Box[];
}

export interface RelaxOptions {
  strengthX?: number;
  strengthY?: number;
  charge?: number;
  ticks?: number;
  bounds?: { x0: number; y0: number; x1: number; y1: number };
}

interface SimNode extends SimulationNodeDatum {
  id: string;
  tx: number;
  ty: number;
  cr: number;
  r: number;
  boxes: readonly Box[];
}

/** Passes of box separation after the last tick, without the pull toward the targets. */
const SETTLE_PASSES = 400;

export function relax(input: readonly RelaxInput[], opts: RelaxOptions = {}): Record<string, { x: number; y: number }> {
  const { strengthX = 0.3, strengthY = 0.3, charge = 0, ticks = 300, bounds } = opts;
  const nodes: SimNode[] = input.map((n, i) => ({
    ...n,
    r: n.r ?? n.cr,
    boxes: n.boxes ?? [],
    // Tiny deterministic offset so coincident targets separate along a stable axis.
    x: n.tx + ((i % 3) - 1) * 0.5,
    y: n.ty + ((Math.floor(i / 3) % 3) - 1) * 0.5,
  }));
  const withBoxes = nodes.some((n) => n.boxes.length > 0);
  const sim = forceSimulation<SimNode>(nodes)
    .force('x', forceX<SimNode>((d) => d.tx).strength(strengthX))
    .force('y', forceY<SimNode>((d) => d.ty).strength(strengthY))
    .force('collide', forceCollide<SimNode>((d) => d.cr).iterations(3))
    .stop();
  if (charge !== 0) sim.force('charge', forceManyBody<SimNode>().strength(charge));
  for (let i = 0; i < ticks; i++) {
    sim.tick();
    if (bounds) clampToBounds(nodes, bounds, false);
  }
  if (withBoxes) {
    for (let i = 0; i < SETTLE_PASSES; i++) {
      const moved = separateBoxes(nodes) + separateDiscs(nodes);
      if (bounds) clampToBounds(nodes, bounds, true);
      if (moved < 1e-3) break;
    }
  }
  const out: Record<string, { x: number; y: number }> = {};
  for (const n of nodes) out[n.id] = { x: round(n.x ?? n.tx), y: round(n.y ?? n.ty) };
  return out;
}

/** Holds each collision circle inside the bounds, and with `boxes` each node's boxes too. */
function clampToBounds(nodes: SimNode[], b: NonNullable<RelaxOptions['bounds']>, boxes: boolean): void {
  for (const n of nodes) {
    let left = -n.cr;
    let right = n.cr;
    let bottom = n.cr;
    for (const box of boxes ? n.boxes : []) {
      left = Math.min(left, box.x0);
      right = Math.max(right, box.x1);
      bottom = Math.max(bottom, box.y1);
    }
    n.x = Math.min(b.x1 - right, Math.max(b.x0 - left, n.x ?? n.tx));
    n.y = Math.min(b.y1 - bottom, Math.max(b.y0 + n.cr, n.y ?? n.ty));
  }
}

/**
 * Length of a vector with a correctly rounded square root (Math.hypot is not required to be), so the server's layout
 * and the one the browser computes when the island wakes agree to the last digit.
 */
function length(dx: number, dy: number): number {
  return Math.sqrt(dx * dx + dy * dy);
}

/** Moves two nodes apart by `d` along the unit vector (ux, uy), half each; returns the distance moved. */
function push(a: SimNode, b: SimNode, ux: number, uy: number, d: number): number {
  a.x = (a.x ?? a.tx) - (ux * d) / 2;
  a.y = (a.y ?? a.ty) - (uy * d) / 2;
  b.x = (b.x ?? b.tx) + (ux * d) / 2;
  b.y = (b.y ?? b.ty) + (uy * d) / 2;
  return d;
}

/** Keeps the collision circles apart in the settle pass, where the d3 collide force no longer runs. */
function separateDiscs(nodes: SimNode[]): number {
  let moved = 0;
  for (let i = 0; i < nodes.length; i++) {
    for (let j = i + 1; j < nodes.length; j++) {
      const a = nodes[i]!;
      const b = nodes[j]!;
      const dx = (b.x ?? b.tx) - (a.x ?? a.tx);
      const dy = (b.y ?? b.ty) - (a.y ?? a.ty);
      const d = length(dx, dy);
      const min = a.cr + b.cr;
      if (d >= min) continue;
      moved += d > 1e-9 ? push(a, b, dx / d, dy / d, min - d) : push(a, b, 1, 0, min);
    }
  }
  return moved;
}

/** Pushes every box clear of the other nodes' discs and of their boxes of the same form; returns the distance moved. */
function separateBoxes(nodes: SimNode[]): number {
  let moved = 0;
  for (let i = 0; i < nodes.length; i++) {
    for (let j = 0; j < nodes.length; j++) {
      if (i === j) continue;
      const a = nodes[i]!;
      const b = nodes[j]!;
      for (const box of a.boxes) moved += boxFromDisc(a, box, b);
      if (j > i) {
        const forms = Math.min(a.boxes.length, b.boxes.length);
        for (let k = 0; k < forms; k++) moved += boxFromBox(a, a.boxes[k]!, b, b.boxes[k]!);
      }
    }
  }
  return moved;
}

/** Box of node a against the disc of node b. */
function boxFromDisc(a: SimNode, box: Box, b: SimNode): number {
  const ax = a.x ?? a.tx;
  const ay = a.y ?? a.ty;
  const bx = b.x ?? b.tx;
  const by = b.y ?? b.ty;
  const x0 = ax + box.x0;
  const x1 = ax + box.x1;
  const y0 = ay + box.y0;
  const y1 = ay + box.y1;
  const nx = Math.min(x1, Math.max(x0, bx));
  const ny = Math.min(y1, Math.max(y0, by));
  const dx = bx - nx;
  const dy = by - ny;
  const d = length(dx, dy);
  if (d >= b.r) return 0;
  if (d > 1e-9) return push(a, b, dx / d, dy / d, b.r - d);
  // The disc's center is inside the box: leave along the shortest way out.
  const exits = [
    { ux: -1, uy: 0, d: bx - x0 + b.r },
    { ux: 1, uy: 0, d: x1 - bx + b.r },
    { ux: 0, uy: -1, d: by - y0 + b.r },
    { ux: 0, uy: 1, d: y1 - by + b.r },
  ].sort((p, q) => p.d - q.d);
  const e = exits[0]!;
  return push(a, b, e.ux, e.uy, e.d);
}

/** Box of node a against the box of node b (one form). */
function boxFromBox(a: SimNode, ba: Box, b: SimNode, bb: Box): number {
  const ax = a.x ?? a.tx;
  const ay = a.y ?? a.ty;
  const bx = b.x ?? b.tx;
  const by = b.y ?? b.ty;
  const ox = Math.min(ax + ba.x1, bx + bb.x1) - Math.max(ax + ba.x0, bx + bb.x0);
  const oy = Math.min(ay + ba.y1, by + bb.y1) - Math.max(ay + ba.y0, by + bb.y0);
  if (ox <= 0 || oy <= 0) return 0;
  const ca = { x: ax + (ba.x0 + ba.x1) / 2, y: ay + (ba.y0 + ba.y1) / 2 };
  const cb = { x: bx + (bb.x0 + bb.x1) / 2, y: by + (bb.y0 + bb.y1) / 2 };
  if (ox < oy) return push(a, b, cb.x >= ca.x ? 1 : -1, 0, ox);
  return push(a, b, 0, cb.y >= ca.y ? 1 : -1, oy);
}

export function round(v: number): number {
  return Math.round(v * 10) / 10;
}
