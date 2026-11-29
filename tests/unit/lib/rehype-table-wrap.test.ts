import { describe, expect, it } from 'vitest';
import rehypeTableWrap from '../../../src/lib/rehype-table-wrap';
import { overflows, revealDelta } from '../../../src/lib/table-regions';

const el = (tagName: string, children: unknown[] = [], properties: Record<string, unknown> = {}) => ({ type: 'element', tagName, properties, children });
const table = () => el('table', [el('tr', [el('td', [{ type: 'text', value: 'x' }])])]);

describe('rehype-table-wrap', () => {
  it('wraps a bare table in a focusable scroll region', () => {
    const tree = { type: 'root', children: [table()] };
    rehypeTableWrap()(tree as never);
    const wrap = tree.children[0] as ReturnType<typeof el>;
    expect(wrap.tagName).toBe('div');
    expect(wrap.properties).toMatchObject({ className: ['table-wrap'], role: 'region', tabIndex: 0 });
    expect((wrap.children[0] as ReturnType<typeof el>).tagName).toBe('table');
  });
  it('leaves a table that already sits in a wrapper alone', () => {
    const tree = { type: 'root', children: [el('div', [table()], { className: ['table-wrap', 'field-table'] })] };
    rehypeTableWrap()(tree as never);
    expect(JSON.stringify(tree).match(/table-wrap/g)).toHaveLength(1);
  });
  it('reaches tables inside MDX JSX blocks such as <Mode spec>', () => {
    const tree = { type: 'root', children: [{ type: 'mdxJsxFlowElement', name: 'Mode', attributes: [], children: [el('p'), table()] }] };
    rehypeTableWrap()(tree as never);
    const block = tree.children[0] as { children: ReturnType<typeof el>[] };
    expect(block.children[1]!.tagName).toBe('div');
    expect(block.children[1]!.properties.className).toEqual(['table-wrap']);
  });
});


describe('rehype-table-wrap names', () => {
  const text = (value: string) => ({ type: 'text', value });
  const heading = (tag: string, value: string) => el(tag, [text(value)]);
  type Node = ReturnType<typeof el>;
  const wraps = (tree: { children: unknown[] }) => (tree.children as Node[]).filter((n) => n.tagName === 'div');

  it('names a table after the nearest heading before it, with a hidden caption, and keeps names unique', () => {
    const tree = { type: 'root', children: [heading('h2', 'Fees'), table(), heading('h3', 'Limits'), table(), table(), heading('h2', 'Fees'), table()] };
    rehypeTableWrap()(tree as never);
    const w = wraps(tree);
    expect(w.map((n) => n.properties.ariaLabel)).toEqual(['Fees', 'Limits', 'Limits (table 2)', 'Fees (table 2)']);
    const cap = (w[1]!.children[0] as Node).children[0] as Node;
    expect(cap.tagName).toBe('caption');
    expect(cap.properties.className).toEqual(['sr-only']);
    expect(JSON.stringify(cap.children)).toContain('Limits');
  });

  it('uses the caption a table already has, and falls back to a plain name', () => {
    const captioned = el('table', [el('caption', [text('Wire format by version')]), el('tr')]);
    const tree = { type: 'root', children: [captioned, table()] };
    rehypeTableWrap()(tree as never);
    const w = wraps(tree);
    expect(w.map((n) => n.properties.ariaLabel)).toEqual(['Wire format by version', 'Table']);
    // The existing caption is not doubled.
    expect(((w[0]!.children[0] as Node).children as Node[]).filter((c) => c.tagName === 'caption')).toHaveLength(1);
  });
});

describe('table regions', () => {
  it('count as overflowing only when the content is wider than the box', () => {
    expect(overflows({ scrollWidth: 900, clientWidth: 700 })).toBe(true);
    expect(overflows({ scrollWidth: 701, clientWidth: 700 })).toBe(false);
    expect(overflows({ scrollWidth: 0, clientWidth: 0 })).toBe(false);
  });

  it('bring a focused box whole into view, clear of a sticky first column', () => {
    // The view starts past a 152 px name column at 168 px and ends at the frame's edge, 374 px.
    const view = { start: 168, end: 374 };
    expect(revealDelta({ left: 200, right: 241 }, view)).toBe(0);
    // Cut at the right edge (1 px showing): scroll forward until its right edge meets the view's end.
    expect(revealDelta({ left: 373, right: 414 }, view)).toBe(40);
    // Under the sticky column: scroll back until it starts where the view starts.
    expect(revealDelta({ left: 74, right: 115 }, view)).toBe(-94);
    // Wider than the view: its start lines up with the view's start, never past it.
    expect(revealDelta({ left: 250, right: 600 }, view)).toBe(82);
  });
});
