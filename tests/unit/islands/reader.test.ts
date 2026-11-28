import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { WIDE_BLOCKS, headingText, loadPageSources } from '@/components/protocol/lib/reader';
import { WIDE_BLOCKS as SHARED_WIDE_BLOCKS, WIDE_CLASSES } from '@/components/protocol/lib/wide-blocks';

const split = (list: string) =>
  list
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
    .sort();

describe('wide blocks', () => {
  it('the page script, the build step and protocol.css name the same wide blocks', () => {
    const css = readFileSync(join(process.cwd(), 'src/components/protocol/protocol.css'), 'utf8');
    const lists = [...css.matchAll(/:(?:is|not)\((\[data-wide\][^)]*)\)/g)].map((m) => split(m[1] ?? ''));
    expect(lists.length).toBeGreaterThan(0);
    for (const list of lists) expect(list).toEqual(split(WIDE_BLOCKS));
    // The hook itself is part of the list, and the build step reads the same list.
    expect(split(WIDE_BLOCKS)).toContain('[data-wide]');
    expect(WIDE_BLOCKS).toBe(SHARED_WIDE_BLOCKS);
    expect(split(WIDE_BLOCKS)).toEqual(split(['[data-wide]', ...WIDE_CLASSES.map((c) => `.${c}`)].join(',')));
  });

  it('protocol.css widens marked wrappers without :has(), so changes deep in a section stay cheap', () => {
    const css = readFileSync(join(process.cwd(), 'src/components/protocol/protocol.css'), 'utf8');
    expect(css).toContain('[data-wide-path] { max-width: none; }');
    expect(css.replace(/\/\*[\s\S]*?\*\//g, '')).not.toMatch(/\.psec[^{]*:has\(/);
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

  it('reads number and title from the page\'s own source list first, without the payload', async () => {
    const li = (n: number, title: string) => ({
      id: `src-${n}`,
      dataset: { sourceId: `src-${n}` },
      querySelector: (sel: string) => (sel === '.source-list__title' ? { textContent: ` ${title} `, href: `https://example.org/${n}` } : null),
    });
    const listed = {
      querySelectorAll: () => [li(1, 'First'), li(2, 'Second  title')],
      getElementById: () => {
        throw new Error('the payload is not read when the list is there');
      },
    } as unknown as Document;
    const map = await loadPageSources(listed);
    expect([...map.values()]).toEqual([
      { n: 1, title: 'First' },
      { n: 2, title: 'Second title' },
    ]);
  });

  it('fetches the payload file the build moved it to', async () => {
    const calls: string[] = [];
    const moved = { getElementById: () => ({ textContent: '', dataset: { src: '/data/citations.abc.json' } }) } as unknown as Document;
    const realFetch = globalThis.fetch;
    globalThis.fetch = (async (url: string) => {
      calls.push(url);
      return { ok: true, json: async () => ({ sources: [{ n: 3, id: 'src-c', title: 'Third' }], claims: [] }) };
    }) as unknown as typeof fetch;
    try {
      const map = await loadPageSources(moved);
      expect(map.get(3)).toEqual({ n: 3, title: 'Third' });
      expect(calls).toEqual(['/data/citations.abc.json']);
    } finally {
      globalThis.fetch = realFetch;
    }
  });

  it('returns an empty map when the payload is missing or unreadable', async () => {
    expect((await loadPageSources(doc(null))).size).toBe(0);
    expect((await loadPageSources(doc('{not json'))).size).toBe(0);
    expect((await loadPageSources(doc('{"sources": 3}'))).size).toBe(0);
  });
});

describe('headingText', () => {
  // A minimal stand-in for DOM nodes: text nodes and elements with a class, enough for the walk.
  type FakeNode = { nodeType: number; textContent?: string; childNodes: FakeNode[]; matches?: (sel: string) => boolean };
  const t = (text: string): FakeNode => ({ nodeType: 3, textContent: text, childNodes: [] });
  const el = (cls: string, ...childNodes: FakeNode[]): FakeNode => ({
    nodeType: 1,
    childNodes,
    matches: (sel: string) => sel.split(',').some((s) => s.trim() === `.${cls}`),
  });
  const h = (...childNodes: FakeNode[]) => el('heading', ...childNodes) as unknown as Element;

  it('keeps the visible title and drops counts and screen-reader words', () => {
    const heading = h(t('Directly about this protocol'), el('list-count', el('sr-only', t(', ')), t('25'), el('sr-only', t(' papers'))));
    expect(headingText(heading)).toBe('Directly about this protocol');
  });

  it('reads text inside wrappers, such as a heading link or the section coordinate', () => {
    expect(headingText(h(el('psec__coord', t('A'), el('psec__stop', t('.'))), t(' TL;DR and key facts')))).toBe('A. TL;DR and key facts');
    expect(headingText(h(el('anchor', t('Payment flow'))))).toBe('Payment flow');
  });
});
