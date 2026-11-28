/**
 * Astro integration: after `astro build`, marks the wrappers of wide blocks on protocol pages.
 *
 * A protocol section (`.psec`) keeps its children at the reading measure, and a wide block (see
 * components/protocol/lib/wide-blocks.ts) spans the whole section, so every element between the section
 * and the block must widen with it. A stylesheet can only find those wrappers with a descendant :has(),
 * and that makes every change deep inside a section (a drawing that loads, an island that renders)
 * re-check the whole section: scrolling a long page then stalls for hundreds of milliseconds. The built
 * HTML already knows the wrappers, so this step adds `data-wide-path` to each of them and protocol.css
 * sizes them with plain attribute selectors. The page script (reader.ts) marks the wrappers of blocks
 * that islands render later in the same way; nothing else changes in the page.
 *
 * The scan reads tags only (Astro writes every end tag): comments, raw text elements, void elements,
 * self-closing tags and quoted attribute values that contain `>` are skipped as such.
 */
import { readFile, readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { AstroIntegration } from 'astro';
import { SECTION_CLASS, WIDE_ATTR, WIDE_CLASSES, WIDE_PATH_ATTR } from '../../components/protocol/lib/wide-blocks';

const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr']);
const RAW_TEXT = new Set(['script', 'style', 'textarea', 'title']);
const WIDE = new Set<string>(WIDE_CLASSES);

interface Open {
  name: string;
  /** Index in the HTML where an attribute can be inserted (the `>` or the `/` of `/>`). */
  at: number;
  section: boolean;
  wide: boolean;
  marked: boolean;
}

interface StartTag {
  name: string;
  end: number;
  at: number;
  selfClosing: boolean;
  attrs: Map<string, string>;
}

/** Reads the start tag that begins at `i` (html[i] is `<`); null when it is not a start tag. */
function readStartTag(html: string, i: number): StartTag | null {
  const m = /^<([A-Za-z][^\s/>]*)/.exec(html.slice(i, i + 64));
  if (!m) return null;
  const name = (m[1] ?? '').toLowerCase();
  const attrs = new Map<string, string>();
  let j = i + m[0].length;
  const n = html.length;
  while (j < n) {
    while (j < n && /\s/.test(html[j] ?? '')) j++;
    const c = html[j];
    if (c === '>') return { name, end: j + 1, at: j, selfClosing: false, attrs };
    if (c === '/' && html[j + 1] === '>') return { name, end: j + 2, at: j, selfClosing: true, attrs };
    if (c === '/') {
      j++;
      continue;
    }
    const start = j;
    while (j < n && !/[\s=/>]/.test(html[j] ?? '')) j++;
    const attr = html.slice(start, j).toLowerCase();
    while (j < n && /\s/.test(html[j] ?? '')) j++;
    let value = '';
    if (html[j] === '=') {
      j++;
      while (j < n && /\s/.test(html[j] ?? '')) j++;
      const q = html[j];
      if (q === '"' || q === "'") {
        const close = html.indexOf(q, j + 1);
        if (close < 0) return null;
        value = html.slice(j + 1, close);
        j = close + 1;
      } else {
        const vs = j;
        while (j < n && !/[\s>]/.test(html[j] ?? '')) j++;
        value = html.slice(vs, j);
      }
    }
    if (attr) attrs.set(attr, value);
  }
  return null;
}

export interface WidePathResult {
  html: string;
  /** Wrappers that received the mark. */
  marked: number;
  /** Outermost wide blocks found inside sections. */
  blocks: number;
}

/** The page with `data-wide-path` on every element between a `.psec` section and an outermost wide block inside it. */
export function markWidePaths(html: string): WidePathResult {
  const stack: Open[] = [];
  const inserts: number[] = [];
  // ASCII only, so every index still points at the same character of the page.
  const lower = html.replace(/[A-Z]+/g, (c) => c.toLowerCase());
  let blocks = 0;
  let i = 0;
  const n = html.length;
  while (i < n) {
    const lt = html.indexOf('<', i);
    if (lt < 0) break;
    if (html.startsWith('<!--', lt)) {
      const end = html.indexOf('-->', lt + 4);
      i = end < 0 ? n : end + 3;
      continue;
    }
    if (html[lt + 1] === '!' || html[lt + 1] === '?') {
      const end = html.indexOf('>', lt);
      i = end < 0 ? n : end + 1;
      continue;
    }
    if (html[lt + 1] === '/') {
      const m = /^<\/([A-Za-z][^\s/>]*)/.exec(html.slice(lt, lt + 64));
      const end = html.indexOf('>', lt);
      i = end < 0 ? n : end + 1;
      if (!m) continue;
      const name = (m[1] ?? '').toLowerCase();
      for (let k = stack.length - 1; k >= 0; k--) {
        if (stack[k]?.name === name) {
          stack.length = k;
          break;
        }
      }
      continue;
    }
    const tag = readStartTag(html, lt);
    if (!tag) {
      i = lt + 1;
      continue;
    }
    i = tag.end;
    const classes = (tag.attrs.get('class') ?? '').split(/\s+/).filter(Boolean);
    const wide = tag.attrs.has(WIDE_ATTR) || classes.some((c) => WIDE.has(c));
    if (wide) {
      let s = -1;
      for (let k = stack.length - 1; k >= 0; k--) {
        if (stack[k]?.section) {
          s = k;
          break;
        }
      }
      const path = s < 0 ? [] : stack.slice(s + 1);
      if (s >= 0 && !path.some((o) => o.wide)) {
        blocks++;
        for (const o of path) {
          if (o.marked) continue;
          o.marked = true;
          inserts.push(o.at);
        }
      }
    }
    if (!tag.selfClosing && !VOID.has(tag.name)) {
      stack.push({ name: tag.name, at: tag.at, section: classes.includes(SECTION_CLASS), wide, marked: tag.attrs.has(WIDE_PATH_ATTR) });
      if (RAW_TEXT.has(tag.name)) {
        const close = lower.indexOf(`</${tag.name}`, i);
        i = close < 0 ? n : close;
      }
    }
  }
  if (!inserts.length) return { html, marked: 0, blocks };
  inserts.sort((a, b) => a - b);
  let out = '';
  let from = 0;
  for (const at of inserts) {
    out += `${html.slice(from, at)} ${WIDE_PATH_ATTR}`;
    from = at;
  }
  out += html.slice(from);
  return { html: out, marked: inserts.length, blocks };
}

async function htmlFiles(dir: string): Promise<string[]> {
  const entries = await readdir(dir, { withFileTypes: true });
  const nested = await Promise.all(
    entries.map(async (e) => {
      const p = join(dir, e.name);
      if (e.isDirectory()) return htmlFiles(p);
      return e.name.endsWith('.html') ? [p] : [];
    }),
  );
  return nested.flat();
}

export default function widePaths(): AstroIntegration {
  return {
    name: 'atlas-wide-paths',
    hooks: {
      'astro:build:done': async ({ dir, logger }) => {
        let pages = 0;
        let marked = 0;
        for (const file of await htmlFiles(fileURLToPath(dir))) {
          const html = await readFile(file, 'utf8');
          if (!html.includes(SECTION_CLASS)) continue;
          const r = markWidePaths(html);
          if (!r.marked) continue;
          pages++;
          marked += r.marked;
          await writeFile(file, r.html);
        }
        logger.info(`marked ${marked} wrappers of wide blocks on ${pages} pages`);
      },
    },
  };
}
