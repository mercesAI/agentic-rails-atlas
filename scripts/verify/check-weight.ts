/**
 * check-weight.ts (`pnpm verify:weight`): keeps pages from growing unnoticed. Reads dist/, so run `pnpm build` first.
 * For every page it adds up what a reader downloads before doing anything: the HTML, the style sheets it links and the
 * scripts it starts with (module scripts and islands that load at once, with everything they import). It also adds up
 * what the service worker saves on the first visit. Sizes are compressed (gzip), in units of 1,000 bytes.
 *   error: a size is over its limit (LIMITS)
 * Exits 1 on any error. `--page /p/x402/` shows where the bytes of one page go, `--top 10` lists more pages.
 *
 * The limits leave room for several rounds of new content. Raise one on purpose, in the commit that needs it, after a
 * look at `--page`: a jump is usually a block of data, a list printed twice, or styles and scripts of another page.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { CORE_PAGES, filesOf, toPath, walk } from '../build-sw.ts';
import { ROOT, isMain, parseArgs, rel } from '../lib/io.ts';

export interface Weights {
  html: number;
  styles: number;
  scripts: number;
}
export interface Limits extends Weights {
  /** The scripts of a page that is one island (APP_PAGES), which starts the UI framework at once. */
  appScripts: number;
  /** The HTML of a protocol page: 20 sections, more than half of it text. */
  protocolHtml: number;
  /** The core pages with every file they lead to (scripts/sw/worker.js). */
  firstVisit: number;
}

export const LIMITS: Limits = {
  html: 140_000,
  protocolHtml: 250_000,
  styles: 50_000,
  scripts: 50_000,
  appScripts: 110_000,
  firstVisit: 500_000,
};

/** The learning path and the notes. Everywhere else the framework waits until a reader reaches an island. */
const APP_PAGES = ['/learn/', '/notes/'];

const NAMES: Record<keyof Weights, string> = { html: 'HTML', styles: 'style sheets', scripts: 'scripts' };
const kb = (bytes: number): string => `${Math.round(bytes / 1000)} KB`;
const packed = (data: string | Buffer): number => gzipSync(data).length;

/** Compressed sizes of the files of a build, each read once. */
function sizes(dist: string): (path: string) => number {
  const known = new Map<string, number>();
  return (path) => {
    let size = known.get(path);
    if (size === undefined) {
      const data = readFileSync(join(dist, path));
      size = path.endsWith('.woff2') ? data.length : packed(data);
      known.set(path, size);
    }
    return size;
  };
}

/** A script and everything it imports before it runs. An `import()` waits for a reader, so it does not count. */
function startsWith(dist: string, scripts: string[]): Set<string> {
  const seen = new Set<string>();
  const queue = [...scripts];
  for (let path = queue.pop(); path; path = queue.pop()) {
    if (seen.has(path)) continue;
    seen.add(path);
    for (const [, name] of readFileSync(join(dist, path), 'utf8').matchAll(/\b(?:from|import)\s*["']\.\/([^"']+\.js)["']/g)) queue.push(`/_astro/${name}`);
  }
  return seen;
}

/** What a page loads by itself. */
export function weigh(dist: string, html: string, size = sizes(dist)): Weights {
  const total = (paths: Iterable<string>): number => [...new Set(paths)].reduce((sum, path) => sum + size(path), 0);
  const attribute = (tag: string, name: string): string[] => {
    const value = new RegExp(`\\s${name}="(/[^"]+)"`).exec(tag)?.[1];
    return value ? [value] : [];
  };
  const links = (html.match(/<link\b[^>]*rel="stylesheet"[^>]*>/g) ?? []).flatMap((tag) => attribute(tag, 'href'));
  const scripts = (html.match(/<script\b[^>]*>/g) ?? []).flatMap((tag) => attribute(tag, 'src'));
  const islands = (html.match(/<astro-island\b[^>]*\sclient="load"[^>]*>/g) ?? []).flatMap((tag) => [...attribute(tag, 'component-url'), ...attribute(tag, 'renderer-url')]);
  return { html: packed(html), styles: total(links), scripts: total(startsWith(dist, [...scripts, ...islands])) };
}

export interface WeightCheck {
  pages: { path: string; weights: Weights }[];
  firstVisit: number;
  errors: string[];
}

export function checkWeight(dist: string, limits: Limits = LIMITS): WeightCheck {
  const size = sizes(dist);
  const errors: string[] = [];
  const pages: WeightCheck['pages'] = [];
  const core = new Set<string>();
  let coreHtml = 0;
  for (const file of walk(dist).filter((f) => f.endsWith('.html')).sort()) {
    const path = toPath(rel(dist, file));
    const html = readFileSync(file, 'utf8');
    const weights = weigh(dist, html, size);
    pages.push({ path, weights });
    for (const part of ['html', 'styles', 'scripts'] as const) {
      const own: keyof Limits = part === 'html' && path.startsWith('/p/') ? 'protocolHtml' : part === 'scripts' && APP_PAGES.includes(path) ? 'appScripts' : part;
      const limit = limits[own];
      if (weights[part] > limit) errors.push(`${path}: ${kb(weights[part])} of ${NAMES[part]}, the limit is ${kb(limit)}`);
    }
    if (CORE_PAGES.includes(path)) {
      coreHtml += weights.html;
      filesOf(dist, html, path).forEach((name) => core.add(name));
    }
  }
  const firstVisit = coreHtml + [...core].reduce((sum, path) => sum + size(path), 0);
  if (firstVisit > limits.firstVisit) errors.push(`the first visit saves ${kb(firstVisit)} for offline use, the limit is ${kb(limits.firstVisit)}`);
  return { pages, firstVisit, errors };
}

/** The parts of one page, the heaviest first. A section also says how much of it is text. */
export function anatomy(html: string): { part: string; raw: number; gzip: number; text?: number }[] {
  const parts: { part: string; raw: number; gzip: number; text?: number }[] = [];
  const add = (part: string, content: string, text?: number): void => void (content && parts.push({ part, raw: Buffer.byteLength(content), gzip: packed(content), text }));
  const all = (pattern: RegExp): string => (html.match(pattern) ?? []).join('');
  add('inline styles', all(/<style[^>]*>[\s\S]*?<\/style>/g));
  add('inline scripts and data', all(/<script\b(?![^>]*\ssrc=)[^>]*>[\s\S]*?<\/script>/g));
  add('properties of islands', all(/\sprops="[^"]*"/g));
  const starts = [...html.matchAll(/<section id="([^"]+)"/g)].map((m) => ({ id: m[1] ?? '', at: m.index }));
  starts.forEach(({ id, at }, i) => {
    const section = html.slice(at, starts[i + 1]?.at ?? html.indexOf('</main>', at));
    add(`section ${id}`, section, packed(section.replace(/<(script|style)\b[\s\S]*?<\/\1>|<[^>]*>/g, ' ')));
  });
  return parts.sort((a, b) => b.gzip - a.gzip);
}

function main(): void {
  const { values } = parseArgs(process.argv.slice(2));
  const dist = join(ROOT, 'dist');
  if (!existsSync(join(dist, 'index.html'))) {
    console.error('check-weight: no build in dist/. Run `pnpm build` first.');
    process.exit(1);
  }
  const page = values.get('page');
  if (page) {
    const html = readFileSync(join(dist, page, 'index.html'), 'utf8');
    console.log(`${page}: ${kb(packed(html))} of HTML (${kb(Buffer.byteLength(html))} before compression). Its parts, each compressed alone:`);
    for (const { part, raw, gzip, text } of anatomy(html)) console.log(`  ${kb(gzip).padStart(7)}  ${part} (${kb(raw)} before compression${text === undefined ? '' : `, text alone ${kb(text)}`})`);
    return;
  }
  const { pages, firstVisit, errors } = checkWeight(dist);
  const heaviest = [...pages].sort((a, b) => b.weights.html - a.weights.html).slice(0, Number(values.get('top') ?? 3));
  for (const e of errors) console.error(`error: ${e}. \`pnpm verify:weight --page <path>\` shows where the bytes go.`);
  console.log(
    `weight: ${pages.length} pages, ${errors.length} over a limit. Heaviest, compressed: ` +
      heaviest.map(({ path, weights }) => `${path} ${kb(weights.html)} HTML, ${kb(weights.styles)} styles, ${kb(weights.scripts)} scripts`).join('; ') +
      `. The first visit saves ${kb(firstVisit)}.`,
  );
  if (errors.length) process.exit(1);
}

if (isMain(import.meta.url)) main();
