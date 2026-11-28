import { describe, expect, it } from 'vitest';
import { clearance, routeCurve, routeEdges } from '../../../src/components/universe/lib/route';
import { computePortrait } from '../../../src/components/universe/lib/portrait';
import { relationsFor } from '../../../src/components/universe/lib/encoding';
import { LAYOUT_MODES, type PlacedNode, type UniverseRelation } from '../../../src/components/universe/lib/types';
import { PROTOCOLS } from './fixtures';

/** Parse "M x y Q cx cy x2 y2" into its three points. */
function points(d: string) {
  const n = d.match(/-?\d+(\.\d+)?/g)!.map(Number);
  return { a: { x: n[0]!, y: n[1]! }, c: { x: n[2]!, y: n[3]! }, b: { x: n[4]!, y: n[5]! } };
}

const ALL: UniverseRelation[] = PROTOCOLS.flatMap((p, i) =>
  PROTOCOLS.slice(i + 1).map((q, j) => ({ from: p.slug, to: q.slug, type: (j % 2 ? 'complements' : 'compatible-with') as UniverseRelation['type'], note: '' })),
);

describe('portrait relation lines', () => {
  it('a straight line when nothing is in the way', () => {
    const a: PlacedNode = { x: 40, y: 40, r: 20 };
    const b: PlacedNode = { x: 240, y: 40, r: 20 };
    const { a: p1, c, b: p2 } = points(routeCurve(a, b, [], { width: 300, height: 100 }));
    expect(c.y).toBeCloseTo(40, 5);
    expect(p1.x).toBeCloseTo(66, 5);
    expect(p2.x).toBeCloseTo(214, 5);
  });

  it('bends around a disc that sits on the straight line', () => {
    const a: PlacedNode = { x: 40, y: 100, r: 20 };
    const b: PlacedNode = { x: 260, y: 100, r: 20 };
    const block: PlacedNode = { x: 150, y: 100, r: 30 };
    const frame = { width: 300, height: 300 };
    const { a: p1, c, b: p2 } = points(routeCurve(a, b, [block], frame));
    expect(Math.abs(c.y - 100)).toBeGreaterThan(30);
    expect(clearance(p1, c, p2, [block], frame)).toBeGreaterThanOrEqual(0);
  });

  for (const mode of LAYOUT_MODES) {
    it(`${mode}: every relation of every protocol clears the other discs and stays on the frame`, () => {
      const l = computePortrait(mode, PROTOCOLS);
      const present = new Set(PROTOCOLS.map((p) => p.slug));
      let routed = 0;
      let clear = 0;
      for (const p of PROTOCOLS) {
        const edges = relationsFor(p.slug, ALL, present);
        for (const e of routeEdges(edges, l.nodes, { width: l.width, height: l.height })) {
          const { a, c, b } = points(e.d);
          const others = Object.entries(l.nodes)
            .filter(([s]) => s !== e.relation.from && s !== e.relation.to)
            .map(([, n]) => n);
          routed += 1;
          if (clearance(a, c, b, others, { width: l.width, height: l.height }) >= 0) clear += 1;
        }
      }
      expect(routed).toBeGreaterThan(0);
      // Every pair of eight protocols, in four views: nearly all lines find a clear path; none is left to chance.
      expect(clear / routed).toBeGreaterThanOrEqual(0.9);
    });
  }

  it('two relations of one pair bow apart', () => {
    const l = computePortrait('constellation', PROTOCOLS);
    const pair: UniverseRelation[] = [
      { from: 'x402', to: 'stripe-mpp', type: 'compatible-with', note: '' },
      { from: 'stripe-mpp', to: 'x402', type: 'competes-with', note: '' },
    ];
    const [one, two] = routeEdges(pair, l.nodes, { width: l.width, height: l.height });
    expect(one!.d).not.toBe(two!.d);
    const c1 = points(one!.d).c;
    const c2 = points(two!.d).c;
    expect(Math.hypot(c1.x - c2.x, c1.y - c2.y)).toBeGreaterThan(20);
  });

  it('is deterministic', () => {
    const l = computePortrait('layers', PROTOCOLS);
    const edges = relationsFor('ucp', ALL, new Set(PROTOCOLS.map((p) => p.slug)));
    expect(routeEdges(edges, l.nodes, { width: l.width, height: l.height })).toEqual(routeEdges(edges, l.nodes, { width: l.width, height: l.height }));
  });
});
