import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseFrontmatter } from '@astrojs/markdown-remark';
import { describe, expect, it } from 'vitest';
import {
  assignLanes,
  bodyWidth,
  CAPTION_CANVAS,
  captionBox,
  captionMetrics,
  computeLayout,
  layerRowY,
  quarterTicks,
  railsX,
  railsY,
  twoLines,
  wrapLines,
} from '../../../src/components/universe/lib/layouts';
import { relax } from '../../../src/components/universe/lib/relax';
import { LAYOUT_MODES, type LayoutMode, type LayoutResult, type UniverseProtocol } from '../../../src/components/universe/lib/types';
import { PROTOCOLS } from './fixtures';

/** The protocols as the home page hands them to the chart: the fields the layouts read, from the content files. */
function siteProtocols(): UniverseProtocol[] {
  const dir = join(process.cwd(), 'src/content/protocols');
  return readdirSync(dir).map((slug) => {
    const fm = parseFrontmatter(readFileSync(join(dir, slug, 'index.mdx'), 'utf8')).frontmatter as Record<string, unknown>;
    const date = fm.firstAnnounced instanceof Date ? fm.firstAnnounced.toISOString().slice(0, 10) : String(fm.firstAnnounced);
    return {
      ...(fm as unknown as UniverseProtocol),
      intro: '',
      stewards: [],
      firstAnnounced: date,
      latestVersion: { label: '', date: '' },
      composesWith: [],
    };
  });
}

/**
 * The chart's canvas width in CSS pixels at common window sizes, measured in the browser: the canvas is capped by the
 * window's height as well as its width, and from 1360 px the details panel takes a column beside it.
 */
const WINDOWS: Record<string, number> = {
  '1024x768': 886.7,
  '1024x900': 904,
  '1280x720': 793.3,
  '1280x800': 926.7,
  '1280x900': 1093.3,
  '1440x900': 980,
  '1920x1080': 1046.3,
  '2560x1440': 1112.5,
};

/** A guide label's box in frame units on a canvas of `canvasPx` (SVG text keeps its pixel size at every scale). */
function labelBox(g: LayoutResult['guides']['labels'][number], canvasPx: number) {
  const unit = 1200 / canvasPx;
  const mono = g.kind === 'family' || g.kind === 'tick';
  const font = g.kind === 'row' || g.kind === 'axis' ? 14 : 12;
  const two = Boolean(g.lines) && canvasPx <= 860;
  const texts = two ? g.lines! : [g.text];
  const width = Math.max(...texts.map((t) => (mono ? t.length * (g.kind === 'family' ? 0.68 : 0.6) * font : bodyWidth(t, font)))) * unit;
  const x0 = g.anchor === 'middle' ? g.x - width / 2 : g.anchor === 'end' ? g.x - width : g.x;
  return { x0, x1: x0 + width, y0: g.y - (two ? 1.2 : 0.75) * font * unit, y1: g.y + (two ? 0.95 : 0.25) * font * unit };
}

/** Where a caption's knockout patch meets another disc, another caption or a guide label, or leaves the frame. */
function captionHits(l: LayoutResult, protocols: readonly UniverseProtocol[], canvasPx: number): string[] {
  const hits: string[] = [];
  const caps = protocols.map((p) => {
    const n = l.nodes[p.slug]!;
    const b = captionBox(p, n.r, l.mode, canvasPx, 0);
    return { slug: p.slug, x0: n.x + b.x0, x1: n.x + b.x1, y0: n.y + b.y0, y1: n.y + b.y1 };
  });
  const meet = (a: { x0: number; x1: number; y0: number; y1: number }, b: typeof a) =>
    Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0) > 0 && Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0) > 0;
  for (const c of caps) {
    for (const [slug, d] of Object.entries(l.nodes)) {
      if (slug === c.slug) continue;
      const nx = Math.min(c.x1, Math.max(c.x0, d.x));
      const ny = Math.min(c.y1, Math.max(c.y0, d.y));
      if (Math.hypot(d.x - nx, d.y - ny) < d.r) hits.push(`${c.slug} caption meets the ${slug} disc`);
    }
    for (const o of caps) if (o.slug > c.slug && meet(c, o)) hits.push(`${c.slug} and ${o.slug} captions meet`);
    for (const g of l.guides.labels) if (meet(c, labelBox(g, canvasPx))) hits.push(`${c.slug} caption meets the label "${g.text}"`);
    if (c.x0 < 0 || c.x1 > l.width || c.y1 > l.height) hits.push(`${c.slug} caption leaves the frame`);
  }
  return hits;
}

function overlaps(l: LayoutResult): string[] {
  const ids = Object.keys(l.nodes);
  const bad: string[] = [];
  for (let i = 0; i < ids.length; i++) {
    for (let j = i + 1; j < ids.length; j++) {
      const a = l.nodes[ids[i]!]!;
      const b = l.nodes[ids[j]!]!;
      if (Math.hypot(a.x - b.x, a.y - b.y) < a.r + b.r) bad.push(`${ids[i]}/${ids[j]}`);
    }
  }
  return bad;
}

describe('computeLayout', () => {
  for (const mode of LAYOUT_MODES) {
    it(`${mode}: places every protocol inside the frame without overlaps`, () => {
      const l = computeLayout(mode, PROTOCOLS);
      expect(Object.keys(l.nodes).sort()).toEqual(PROTOCOLS.map((p) => p.slug).sort());
      for (const n of Object.values(l.nodes)) {
        expect(n.x - n.r).toBeGreaterThanOrEqual(0);
        expect(n.x + n.r).toBeLessThanOrEqual(l.width);
        expect(n.y - n.r).toBeGreaterThanOrEqual(0);
        expect(n.y + n.r).toBeLessThanOrEqual(l.height);
      }
      expect(overlaps(l)).toEqual([]);
    });

    it(`${mode}: is deterministic`, () => {
      expect(computeLayout(mode, PROTOCOLS)).toEqual(computeLayout(mode, [...PROTOCOLS].reverse()));
    });

    it(`${mode}: works with any subset`, () => {
      for (const n of [0, 1, 3, 5]) {
        const l = computeLayout(mode, PROTOCOLS.slice(0, n));
        expect(Object.keys(l.nodes)).toHaveLength(n);
      }
    });
  }

  it('constellation keeps family members closer to each other than to other families', () => {
    const l = computeLayout('constellation', PROTOCOLS);
    const d = (a: string, b: string) => Math.hypot(l.nodes[a]!.x - l.nodes[b]!.x, l.nodes[a]!.y - l.nodes[b]!.y);
    expect(d('erc-8004', 'visa-tap')).toBeLessThan(d('erc-8004', 'ucp'));
    expect(d('openai-acp', 'ucp')).toBeLessThan(d('openai-acp', 'x402'));
    expect(l.compact).toBe(false);
  });

  it('layers puts each bubble in its primary row and spans its secondary rows', () => {
    const l = computeLayout('layers', PROTOCOLS);
    expect(l.nodes['ap2']!.y).toBe(layerRowY('intent-authorization'));
    expect(l.nodes['x402']!.y).toBe(layerRowY('settlement-rails'));
    const span = l.guides.spans.find((s) => s.slug === 'erc-8004')!;
    expect(span.marks).toEqual([layerRowY('discovery'), layerRowY('reputation-feedback')]);
    expect(span.y1).toBe(layerRowY('discovery'));
    expect(span.y2).toBe(layerRowY('reputation-feedback'));
    expect(l.guides.labels.filter((g) => g.kind === 'row')).toHaveLength(8);
    // One column per bubble, so spans never cross another bubble.
    const xs = Object.values(l.nodes).map((n) => n.x);
    expect(new Set(xs).size).toBe(xs.length);
  });

  it('rails map orders crypto-native left of card network and identity above settlement', () => {
    const l = computeLayout('rails', PROTOCOLS);
    expect(l.nodes['x402']!.x).toBeLessThan(l.nodes['visa-tap']!.x);
    expect(l.nodes['erc-8004']!.y).toBeLessThan(l.nodes['x402']!.y);
    expect(railsX(0)).toBeLessThan(railsX(1));
    expect(railsY('discovery')).toBe(railsY('identity-trust'));
    expect(railsY('reputation-feedback')).toBe(railsY('settlement-rails'));
  });

  it('constellation keeps every family label inside the frame, below the captions of a lower cluster', () => {
    const l = computeLayout('constellation', PROTOCOLS);
    for (const g of l.guides.labels.filter((x) => x.kind === 'family')) {
      expect(g.y).toBeGreaterThan(0);
      expect(g.y).toBeLessThanOrEqual(l.height - 8);
    }
  });

  it('row labels of Layers and the rails map carry a two-line form for narrow charts', () => {
    for (const mode of ['layers', 'rails'] as const) {
      const rows = computeLayout(mode, PROTOCOLS).guides.labels.filter((g) => g.kind === 'row');
      expect(rows.length).toBeGreaterThan(0);
      for (const g of rows) {
        if (!g.text.includes(' ')) continue;
        expect(g.lines).toBeDefined();
        expect(g.lines!.join(' ')).toBe(g.text);
      }
    }
  });

  it('timeline orders bubbles by first announcement', () => {
    const l = computeLayout('timeline', PROTOCOLS);
    const order = [...PROTOCOLS].sort((a, b) => a.firstAnnounced.localeCompare(b.firstAnnounced)).map((p) => p.slug);
    const xs = order.map((s) => l.nodes[s]!.x);
    expect(xs).toEqual([...xs].sort((a, b) => a - b));
    expect(order[0]).toBe('mastercard-agent-pay');
    expect(order.at(-1)).toBe('stripe-mpp');
    expect(l.guides.labels.some((g) => g.kind === 'tick' && g.text === '2025 Q3')).toBe(true);
  });
});

describe('captions on the wide chart', () => {
  const site = siteProtocols();

  it('the text model breaks the taglines where the browser does', () => {
    // Widths measured in the browser at 13 px: 161.3 px, 162.1 px and 180.8 px, set on one line.
    expect(bodyWidth('Agent checkout and orders', 13)).toBeGreaterThanOrEqual(161.3);
    expect(bodyWidth('Agent checkout and orders', 13)).toBeLessThan(163);
    expect(bodyWidth('HTTP Payment authentication', 13)).toBeGreaterThanOrEqual(180.8);
    const narrowest = captionMetrics(CAPTION_CANVAS.tagline).maxWidth;
    expect(wrapLines('Agent checkout and orders', narrowest, 13)).toHaveLength(1);
    expect(wrapLines('Signed purchase mandates', narrowest, 13)).toHaveLength(1);
    expect(wrapLines('HTTP Payment authentication', captionMetrics(WINDOWS['1440x900']!).maxWidth, 13)).toHaveLength(2);
    expect(wrapLines('HTTP Payment authentication', captionMetrics(WINDOWS['1920x1080']!).maxWidth, 13)).toHaveLength(1);
  });

  it('a caption box grows with its wrapped lines and shrinks in frame units on a wider canvas', () => {
    const mpp = site.find((p) => p.slug === 'stripe-mpp')!;
    const x402 = site.find((p) => p.slug === 'x402')!;
    const two = captionBox(mpp, 60, 'constellation', WINDOWS['1440x900']!);
    const one = captionBox(x402, 60, 'constellation', WINDOWS['1440x900']!);
    expect(two.y1 - two.y0).toBeGreaterThan(one.y1 - one.y0);
    const wide = captionBox(mpp, 60, 'constellation', WINDOWS['1920x1080']!);
    expect(wide.y1 - wide.y0).toBeLessThan(two.y1 - two.y0);
    // Taglines step aside up to 900 px of canvas: the status line alone.
    const compact = captionBox(mpp, 60, 'constellation', 900);
    expect(compact.y1 - compact.y0).toBeLessThan(one.y1 - one.y0);
  });

  for (const mode of LAYOUT_MODES) {
    for (const [name, canvas] of Object.entries(WINDOWS)) {
      it(`${mode} at ${name} (a ${canvas} px canvas): no caption meets another disc, caption or label`, () => {
        expect(captionHits(computeLayout(mode, site), site, canvas)).toEqual([]);
      });
    }
  }

  it('constellation: every caption stays clear from the narrowest wide chart to the widest canvas', () => {
    const l = computeLayout('constellation', site);
    const bad: string[] = [];
    for (let c = CAPTION_CANVAS.compact; c <= 1400; c += 1) bad.push(...captionHits(l, site, c).map((h) => `${c}: ${h}`));
    expect(bad).toEqual([]);
  });

  for (const mode of ['layers', 'rails', 'timeline'] as const satisfies readonly LayoutMode[]) {
    it(`${mode}: every caption stays clear from 800 px of canvas up`, () => {
      const l = computeLayout(mode, site);
      const bad: string[] = [];
      for (let c = 800; c <= 1400; c += 1) bad.push(...captionHits(l, site, c).map((h) => `${c}: ${h}`));
      expect(bad).toEqual([]);
    });
  }

  it('constellation keeps the fixture protocols clear too, so the rule does not hang on today\'s taglines', () => {
    const l = computeLayout('constellation', PROTOCOLS);
    for (const c of [CAPTION_CANVAS.compact, CAPTION_CANVAS.tagline, ...Object.values(WINDOWS)]) expect(captionHits(l, PROTOCOLS, c)).toEqual([]);
  });
});

describe('relax with caption boxes', () => {
  const box = { x0: -80, x1: 80, y0: 30, y1: 90 };

  it('pushes a box clear of another disc and of the other boxes of the same form', () => {
    const out = relax(
      [
        { id: 'a', tx: 0, ty: 0, cr: 30, r: 25, boxes: [box] },
        { id: 'b', tx: 60, ty: 70, cr: 30, r: 25, boxes: [box] },
      ],
      { strengthX: 0.1, strengthY: 0.1, ticks: 120 },
    );
    const a = out['a']!;
    const b = out['b']!;
    // b's disc keeps out of a's box, and the two boxes do not overlap.
    const nx = Math.min(a.x + box.x1, Math.max(a.x + box.x0, b.x));
    const ny = Math.min(a.y + box.y1, Math.max(a.y + box.y0, b.y));
    expect(Math.hypot(b.x - nx, b.y - ny)).toBeGreaterThanOrEqual(25 - 0.2);
    const ox = Math.min(a.x, b.x) + box.x1 - (Math.max(a.x, b.x) + box.x0);
    const oy = Math.min(a.y, b.y) + box.y1 - (Math.max(a.y, b.y) + box.y0);
    expect(ox <= 0.2 || oy <= 0.2).toBe(true);
  });

  it('holds the boxes inside the bounds and changes nothing for nodes without boxes', () => {
    const out = relax([{ id: 'a', tx: 0, ty: 500, cr: 30, r: 25, boxes: [box] }], { bounds: { x0: 0, y0: 0, x1: 400, y1: 400 } });
    expect(out['a']!.x + box.x0).toBeGreaterThanOrEqual(-0.1);
    expect(out['a']!.y + box.y1).toBeLessThanOrEqual(400.1);
    const plain = [
      { id: 'a', tx: 0, ty: 0, cr: 30 },
      { id: 'b', tx: 10, ty: 0, cr: 30 },
    ];
    expect(relax(plain, { ticks: 50 })).toEqual(relax(plain.map((n) => ({ ...n, boxes: [] })), { ticks: 50 }));
  });
});

describe('twoLines', () => {
  it('breaks at the space that balances the two lines', () => {
    expect(twoLines('Intent and authorization')).toEqual(['Intent and', 'authorization']);
    expect(twoLines('Post-purchase and disputes')).toEqual(['Post-purchase', 'and disputes']);
    expect(twoLines('Settlement rails')).toEqual(['Settlement', 'rails']);
  });
  it('leaves a single word alone', () => {
    expect(twoLines('Discovery')).toBeUndefined();
  });
});

describe('timeline helpers', () => {
  it('assignLanes reuses a lane once there is room', () => {
    expect(assignLanes([0, 10, 200, 210], 100, 3)).toEqual([0, 1, 0, 1]);
  });
  it('assignLanes falls back to the lane used longest ago', () => {
    expect(assignLanes([0, 10, 20], 100, 2)).toEqual([0, 1, 0]);
  });
  it('quarterTicks lists quarter starts inside the range', () => {
    const t = quarterTicks(new Date('2025-02-10T00:00:00Z'), new Date('2025-10-01T00:00:00Z'));
    expect(t.map((x) => x.label)).toEqual(['2025 Q2', '2025 Q3', '2025 Q4']);
  });
});
