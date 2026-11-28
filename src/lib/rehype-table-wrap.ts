/**
 * Rehype plugin: wraps every bare Markdown `<table>` in a labeled scroll region (`div.table-wrap`), so a wide table
 * scrolls inside its own box instead of widening the page and keyboard users can scroll it (WCAG 2.1.1).
 * The region is named after the table: its caption, or else the nearest heading before it (a visually hidden caption
 * then carries the same name, so the table itself is named too); a name used twice in a document gets " (table 2)".
 * The server renders the region as a tab stop, for readers without scripting; lib/table-regions.ts keeps the tab stop
 * only while the table is wider than its box. Tables already inside `.table-wrap` are left alone.
 */
interface HastNode {
  type: string;
  tagName?: string;
  value?: string;
  properties?: Record<string, unknown>;
  children?: HastNode[];
}

const HEADINGS = new Set(['h2', 'h3', 'h4']);

const hasClass = (n: HastNode, cls: string): boolean => {
  const c = n.properties?.className;
  return Array.isArray(c) ? c.includes(cls) : c === cls;
};

/** The visible text of a node (hidden screen-reader text included), whitespace collapsed. */
function textOf(n: HastNode): string {
  if (n.type === 'text') return n.value ?? '';
  return (n.children ?? []).map(textOf).join('');
}
const clean = (s: string) => s.replace(/\s+/g, ' ').trim();

export default function rehypeTableWrap() {
  return (tree: HastNode): void => {
    let heading = '';
    const used = new Map<string, number>();
    const nameFor = (base: string) => {
      const n = (used.get(base) ?? 0) + 1;
      used.set(base, n);
      return n === 1 ? base : `${base} (table ${n})`;
    };
    const wrap = (table: HastNode): HastNode => {
      const caption = table.children?.find((c) => c.type === 'element' && c.tagName === 'caption');
      const own = caption ? clean(textOf(caption)) : '';
      const label = nameFor(own || heading || 'Table');
      if (!caption) {
        table.children = [
          { type: 'element', tagName: 'caption', properties: { className: ['sr-only'] }, children: [{ type: 'text', value: label }] },
          ...(table.children ?? []),
        ];
      }
      return {
        type: 'element',
        tagName: 'div',
        properties: { className: ['table-wrap'], role: 'region', ariaLabel: label, tabIndex: 0 },
        children: [table],
      };
    };
    const walk = (node: HastNode, inWrap: boolean): void => {
      if (!node.children) return;
      node.children = node.children.map((child) => {
        if (child.type !== 'element') {
          // MDX JSX blocks (<Mode>, <Callout>) carry their own children; a table inside them still needs the wrapper.
          walk(child, inWrap);
          return child;
        }
        if (child.tagName && HEADINGS.has(child.tagName)) {
          heading = clean(textOf(child));
          return child;
        }
        if (child.tagName === 'table' && !inWrap) return wrap(child);
        walk(child, inWrap || hasClass(child, 'table-wrap'));
        return child;
      });
    };
    walk(tree, false);
  };
}
