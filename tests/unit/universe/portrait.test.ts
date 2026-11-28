import { describe, expect, it } from 'vitest';
import { FAMILIES, LAYERS } from '../../../src/lib/taxonomy';
import { RAILS_LAYERS } from '../../../src/components/universe/lib/layouts';
import {
  bandSlots,
  captionPx,
  computePortrait,
  isLongWord,
  layerColumns,
  PORTRAIT_MAX_PX,
  PORTRAIT_MIN_SCALE,
  PORTRAIT_SAT_PITCH,
  PORTRAIT_W,
  portraitOrbitLayout,
  portraitSatsPerLine,
  px,
  quarterRange,
  railsPortraitX,
  spreadRow,
  TIMELINE_P_X,
} from '../../../src/components/universe/lib/portrait';
import { LAYOUT_MODES, ORBIT_CATEGORIES, type LayoutMode, type LayoutResult, type UniverseOrbit } from '../../../src/components/universe/lib/types';
import { PROTOCOLS } from './fixtures';

/** The box a disc and its caption take, in frame units at the narrowest scale (the caption hangs under or beside it). */
function footprint(l: LayoutResult, slug: string) {
  const n = l.nodes[slug]!;
  const p = PROTOCOLS.find((q) => q.slug === slug)!;
  const cap = px(6 + captionPx(p, l.mode));
  if (l.mode === 'timeline') return { x0: n.x - n.r, x1: n.x + n.r + px(10 + 74), y0: n.y - Math.max(n.r, cap / 2), y1: n.y + Math.max(n.r, cap / 2) };
  const half = Math.max(n.r, px(l.mode === 'layers' || isLongWord(p.bubbleLabel) ? 66 : 48) / 2);
  return { x0: n.x - half, x1: n.x + half, y0: n.y - n.r, y1: n.y + n.r + cap };
}

function collisions(l: LayoutResult): string[] {
  const ids = Object.keys(l.nodes);
  const bad: string[] = [];
  for (let i = 0; i < ids.length; i++) {
    for (let j = i + 1; j < ids.length; j++) {
      const a = footprint(l, ids[i]!);
      const b = footprint(l, ids[j]!);
      if (Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0) > 0.5 && Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0) > 0.5) bad.push(`${ids[i]}/${ids[j]}`);
    }
  }
  return bad;
}

const ORBIT: UniverseOrbit[] = ORBIT_CATEGORIES.flatMap((c, ci) =>
  Array.from({ length: [7, 15, 2, 10, 12, 1][ci] ?? 3 }, (_, i) => ({
    slug: `${c}-${i}`,
    name: `${c} ${String(i).padStart(2, '0')}`,
    category: c,
    oneLiner: 'One line.',
    href: `/orbit/${c}-${i}/`,
    external: false,
  })),
);

describe('portrait layouts', () => {
  it('frame constants: the narrowest canvas is 272 px and a satellite pitch keeps 24 px targets there', () => {
    expect(PORTRAIT_W * PORTRAIT_MIN_SCALE).toBeLessThanOrEqual(272);
    expect(PORTRAIT_SAT_PITCH * PORTRAIT_MIN_SCALE).toBeGreaterThanOrEqual(24);
    expect(PORTRAIT_MAX_PX / PORTRAIT_W).toBeLessThan(1.5);
  });

  for (const mode of LAYOUT_MODES) {
    it(`${mode}: every protocol sits inside the frame, its caption too, and no two collide`, () => {
      const l = computePortrait(mode, PROTOCOLS);
      expect(l.width).toBe(PORTRAIT_W);
      expect(Object.keys(l.nodes).sort()).toEqual(PROTOCOLS.map((p) => p.slug).sort());
      for (const slug of Object.keys(l.nodes)) {
        const f = footprint(l, slug);
        expect(f.x0, slug).toBeGreaterThanOrEqual(0);
        expect(f.x1, slug).toBeLessThanOrEqual(l.width);
        expect(f.y0, slug).toBeGreaterThanOrEqual(0);
        expect(f.y1, slug).toBeLessThanOrEqual(l.height);
      }
      expect(collisions(l)).toEqual([]);
    });

    it(`${mode}: is deterministic and order-independent`, () => {
      expect(computePortrait(mode, PROTOCOLS)).toEqual(computePortrait(mode, [...PROTOCOLS].reverse()));
    });

    it(`${mode}: works with any subset`, () => {
      for (const n of [0, 1, 3, 5]) {
        const l = computePortrait(mode, PROTOCOLS.slice(0, n));
        expect(Object.keys(l.nodes)).toHaveLength(n);
        expect(l.height).toBeGreaterThan(0);
        expect(collisions(l)).toEqual([]);
      }
    });

    it(`${mode}: uses its own label kinds, never the wide chart's`, () => {
      const kinds = new Set(computePortrait(mode as LayoutMode, PROTOCOLS).guides.labels.map((g) => g.kind));
      for (const k of ['family', 'row', 'axis', 'tick', 'category', 'date'] as const) expect(kinds.has(k)).toBe(false);
    });
  }

  it('constellation: four family bands from identity on top to payment execution at the bottom, each holding its own', () => {
    const l = computePortrait('constellation', PROTOCOLS);
    const bands = l.guides.bands ?? [];
    expect(bands.map((b) => b.family)).toEqual([...FAMILIES]);
    for (let i = 1; i < bands.length; i++) expect(bands[i]!.y).toBeGreaterThan(bands[i - 1]!.y + bands[i - 1]!.h);
    for (const p of PROTOCOLS) {
      const band = bands.find((b) => b.family === p.family)!;
      const n = l.nodes[p.slug]!;
      expect(n.y - n.r).toBeGreaterThan(band.y);
      expect(n.y + n.r + px(6 + captionPx(p, 'constellation'))).toBeLessThanOrEqual(band.y + band.h);
    }
    const labels = l.guides.labels.filter((g) => g.kind === 'band');
    expect(labels.map((g) => g.family)).toEqual([...FAMILIES]);
    // Three discs zigzag, so a line between the outer two passes above the middle one.
    const pay = PROTOCOLS.filter((p) => p.family === 'payment-execution').map((p) => l.nodes[p.slug]!);
    expect(pay).toHaveLength(3);
    expect(pay[1]!.y - pay[1]!.r).toBeGreaterThan(Math.max(pay[0]!.y, pay[2]!.y) + 6);
  });

  it('constellation: discs leave room for a 14 px label in two lines at the narrowest scale', () => {
    const l = computePortrait('constellation', PROTOCOLS);
    for (const n of Object.values(l.nodes)) expect(n.r * 2 * PORTRAIT_MIN_SCALE).toBeGreaterThanOrEqual(56);
    expect(bandSlots(1)).toEqual([0.5]);
    expect(bandSlots(2)).toEqual([0.3, 0.7]);
  });

  it('layers: eight rows in stack order, each disc in its primary row, every secondary layer marked on its span', () => {
    const l = computePortrait('layers', PROTOCOLS);
    const labels = l.guides.labels.filter((g) => g.kind === 'layer');
    expect(labels).toHaveLength(LAYERS.length);
    for (let i = 1; i < labels.length; i++) expect(labels[i]!.y).toBeGreaterThan(labels[i - 1]!.y);
    for (const p of PROTOCOLS) {
      const n = l.nodes[p.slug]!;
      const row = LAYERS.indexOf(p.layerPrimary);
      expect(n.y).toBeGreaterThan(labels[row]!.y);
      if (row + 1 < labels.length) expect(n.y).toBeLessThan(labels[row + 1]!.y);
      const secondary = new Set(p.layersSecondary.filter((s) => s !== p.layerPrimary));
      const span = l.guides.spans.find((s) => s.slug === p.slug);
      expect(span?.marks.length ?? 0).toBe(secondary.size);
      if (span) expect(span.x).toBe(n.x);
    }
  });

  it('layers: discs that share a row are never in neighboring columns', () => {
    const cols = layerColumns(PROTOCOLS).map((p) => p.slug);
    expect(cols).toHaveLength(PROTOCOLS.length);
    for (const l of LAYERS) {
      const idx = PROTOCOLS.filter((p) => p.layerPrimary === l).map((p) => cols.indexOf(p.slug)).sort((a, b) => a - b);
      for (let i = 1; i < idx.length; i++) expect(idx[i]! - idx[i - 1]!).toBeGreaterThan(1);
    }
  });

  it('rails map: five rows from identity to settlement, crypto-native on the left and card network on the right', () => {
    const l = computePortrait('rails', PROTOCOLS);
    const rows = l.guides.labels.filter((g) => g.kind === 'layer');
    expect(rows).toHaveLength(RAILS_LAYERS.length);
    expect(l.guides.labels.filter((g) => g.kind === 'rail').map((g) => g.text)).toEqual(['Crypto-native', 'Rail-agnostic or multi-rail', 'Card network']);
    // Card-only Visa TAP sits right of crypto-first x402 and ERC-8004.
    expect(l.nodes['visa-tap']!.x).toBeGreaterThan(l.nodes['erc-8004']!.x);
    expect(l.nodes['visa-tap']!.x).toBeGreaterThan(l.nodes['x402']!.x);
    expect(railsPortraitX(0)).toBeLessThan(railsPortraitX(0.5));
    expect(railsPortraitX(1)).toBeLessThanOrEqual(PORTRAIT_W);
  });

  it('spreadRow keeps the gaps, keeps the mean where it can and stays in bounds', () => {
    const xs = spreadRow([{ id: 'a', x: 200, half: 30 }, { id: 'b', x: 200, half: 30 }], 0, 320, 8);
    expect(xs.b! - xs.a!).toBeCloseTo(68, 5);
    expect((xs.a! + xs.b!) / 2).toBeCloseTo(200, 5);
    const edge = spreadRow([{ id: 'a', x: 310, half: 30 }, { id: 'b', x: 315, half: 30 }], 0, 320, 8);
    expect(edge.b! + 30).toBeLessThanOrEqual(320);
    expect(edge.b! - edge.a!).toBeGreaterThanOrEqual(68 - 1e-9);
  });

  it('timeline: one spine, quarters in order, discs in date order from the top', () => {
    const l = computePortrait('timeline', PROTOCOLS);
    const byDate = [...PROTOCOLS].sort((a, b) => a.firstAnnounced.localeCompare(b.firstAnnounced));
    for (let i = 1; i < byDate.length; i++) expect(l.nodes[byDate[i]!.slug]!.y).toBeGreaterThan(l.nodes[byDate[i - 1]!.slug]!.y);
    for (const p of PROTOCOLS) expect(l.nodes[p.slug]!.x).toBe(TIMELINE_P_X);
    const quarters = l.guides.labels.filter((g) => g.kind === 'quarter').map((g) => g.text);
    expect(quarters).toEqual(quarterRange(byDate[0]!.firstAnnounced, byDate[byDate.length - 1]!.firstAnnounced).map((q) => q.label));
    expect(l.guides.vlines.filter((v) => v.spine)).toHaveLength(1);
    // Each disc sits under its own quarter's label.
    for (const p of PROTOCOLS) {
      const q = `${p.firstAnnounced.slice(0, 4)} Q${Math.floor((Number(p.firstAnnounced.slice(5, 7)) - 1) / 3) + 1}`;
      const label = l.guides.labels.find((g) => g.text === q)!;
      expect(l.nodes[p.slug]!.y).toBeGreaterThan(label.y);
    }
  });

  it('quarterRange names every quarter between two dates, empty ones included', () => {
    expect(quarterRange('2025-04-29', '2026-03-18').map((q) => q.label)).toEqual(['2025 Q2', '2025 Q3', '2025 Q4', '2026 Q1']);
    expect(quarterRange('2025-01-01', '2025-12-31')).toHaveLength(4);
    expect(quarterRange('2025-05-01', '2025-05-02')).toHaveLength(1);
  });
});

describe('portrait orbit', () => {
  it('one counted row per category, in category order, counts adding up to the satellites', () => {
    const o = portraitOrbitLayout(ORBIT, { width: PORTRAIT_W, height: 500 });
    expect(o.labels.every((g) => g.kind === 'group')).toBe(true);
    const counts = o.labels.map((g) => Number(/, (\d+)$/.exec(g.text)?.[1]));
    expect(counts.reduce((a, b) => a + b, 0)).toBe(ORBIT.length);
    expect(o.labels.map((g) => g.y)).toEqual([...o.labels.map((g) => g.y)].sort((a, b) => a - b));
    expect(Object.keys(o.nodes)).toHaveLength(ORBIT.length);
    expect(o.ring).toBeNull();
    expect(o.extraHeight).toBeGreaterThan(0);
  });

  it('satellites stay inside the frame, under their label, a full pitch apart', () => {
    const height = 500;
    const o = portraitOrbitLayout(ORBIT, { width: PORTRAIT_W, height });
    const nodes = Object.values(o.nodes);
    for (const n of nodes) {
      expect(n.x - n.r).toBeGreaterThanOrEqual(0);
      expect(n.x + n.r).toBeLessThanOrEqual(PORTRAIT_W);
      expect(n.y).toBeGreaterThan(height);
      expect(n.y).toBeLessThan(height + o.extraHeight);
    }
    for (let i = 0; i < nodes.length; i++) {
      for (let j = i + 1; j < nodes.length; j++) {
        expect(Math.hypot(nodes[i]!.x - nodes[j]!.x, nodes[i]!.y - nodes[j]!.y)).toBeGreaterThanOrEqual(PORTRAIT_SAT_PITCH - 1e-9);
      }
    }
    expect(portraitSatsPerLine()).toBeGreaterThanOrEqual(8);
  });

  it('no satellites, no room', () => {
    expect(portraitOrbitLayout([], { width: PORTRAIT_W, height: 300 }).extraHeight).toBe(0);
  });
});

describe('caption rules', () => {
  it('a one-word label of seven or more characters moves under its disc', () => {
    expect(isLongWord('ERC-8004')).toBe(true);
    expect(isLongWord('Agent Pay')).toBe(false);
    expect(isLongWord('x402')).toBe(false);
    expect(captionPx({ bubbleLabel: 'x402' }, 'constellation')).toBeLessThan(captionPx({ bubbleLabel: 'ERC-8004' }, 'constellation'));
    expect(captionPx({ bubbleLabel: 'x402' }, 'timeline')).toBeGreaterThan(captionPx({ bubbleLabel: 'x402' }, 'rails'));
    expect(captionPx({ bubbleLabel: 'x402' }, 'layers')).toBe(captionPx({ bubbleLabel: 'ERC-8004' }, 'layers'));
  });
});
