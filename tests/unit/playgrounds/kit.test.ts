import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { faultIcon } from '../../../src/components/playground/icons';
import type { LeadItem } from '../../../src/components/playground/lead';
import { RESERVE } from '../../../src/components/playground/reserve';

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
      expect(r!.narrow, slug).toBeGreaterThan(200);
      expect(r!.wide, slug).toBeGreaterThan(200);
    }
    expect(Object.keys(RESERVE).sort()).toEqual([...slugs].sort());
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
