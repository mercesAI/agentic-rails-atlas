/**
 * Layered layout for the StateMachineExplorer (no graph library).
 * Layer = shortest distance from an initial state (breadth first); states not
 * reachable from an initial state go after the deepest layer. Pure, unit tested.
 * Direction LR (the default) puts the layers in columns from left to right; TB puts them in rows from top to
 * bottom, each row centered, which suits a machine with many layers and few states per layer: it is narrower.
 */
import type { StateMachine } from '../../../lib/schemas';

export interface LaidOutNode {
  id: string;
  layer: number;
  row: number;
  x: number;
  y: number;
}

export interface LaidOutEdge {
  index: number;
  from: string;
  to: string;
  kind: 'forward' | 'back' | 'same-layer' | 'self';
  path: string;
  labelX: number;
  labelY: number;
}

export type LayoutDirection = 'LR' | 'TB';

export interface Layout {
  direction: LayoutDirection;
  nodes: LaidOutNode[];
  edges: LaidOutEdge[];
  width: number;
  height: number;
  nodeW: number;
  nodeH: number;
}

export interface LayoutOptions {
  direction?: LayoutDirection;
  nodeW?: number;
  nodeH?: number;
  colGap?: number;
  rowGap?: number;
  pad?: number;
}

/** Radius of the numbered dot on an edge; edges and dots stay inside the canvas. */
const LABEL_R = 9;

/**
 * Moves numbered dots that would overlap an earlier one (closer than two radii and a gap) along the axis `axisOf`
 * gives for the edge until they are clear, so parallel transitions and edges that meet at one point still show every
 * number. Edge paths stay as they are.
 */
export function separateLabels(edges: LaidOutEdge[], axisOf: (e: LaidOutEdge) => 'x' | 'y'): void {
  const min = LABEL_R * 2 + 3;
  const placed: LaidOutEdge[] = [];
  for (const e of edges) {
    if (!e.path) continue;
    for (let guard = 0; guard < 12 && placed.some((o) => Math.hypot(o.labelX - e.labelX, o.labelY - e.labelY) < min); guard++) {
      if (axisOf(e) === 'x') e.labelX += min;
      else e.labelY += min;
    }
    placed.push(e);
  }
}

export function computeLayers(machine: Pick<StateMachine, 'states' | 'transitions'>): Map<string, number> {
  const layers = new Map<string, number>();
  const out = new Map<string, string[]>();
  for (const t of machine.transitions) out.set(t.from, [...(out.get(t.from) ?? []), t.to]);
  const initials = machine.states.filter((s) => s.initial).map((s) => s.id);
  const start = initials.length ? initials : machine.states.slice(0, 1).map((s) => s.id);
  const queue = [...start];
  for (const id of start) layers.set(id, 0);
  while (queue.length) {
    const id = queue.shift() as string;
    const d = layers.get(id) ?? 0;
    for (const to of out.get(id) ?? []) {
      if (!layers.has(to)) {
        layers.set(to, d + 1);
        queue.push(to);
      }
    }
  }
  let max = Math.max(0, ...layers.values());
  for (const s of machine.states) {
    if (!layers.has(s.id)) layers.set(s.id, ++max);
  }
  return layers;
}

export function layoutStateMachine(
  machine: Pick<StateMachine, 'states' | 'transitions'>,
  opts: LayoutOptions = {},
): Layout {
  return opts.direction === 'TB' ? layoutTopToBottom(machine, opts) : layoutLeftToRight(machine, opts);
}

function layoutLeftToRight(machine: Pick<StateMachine, 'states' | 'transitions'>, opts: LayoutOptions): Layout {
  const nodeW = opts.nodeW ?? 160;
  const nodeH = opts.nodeH ?? 48;
  const colGap = opts.colGap ?? 80;
  const rowGap = opts.rowGap ?? 36;
  const pad = opts.pad ?? 28;
  const layers = computeLayers(machine);
  const rowsPerLayer = new Map<number, number>();
  const nodes: LaidOutNode[] = machine.states.map((s) => {
    const layer = layers.get(s.id) ?? 0;
    const row = rowsPerLayer.get(layer) ?? 0;
    rowsPerLayer.set(layer, row + 1);
    return { id: s.id, layer, row, x: pad + layer * (nodeW + colGap), y: pad + row * (nodeH + rowGap) };
  });
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const maxLayer = Math.max(0, ...nodes.map((n) => n.layer));
  const maxRows = Math.max(1, ...rowsPerLayer.values());
  const contentW = pad * 2 + (maxLayer + 1) * nodeW + maxLayer * colGap;
  const contentH = maxRows * nodeH + (maxRows - 1) * rowGap;
  const height = pad * 2 + contentH + 56;

  const edges: LaidOutEdge[] = machine.transitions.map((t, index) => {
    const a = byId.get(t.from);
    const b = byId.get(t.to);
    if (!a || !b) return { index, from: t.from, to: t.to, kind: 'forward', path: '', labelX: 0, labelY: 0 };
    const ay = a.y + nodeH / 2;
    const by = b.y + nodeH / 2;
    if (a.id === b.id) {
      const x = a.x + nodeW / 2;
      const y = a.y + nodeH;
      return {
        index,
        from: t.from,
        to: t.to,
        kind: 'self',
        path: `M ${x - 18} ${y} C ${x - 30} ${y + 34}, ${x + 30} ${y + 34}, ${x + 18} ${y}`,
        labelX: x,
        labelY: y + 30,
      };
    }
    if (b.layer > a.layer) {
      const x1 = a.x + nodeW;
      const x2 = b.x;
      const mx = (x1 + x2) / 2;
      return {
        index,
        from: t.from,
        to: t.to,
        kind: 'forward',
        path: `M ${x1} ${ay} C ${mx} ${ay}, ${mx} ${by}, ${x2} ${by}`,
        labelX: mx,
        labelY: (ay + by) / 2,
      };
    }
    if (b.layer === a.layer) {
      const x = a.x + nodeW;
      const bulge = x + 40;
      return {
        index,
        from: t.from,
        to: t.to,
        kind: 'same-layer',
        path: `M ${x} ${ay} C ${bulge} ${ay}, ${bulge} ${by}, ${x} ${by}`,
        labelX: bulge,
        labelY: (ay + by) / 2,
      };
    }
    // Back edge: loop under the drawing.
    const x1 = a.x + nodeW / 2;
    const x2 = b.x + nodeW / 2;
    const y1 = a.y + nodeH;
    const y2 = b.y + nodeH;
    const low = pad + contentH + 40 + (index % 3) * 6;
    return {
      index,
      from: t.from,
      to: t.to,
      kind: 'back',
      path: `M ${x1} ${y1} C ${x1} ${low}, ${x2} ${low}, ${x2} ${y2}`,
      labelX: (x1 + x2) / 2,
      labelY: low - 4,
    };
  });

  // Back edges loop under the drawing: their numbers spread sideways; the others down their column.
  separateLabels(edges, (e) => (e.kind === 'back' ? 'x' : 'y'));
  // Same-layer edges bulge past the last column and carry a label dot (radius 9); keep both inside the canvas.
  const width = Math.max(contentW, ...edges.map((e) => e.labelX + LABEL_R + 4));
  const fullHeight = Math.max(height, ...edges.map((e) => e.labelY + LABEL_R + 4));
  return { direction: 'LR', nodes, edges, width, height: fullHeight, nodeW, nodeH };
}

/**
 * Layers as rows from the top, each row centered on the widest one. Forward edges run down, same-layer edges bulge
 * under their row, back edges loop up along the right of the drawing (dashed in the explorer), self edges loop on
 * the right of their state.
 */
function layoutTopToBottom(machine: Pick<StateMachine, 'states' | 'transitions'>, opts: LayoutOptions): Layout {
  const nodeW = opts.nodeW ?? 160;
  const nodeH = opts.nodeH ?? 48;
  const colGap = opts.colGap ?? 40;
  const rowGap = opts.rowGap ?? 64;
  const pad = opts.pad ?? 28;
  const layers = computeLayers(machine);
  const inLayer = new Map<number, string[]>();
  for (const s of machine.states) {
    const layer = layers.get(s.id) ?? 0;
    inLayer.set(layer, [...(inLayer.get(layer) ?? []), s.id]);
  }
  const maxLayer = Math.max(0, ...inLayer.keys());
  const maxRows = Math.max(1, ...[...inLayer.values()].map((ids) => ids.length));
  const rowW = (count: number) => count * nodeW + (count - 1) * colGap;
  const contentW = rowW(maxRows);
  const nodes: LaidOutNode[] = machine.states.map((s) => {
    const layer = layers.get(s.id) ?? 0;
    const ids = inLayer.get(layer) ?? [s.id];
    const row = ids.indexOf(s.id);
    const offset = (contentW - rowW(ids.length)) / 2;
    return { id: s.id, layer, row, x: pad + offset + row * (nodeW + colGap), y: pad + layer * (nodeH + rowGap) };
  });
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const right = pad + contentW;
  const bottom = pad + (maxLayer + 1) * nodeH + maxLayer * rowGap;

  const edges: LaidOutEdge[] = machine.transitions.map((t, index) => {
    const a = byId.get(t.from);
    const b = byId.get(t.to);
    if (!a || !b) return { index, from: t.from, to: t.to, kind: 'forward', path: '', labelX: 0, labelY: 0 };
    if (a.id === b.id) {
      const x = a.x + nodeW;
      const y = a.y + nodeH / 2;
      return {
        index,
        from: t.from,
        to: t.to,
        kind: 'self',
        path: `M ${x} ${y - 14} C ${x + 36} ${y - 30}, ${x + 36} ${y + 30}, ${x} ${y + 14}`,
        labelX: x + 30,
        labelY: y,
      };
    }
    if (b.layer > a.layer) {
      const x1 = a.x + nodeW / 2;
      const y1 = a.y + nodeH;
      const x2 = b.x + nodeW / 2;
      const y2 = b.y;
      const my = (y1 + y2) / 2;
      return {
        index,
        from: t.from,
        to: t.to,
        kind: 'forward',
        path: `M ${x1} ${y1} C ${x1} ${my}, ${x2} ${my}, ${x2} ${y2}`,
        labelX: (x1 + x2) / 2,
        labelY: my,
      };
    }
    if (b.layer === a.layer) {
      const x1 = a.x + nodeW / 2;
      const x2 = b.x + nodeW / 2;
      const y = a.y + nodeH;
      const depth = y + 30;
      return {
        index,
        from: t.from,
        to: t.to,
        kind: 'same-layer',
        path: `M ${x1} ${y} C ${x1} ${depth}, ${x2} ${depth}, ${x2} ${y}`,
        labelX: (x1 + x2) / 2,
        labelY: y + 23,
      };
    }
    // Back edge: up along the right of the drawing, a little further out for each of three neighbours.
    const x1 = a.x + nodeW;
    const y1 = a.y + nodeH / 2;
    const x2 = b.x + nodeW;
    const y2 = b.y + nodeH / 2;
    const side = right + 26 + (index % 3) * 12;
    return {
      index,
      from: t.from,
      to: t.to,
      kind: 'back',
      path: `M ${x1} ${y1} C ${side} ${y1}, ${side} ${y2}, ${x2} ${y2}`,
      labelX: side - 6,
      labelY: (y1 + y2) / 2,
    };
  });

  // Back edges climb the right side: their numbers spread down it; the others along their row.
  separateLabels(edges, (e) => (e.kind === 'back' ? 'y' : 'x'));
  const width = Math.max(pad * 2 + contentW, ...edges.map((e) => e.labelX + LABEL_R + 6));
  const height = Math.max(bottom + pad, ...edges.map((e) => e.labelY + LABEL_R + 6)) + (edges.some((e) => e.kind === 'same-layer') ? 12 : 0);
  return { direction: 'TB', nodes, edges, width, height, nodeW, nodeH };
}

/** The layouts the explorer offers for a machine: left to right, and top to bottom when that is narrower (else null). */
export function explorerLayouts(
  machine: Pick<StateMachine, 'states' | 'transitions'>,
): { lr: Layout; tb: Layout | null } {
  const lr = layoutStateMachine(machine);
  const tb = layoutStateMachine(machine, { direction: 'TB' });
  return { lr, tb: tb.width < lr.width ? tb : null };
}
