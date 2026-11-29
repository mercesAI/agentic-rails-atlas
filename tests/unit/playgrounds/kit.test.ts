import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { faultIcon } from '../../../src/components/playground/icons';
import type { LeadItem } from '../../../src/components/playground/lead';
import { RESERVE, RESERVE_AT, reserveVars } from '../../../src/components/playground/reserve';

const DIR = join('src', 'playgrounds');
const slugs = readdirSync(DIR, { withFileTypes: true })
  .filter((d) => d.isDirectory() && existsSync(join(DIR, d.name, 'Playground.tsx')))
  .map((d) => d.name);

describe('playground kit', () => {
  it('finds the playgrounds', () => {
    expect(slugs.length).toBeGreaterThan(0);
  });

  it('reserves a height for every playground before it mounts, so the page below does not move', () => {
    for (const slug of slugs) {
      const r = RESERVE[slug];
      expect(r, slug).toBeDefined();
      // One height (rem) per measured frame width, each more than a screen line of controls.
      expect(r!.narrow, slug).toHaveLength(RESERVE_AT.narrow.length);
      expect(r!.wide, slug).toHaveLength(RESERVE_AT.wide.length);
      for (const h of [...r!.narrow, ...r!.wide]) expect(h, slug).toBeGreaterThan(12);
    }
    expect(Object.keys(RESERVE).sort()).toEqual([...slugs].sort());
  });

  it('draws the reserve between measured widths as straight lines, in bands that start where kit.css starts them', () => {
    const vars = reserveVars({ narrow: [100, 80, 70, 60, 50, 40, 40], wide: [90, 80, 70, 60] });
    // At a measured width a line gives that width's height; the last band of each layout holds or runs on.
    expect(vars['--pg-rn0']).toBe('calc(100rem + -8 * (100cqw - 18rem))');
    expect(vars['--pg-rn5']).toBe('40rem');
    expect(vars['--pg-rw3']).toBe('60rem');
    expect(Object.keys(vars)).toHaveLength(RESERVE_AT.narrow.length - 1 + RESERVE_AT.wide.length);
    const css = readFileSync(join('src', 'components', 'playground', 'kit.css'), 'utf8');
    const bands = [...css.matchAll(/@container pg \(min-width: ([\d.]+)rem\) \{ \.pg__body\[aria-busy='true'\] \{ min-height: var\((--pg-r[nw]\d)/g)].map((m) => [Number(m[1]), m[2]]);
    const expected = [
      ...RESERVE_AT.narrow.slice(1, -1).map((w, i) => [w, `--pg-rn${i + 1}`]),
      [45, '--pg-rw0'],
      ...RESERVE_AT.wide.slice(1).map((w, i) => [w, `--pg-rw${i + 1}`]),
    ];
    expect(bands).toEqual(expected);
  });

  it('gives every playground a lead line of counts taken from its data', async () => {
    for (const slug of slugs) {
      const mod = (await import(`../../../src/playgrounds/${slug}/summary.ts`)) as { LEAD: LeadItem[] };
      expect(mod.LEAD.length, slug).toBeGreaterThan(0);
      for (const item of mod.LEAD) {
        expect(Number.isInteger(item.n) && item.n > 0, `${slug}: ${item.many}`).toBe(true);
        expect(item.one.length > 0 && item.many.length > 0, slug).toBe(true);
        expect(item.many, slug).not.toMatch(/[\u2013\u2014]/);
      }
    }
  });

  it('picks a failure icon from the words in an id', () => {
    expect(faultIcon('none')).toBe('shield');
    expect(faultIcon('expired-window')).toBe('clock');
    expect(faultIcon('replayed-nonce')).toBe('repeat');
    expect(faultIcon('unregistered-key')).toBe('key');
    expect(faultIcon('facilitator-down')).toBe('plug');
    expect(faultIcon('something-else')).toBe('bolt');
  });
});
