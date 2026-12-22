import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { SECTION_IDS } from '@/lib/schemas';
import { SECTION_GROUPS } from '@/components/protocol/section-groups';
import { groupByFamily, shortName, stackOrder } from '@/components/site/protocol-groups';
import { THEME_COLOR } from '@/lib/seo';

const css = readFileSync(join(process.cwd(), 'src', 'styles', 'tokens.css'), 'utf8');

/** Custom properties declared in the first rule block that follows `selector`. */
function block(selector: string): Record<string, string> {
  const start = css.indexOf(selector);
  expect(start, selector).toBeGreaterThan(-1);
  const open = css.indexOf('{', start);
  let depth = 0;
  let end = open;
  for (let i = open; i < css.length; i++) {
    if (css[i] === '{') depth += 1;
    if (css[i] === '}') depth -= 1;
    if (depth === 0) {
      end = i;
      break;
    }
  }
  const body = css.slice(open + 1, end);
  return Object.fromEntries([...body.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)].map((m) => [m[1]!, m[2]!.trim()]));
}

describe('tokens.css', () => {
  it('starts in light, gives dark a value for every light color, and never reads the system setting', () => {
    const light = block(':root {');
    const dark = block(":root[data-theme='dark']");
    expect(Object.keys(dark).length).toBeGreaterThan(40);
    for (const k of Object.keys(dark)) expect(light[k], k).toBeDefined();
    expect(css).not.toContain('prefers-color-scheme');
    expect(css).not.toContain("data-theme='light'");
  });

  it('draws control boundaries at 3:1 or more against every surface, in both themes', () => {
    const channel = (v: number) => {
      const s = v / 255;
      return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
    };
    const luminance = (hex: string) => {
      const n = hex.replace('#', '');
      const [r, g, b] = [0, 2, 4].map((i) => channel(parseInt(n.slice(i, i + 2), 16)));
      return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
    };
    const contrast = (a: string, b: string) => {
      const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
      return (hi! + 0.05) / (lo! + 0.05);
    };
    for (const theme of [block(':root {'), block(":root[data-theme='dark']")]) {
      for (const surface of ['--bg', '--bg-elevated', '--bg-sunken', '--surface', '--surface-hover']) {
        expect(contrast(theme['--control-border']!, theme[surface]!), surface).toBeGreaterThanOrEqual(3);
      }
    }
  });

  it('paints the browser bar with the page ground of each theme', () => {
    expect(THEME_COLOR.light).toBe(block(':root {')['--bg']);
    expect(THEME_COLOR.dark).toBe(block(":root[data-theme='dark']")['--bg']);
  });

  it('draws no star field in either theme', () => {
    expect(block(":root[data-theme='dark']")['--star-field']).toBe('none');
    expect(block(':root {')['--star-field']).toBe('none');
  });

  it('keeps corners square and the one shadow for floating layers', () => {
    const root = block(':root {');
    for (const r of ['--radius-sm', '--radius-md', '--radius-lg', '--radius-xl', '--radius-pill']) expect(root[r], r).toBe('0px');
    for (const e of ['--elev-1', '--elev-2']) expect(root[e], e).toBe('0 0 0 1px var(--border)');
    expect(root['--elev-3']).toContain('0 8px 24px');
    expect(block(":root[data-theme='dark']")['--elev-3']).toBe('0 0 0 1px var(--border-strong)');
  });

  it('has the type, space, radius and elevation scales', () => {
    const root = block(':root {');
    for (const t of ['--text-xs', '--text-sm', '--text-base', '--text-md', '--text-lg', '--text-xl', '--text-2xl', '--text-3xl', '--text-display']) expect(root[t], t).toBeDefined();
    for (let i = 1; i <= 12; i++) expect(root[`--space-${i}`], `--space-${i}`).toBeDefined();
    for (const r of ['--radius-sm', '--radius-md', '--radius-lg', '--radius-xl', '--radius-pill']) expect(root[r], r).toBeDefined();
    for (const e of ['--elev-1', '--elev-2', '--elev-3', '--ease-out', '--ease-enter']) expect(root[e], e).toBeDefined();
    expect(root['--text-xs']).toBe('0.8125rem');
  });
});

describe('section groups', () => {
  it('cover all twenty sections once, in order', () => {
    expect(SECTION_GROUPS.flatMap((g) => g.ids)).toEqual([...SECTION_IDS]);
    expect(SECTION_GROUPS.map((g) => g.label)).toEqual(['Understand', 'Evidence', 'Risk and controls', 'Market', 'Build', 'Check']);
  });
});

describe('protocol groups', () => {
  const p = (slug: string, family: 'identity-trust' | 'authorization-intent' | 'checkout-orders' | 'payment-execution', order: number) => ({ slug, family, order });
  const list = [p('x402', 'payment-execution', 2), p('erc-8004', 'identity-trust', 1), p('ap2', 'authorization-intent', 7), p('visa-tap', 'identity-trust', 3), p('ucp', 'checkout-orders', 5)];

  it('orders the eight by family in stack order, then by their order field', () => {
    expect(stackOrder(list).map((x) => x.slug)).toEqual(['erc-8004', 'visa-tap', 'ap2', 'ucp', 'x402']);
    expect(groupByFamily(list).map((g) => [g.index, g.items.length])).toEqual([[1, 2], [2, 1], [3, 1], [4, 1]]);
  });

  it('drops a trailing parenthetical from names', () => {
    expect(shortName('Stripe MPP (Machine Payments Protocol)')).toBe('Stripe MPP');
    expect(shortName('ERC-8004: Trustless Agents')).toBe('ERC-8004: Trustless Agents');
  });
});
