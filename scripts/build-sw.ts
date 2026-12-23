/**
 * After `astro build`: stamps the pages of dist/ and writes
 * - dist/sw.js, the service worker. Its source is scripts/sw/worker.js, which says what it saves on a reader's device
 *   and why; this script fills in the version and the function of scripts/sw/references.js;
 * - dist/offline-files.json, what the whole site consists of, for the readers who save it for offline use;
 * - dist/manifest.webmanifest.
 *
 * The stamp is `<meta name="atlas-rev">`, a hash of the page. The worker compares revisions to tell whether a page has
 * changed, which it could not tell from the text alone: Cloudflare adds its analytics tag to some answers and not to
 * others. The build date in the footer does not count, or a deploy without a change to a page would send it again.
 *
 * The version changes when the worker's code or the core pages change (the home page, the offline page, and every file
 * they lead to). Only then does a reader's browser install a new worker. Other changes reach a reader page by page.
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { gzipSync } from 'node:zlib';
import { ROOT, isMain } from './lib/io.ts';
import { references } from './sw/references.js';

const DIST = join(ROOT, 'dist');
const TOKENS_CSS = join(ROOT, 'src', 'styles', 'tokens.css');
const SW = join(ROOT, 'scripts', 'sw');
export const LIST_FILE = 'offline-files.json';
/**
 * Files Pagefind writes that the site never loads: the stock search UIs and the result highlighter (the palette imports
 * pagefind.js directly). Listed by name rather than allowing a fixed runtime set, so that a runtime file a Pagefind
 * upgrade adds is part of the saved site by default instead of silently missing offline.
 */
export const PAGEFIND_UNUSED = /^pagefind\/pagefind-(?:ui|modular-ui|component-ui|highlight)\.(?:js|css)$/;

/** A page, a file whose name carries a hash of its content, or one of the few others with a fixed name. */
export type Kind = 'page' | 'file' | 'other';

/** What the whole site consists of: the path of each file and its size as it travels; a revision where the name has no hash. */
export interface OfflineList {
  bytes: number;
  files: [path: string, bytes: number][];
  pages: [path: string, bytes: number, revision: string][];
  other: [path: string, bytes: number, revision: string][];
}

/** Files under a folder (absolute paths). Dotfiles such as .DS_Store are skipped. */
export function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    if (name.startsWith('.')) continue;
    const full = join(dir, name);
    if (statSync(full).isDirectory()) walk(full, out);
    else out.push(full);
  }
  return out;
}

/** Path of a file relative to dist, with forward slashes. */
const relPath = (dist: string, file: string): string => relative(dist, file).split(sep).join('/');

/** The address of a file relative to dist: a page has the address of its folder. */
export const toPath = (rel: string): string => `/${rel.replace(/(^|\/)index\.html$/, '$1')}`;

/**
 * The part a file plays in the saved site; null for what a page never asks for: files for the host and for crawlers,
 * social images, the 404 page (offline, the offline page stands in) and the .woff copies for browsers without woff2.
 */
export function classify(rel: string): Kind | null {
  if (/^(?:.+\/)?index\.html$/.test(rel)) return 'page';
  if (/^_astro\//.test(rel)) return rel.endsWith('.woff') ? null : 'file';
  if (/^data\//.test(rel) || /^pagefind\/(?:index|fragment|filter)\//.test(rel) || /^pagefind\/pagefind\.[\w-]+\.pf_meta$/.test(rel)) return 'file';
  if (rel.startsWith('pagefind/')) return PAGEFIND_UNUSED.test(rel) ? null : 'other';
  return rel === 'favicon.svg' || rel === 'manifest.webmanifest' ? 'other' : null;
}

const sha = (data: string | Buffer): string => createHash('sha256').update(data).digest('hex').slice(0, 12);

/** Bytes on the way to a reader: text is compressed, while fonts, wasm and the Pagefind index already are. */
const travelSize = (rel: string, data: Buffer): number => (/\.(?:html|css|js|svg|json|webmanifest)$/.test(rel) ? gzipSync(data).length : data.length);

const megabytes = (bytes: number): string => (bytes / 1e6).toFixed(1);

const STAMP = /<meta name="atlas-rev" content="[\w-]*">/;

/** A page with its revision in the head and the size of the saved site in the footer. Stamping twice changes nothing. */
export function stamp(html: string, siteBytes: number): { html: string; revision: string } {
  const bare = html.replace(STAMP, '').replace(/(<span data-offline-size>)[^<]*(<\/span>)/g, `$1${Math.round(siteBytes / 1e6)} MB$2`);
  const revision = sha(bare.replace(/Built <time datetime="[\d-]+">[\d-]+<\/time>/g, 'Built'));
  const charset = '<meta charset="utf-8">';
  if (!bare.includes(charset)) throw new Error('build-sw: a page has no <meta charset="utf-8"> to put its revision after');
  return { html: bare.replace(charset, `${charset}<meta name="atlas-rev" content="${revision}">`), revision };
}

/** Every hashed file a page leads to, as the worker finds them. Throws for one the build does not have: no reader could save that page. */
export function filesOf(dist: string, html: string, page: string): Set<string> {
  const seen = new Set<string>();
  const queue = references(html).map((name) => ({ name, from: page }));
  for (let item = queue.shift(); item; item = queue.shift()) {
    const { name, from } = item;
    if (seen.has(name)) continue;
    seen.add(name);
    const file = join(dist, name);
    if (!existsSync(file)) throw new Error(`build-sw: ${from} names ${name}, which is not in the build`);
    if (/\.(?:js|css)$/.test(name)) queue.push(...references(readFileSync(file, 'utf8'), name.endsWith('.js')).map((n) => ({ name: n, from: name })));
  }
  return seen;
}

/** What the whole site consists of, in path order. */
export function buildList(dist: string): OfflineList {
  const list: OfflineList = { bytes: 0, files: [], pages: [], other: [] };
  for (const file of walk(dist).sort()) {
    const rel = relPath(dist, file);
    const kind = classify(rel);
    if (!kind) continue;
    const data = readFileSync(file);
    const bytes = travelSize(rel, data);
    list.bytes += bytes;
    if (kind === 'file') list.files.push([toPath(rel), bytes]);
    else if (kind === 'other') list.other.push([toPath(rel), bytes, sha(data)]);
    else list.pages.push([toPath(rel), bytes, /<meta name="atlas-rev" content="([\w-]+)">/.exec(data.toString('utf8'))?.[1] ?? '']);
  }
  return list;
}

/** The worker's text: its source with the shared function and the version in place. The same `core` gives the same text. */
export function buildWorker(core: string[]): { text: string; version: string } {
  const source = readFileSync(join(SW, 'worker.js'), 'utf8');
  const shared = readFileSync(join(SW, 'references.js'), 'utf8').replace('export function', 'function');
  const fill = (text: string, marker: string, value: string): string => {
    if (text.split(marker).length !== 2) throw new Error(`build-sw: worker.js must have "${marker}" once`);
    return text.replace(marker, () => value);
  };
  const joined = fill(source, '/* references.js */', shared.trimEnd());
  const version = sha([joined, ...core].join('\n'));
  return { text: `// Generated by scripts/build-sw.ts from scripts/sw/worker.js. Do not edit.\n${fill(joined, '__VERSION__', version)}`, version };
}

/** The pages the worker saves on the first visit (CORE in worker.js). */
export const CORE_PAGES: readonly string[] = ['/', '/offline/'];

/**
 * Reads a hex color token from the theme every reader starts in: the light :root block of tokens.css. A reader
 * who picks dark gets the dark page ground from the theme-color meta in Base.astro.
 */
function tokenColor(cssPath: string, name: string, fallback: string): string {
  try {
    const css = readFileSync(cssPath, 'utf8');
    const block = css.search(/^:root\s*\{/m);
    if (block < 0) return fallback;
    const body = css.slice(block, css.indexOf('}', block));
    const m = body.match(new RegExp(`${name}:\\s*(#[0-9a-fA-F]{3,8})\\s*;`));
    return m?.[1] ?? fallback;
  } catch {
    return fallback;
  }
}

export function buildManifest(cssPath: string = TOKENS_CSS): Record<string, unknown> {
  return {
    id: '/',
    name: 'Agentic Rails Atlas',
    short_name: 'Atlas',
    description: 'An interactive, offline-capable atlas of eight agent identity, checkout and payment protocols.',
    start_url: '/',
    scope: '/',
    display: 'standalone',
    background_color: tokenColor(cssPath, '--bg', '#ffffff'),
    theme_color: tokenColor(cssPath, '--bg', '#ffffff'),
    // The PNGs live in public/; install prompts need the 192 and 512 px sizes, and iOS ignores SVG icons.
    icons: [
      { src: '/favicon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' },
      { src: '/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: '/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  };
}

/** Stamps the pages of a build and writes the list, the worker and the manifest into it. */
export function writeAll(dist: string): { version: string; core: number; pages: number; bytes: number } {
  writeFileSync(join(dist, 'manifest.webmanifest'), `${JSON.stringify(buildManifest(), null, 2)}\n`);

  const siteBytes = buildList(dist).bytes;
  const core = new Map<string, string>();
  const coreFiles = new Set<string>();
  for (const file of walk(dist)) {
    if (!file.endsWith('.html')) continue;
    const path = toPath(relPath(dist, file));
    const page = stamp(readFileSync(file, 'utf8'), siteBytes);
    writeFileSync(file, page.html);
    const files = filesOf(dist, page.html, path);
    if (!CORE_PAGES.includes(path)) continue;
    core.set(path, page.revision);
    files.forEach((name) => coreFiles.add(name));
  }
  for (const path of CORE_PAGES) if (!core.has(path)) throw new Error(`build-sw: the build has no ${path}, which the service worker saves on the first visit`);

  const list = buildList(dist);
  writeFileSync(join(dist, LIST_FILE), JSON.stringify(list));
  const { text, version } = buildWorker([...[...core].map(([path, revision]) => `${path} ${revision}`), ...coreFiles].sort());
  writeFileSync(join(dist, 'sw.js'), text);

  const size = new Map([...list.files, ...list.pages].map(([path, bytes]) => [path, bytes]));
  const coreBytes = [...CORE_PAGES, ...coreFiles].reduce((sum, path) => sum + (size.get(path) ?? 0), 0);
  return { version, core: coreBytes, pages: list.pages.length, bytes: list.bytes };
}

function main(): void {
  if (!existsSync(DIST)) mkdirSync(DIST);
  const { version, core, pages, bytes } = writeAll(DIST);
  console.log(
    `build-sw: wrote dist/sw.js (version ${version}), dist/${LIST_FILE} and dist/manifest.webmanifest; ` +
      `the first visit saves ${megabytes(core)} MB, the whole site is ${pages} pages and ${megabytes(bytes)} MB (compressed)`,
  );
}

if (isMain(import.meta.url)) main();
