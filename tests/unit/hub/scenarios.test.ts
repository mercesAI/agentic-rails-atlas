import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { stepStrip } from '../../../src/components/hub/lib/scenarios';
import { currentIndex } from '../../../src/pages/scenarios/_rail';

const family = (slug: string) => ({ x402: 'payment-execution', 'erc-8004': 'identity-trust' })[slug];

describe('scenario step strip', () => {
  it('keeps one segment per step in step order, tinted by the owner', () => {
    const strip = stepStrip(
      [
        { n: 3, protocol: 'x402' },
        { n: 1, protocol: 'erc-8004' },
        { n: 2, protocol: null },
        { n: 4, protocol: 'x402' },
      ],
      family,
    );
    expect(strip.steps.map((s) => s.n)).toEqual([1, 2, 3, 4]);
    expect(strip.steps.map((s) => s.family)).toEqual(['identity-trust', undefined, 'payment-execution', 'payment-execution']);
    expect(strip.owners).toEqual([
      { slug: 'erc-8004', count: 1 },
      { slug: 'x402', count: 2 },
    ]);
    expect(strip.unowned).toBe(1);
  });

  it('counts every step of every scenario flow once', () => {
    const scenarios = join(process.cwd(), 'src/content/scenarios');
    for (const file of readdirSync(scenarios).filter((f) => f.endsWith('.mdx'))) {
      const flowId = /^flow:\s*"?([^"\n]+)"?$/m.exec(readFileSync(join(scenarios, file), 'utf8'))?.[1];
      expect(flowId, file).toBeTruthy();
      const flow = JSON.parse(readFileSync(join(process.cwd(), 'src/content/flows', `${flowId}.json`), 'utf8')) as { steps: { n: number; protocol?: string }[] };
      const strip = stepStrip(flow.steps, family);
      expect(strip.steps.length, file).toBe(flow.steps.length);
      expect(strip.owners.reduce((n, o) => n + o.count, 0) + strip.unowned, file).toBe(flow.steps.length);
    }
  });
});

describe('scenario rail', () => {
  it('marks the last section whose heading has passed the line, none before the first', () => {
    expect(currentIndex([500, 1200, 2400], 300)).toBe(-1);
    expect(currentIndex([-800, 120, 900], 300)).toBe(1);
    expect(currentIndex([-3000, -1200, -40], 300)).toBe(2);
    expect(currentIndex([], 300)).toBe(-1);
  });
});
