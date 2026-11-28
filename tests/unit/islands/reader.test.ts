import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { WIDE_BLOCKS, loadPageSources } from '@/components/protocol/lib/reader';

const split = (list: string) =>
  list
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
    .sort();

describe('wide blocks', () => {
  it('the page script and protocol.css name the same wide blocks', () => {
    const css = readFileSync(join(process.cwd(), 'src/components/protocol/protocol.css'), 'utf8');
    const lists = [...css.matchAll(/:is\((\[data-wide\][^)]*)\)/g)].map((m) => split(m[1] ?? ''));
    expect(lists.length).toBeGreaterThan(2);
    for (const list of lists) expect(list).toEqual(split(WIDE_BLOCKS));
    // The hook itself is part of the list.
    expect(split(WIDE_BLOCKS)).toContain('[data-wide]');
  });
});

describe('loadPageSources', () => {
  const doc = (text: string | null) => ({ getElementById: () => (text === null ? null : { textContent: text }) }) as unknown as Document;

  it('reads the numbered sources of the citation payload', async () => {
    const payload = JSON.stringify({
      sources: [
        { n: 1, id: 'src-a', title: 'First' },
        { n: 2, id: 'src-b', title: 'Second' },
        { id: 'src-c', title: 'No number' },
        { n: 4 },
      ],
      claims: [],
    });
    const map = await loadPageSources(doc(payload));
    expect([...map.keys()]).toEqual([1, 2]);
    expect(map.get(2)).toEqual({ n: 2, title: 'Second' });
  });

  it('returns an empty map when the payload is missing or unreadable', async () => {
    expect((await loadPageSources(doc(null))).size).toBe(0);
    expect((await loadPageSources(doc('{not json'))).size).toBe(0);
    expect((await loadPageSources(doc('{"sources": 3}'))).size).toBe(0);
  });
});
