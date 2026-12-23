import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildList, buildManifest, classify, filesOf, stamp, toPath, writeAll, type OfflineList } from '../../../scripts/build-sw';
import { references } from '../../../scripts/sw/references.js';
import { THEME_COLOR } from '../../../src/lib/seo';

const page = (title: string, body = '', built = '2026-12-01'): string =>
  `<!doctype html><html><head><meta charset="utf-8"><title>${title}</title></head><body>${body}<span data-offline-size>? MB</span> Built <time datetime="${built}">${built}</time></body></html>`;

/** A small build: the core pages, one more page, chained scripts, a style with a font, data, Pagefind, and files no page asks for. */
const FILES: Record<string, string> = {
  'index.html': page('Home', '<script type="module" src="/_astro/app.aaaaaaaa.js"></script><link href="/_astro/app.bbbbbbbb.css">'),
  'offline/index.html': page('You are offline', '<link href="/_astro/app.bbbbbbbb.css">'),
  'compare/index.html': page('Compare', '<div data-src="/data/library.0123456789ab.json"></div><script type="module" src="/_astro/map.cccccccc.js"></script>'),
  '404.html': page('Not found'),
  '_astro/app.aaaaaaaa.js': 'import{a}from"./shared.dddddddd.js";const later=()=>import("./later.eeeeeeee.js");',
  '_astro/shared.dddddddd.js': 'export const a=1',
  '_astro/later.eeeeeeee.js': 'const m=["_astro/later.ffffffff.css"]',
  '_astro/later.ffffffff.css': 'i{}',
  '_astro/app.bbbbbbbb.css': '@font-face{src:url(/_astro/text.gggggggg.woff2)}',
  '_astro/text.gggggggg.woff2': 'font',
  '_astro/text.hhhhhhhh.woff': 'old font',
  '_astro/map.cccccccc.js': 'import"./shared.dddddddd.js"',
  'data/library.0123456789ab.json': '[]',
  'pagefind/pagefind.js': 'pf',
  'pagefind/pagefind-entry.json': '{}',
  'pagefind/pagefind.en_abc.pf_meta': 'meta',
  'pagefind/index/en_a.pf_index': 'idx',
  'pagefind/fragment/en_b.pf_fragment': 'frag',
  'pagefind/pagefind-ui.js': 'stock ui',
  'favicon.svg': '<svg/>',
  'og/default.png': 'png',
  'robots.txt': 'User-agent: *',
  'sitemap.xml': '<urlset/>',
  '_headers': '/*',
  '.DS_Store': 'junk',
};

let dist: string;
const write = (rel: string, text: string): void => {
  const file = join(dist, rel);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, text);
};
const read = (rel: string): string => readFileSync(join(dist, rel), 'utf8');
const list = (): OfflineList => JSON.parse(read('offline-files.json')) as OfflineList;

beforeEach(() => {
  dist = mkdtempSync(join(tmpdir(), 'atlas-sw-'));
  for (const [rel, text] of Object.entries(FILES)) write(rel, text);
});
afterEach(() => rmSync(dist, { recursive: true, force: true }));

describe('references', () => {
  it('finds hashed names in HTML, island properties and CSS', () => {
    const html = '<link href="/_astro/app.ab12cd34.css"><astro-island props="{&quot;url&quot;:[0,&quot;/data/library.0a1b2c3d4e5f.json&quot;]}" component-url="/_astro/Quiz.Ab-_cd34.js">';
    expect(references(html).sort()).toEqual(['/_astro/Quiz.Ab-_cd34.js', '/_astro/app.ab12cd34.css', '/data/library.0a1b2c3d4e5f.json']);
    expect(references('src:url(/_astro/sans.ab12cd34.woff2)')).toEqual(['/_astro/sans.ab12cd34.woff2']);
  });

  it("finds a script's neighbors by their short names, in scripts only", () => {
    const js = 'import{a}from"./react.ab12cd34.js";import("./Map.cd34ab12.js");const d=["_astro/Map.ef56ab12.css"]';
    expect(references(js, true).sort()).toEqual(['/_astro/Map.cd34ab12.js', '/_astro/Map.ef56ab12.css', '/_astro/react.ab12cd34.js']);
    expect(references(js)).toEqual([]);
  });

  it('takes no file name in a code sample for a file of the build', () => {
    expect(references('import x from "./server.js"; fetch("/data/prices.json"); "/_astro/readme.md"', true)).toEqual([]);
  });
});

describe('classify and toPath', () => {
  it('tells pages, hashed files and the few other files apart', () => {
    expect(['index.html', 'p/x402/index.html'].map(classify)).toEqual(['page', 'page']);
    expect(['_astro/a.ab12cd34.js', 'data/library.0a1b2c3d4e5f.json', 'pagefind/index/en_1.pf_index', 'pagefind/fragment/en_1.pf_fragment', 'pagefind/filter/en_1.pf_filter', 'pagefind/pagefind.en_1.pf_meta'].map(classify)).toEqual(Array(6).fill('file'));
    expect(['pagefind/pagefind.js', 'pagefind/pagefind-worker.js', 'pagefind/wasm.en.pagefind', 'pagefind/pagefind-entry.json', 'pagefind/pagefind-new-runtime.js', 'favicon.svg', 'manifest.webmanifest'].map(classify)).toEqual(Array(7).fill('other'));
  });

  it('leaves out what no page asks for', () => {
    const unused = ['404.html', 'sw.js', '_headers', 'robots.txt', 'sitemap.xml', 'llms.txt', 'offline-files.json', 'og/default.png', '_astro/a.ab12cd34.woff', 'pagefind/pagefind-ui.js', 'pagefind/pagefind-modular-ui.css', 'pagefind/pagefind-component-ui.js', 'pagefind/pagefind-highlight.js'];
    expect(unused.map(classify)).toEqual(unused.map(() => null));
  });

  it('gives a page the address of its folder', () => {
    expect(['index.html', 'p/x402/index.html', '404.html', '_astro/a.js'].map(toPath)).toEqual(['/', '/p/x402/', '/404.html', '/_astro/a.js']);
  });
});

describe('stamp', () => {
  it('puts the revision into the head and the size of the site into the footer', () => {
    const { html, revision } = stamp(page('Home'), 9_812_345);
    expect(revision).toMatch(/^[0-9a-f]{12}$/);
    expect(html).toContain(`<meta charset="utf-8"><meta name="atlas-rev" content="${revision}">`);
    expect(html).toContain('<span data-offline-size>10 MB</span>');
  });

  it('gives the same page when it runs twice, and the same revision on another build date', () => {
    const once = stamp(page('Home'), 10e6);
    expect(stamp(once.html, 10e6)).toEqual(once);
    expect(stamp(page('Home', '', '2026-12-24'), 10e6).revision).toBe(once.revision);
    expect(stamp(page('Home', 'new'), 10e6).revision).not.toBe(once.revision);
  });

  it('refuses a page without the place for the revision', () => {
    expect(() => stamp('<html></html>', 1)).toThrow('meta charset');
  });
});

describe('filesOf', () => {
  it('follows a page to every file it needs, also the ones loaded later', () => {
    expect([...filesOf(dist, FILES['index.html']!, '/')].sort()).toEqual([
      '/_astro/app.aaaaaaaa.js',
      '/_astro/app.bbbbbbbb.css',
      '/_astro/later.eeeeeeee.js',
      '/_astro/later.ffffffff.css',
      '/_astro/shared.dddddddd.js',
      '/_astro/text.gggggggg.woff2',
    ]);
  });

  it('stops the build when a page leads to a file that is not there', () => {
    rmSync(join(dist, '_astro/shared.dddddddd.js'));
    expect(() => filesOf(dist, FILES['index.html']!, '/')).toThrow('/_astro/app.aaaaaaaa.js names /_astro/shared.dddddddd.js, which is not in the build');
  });
});

describe('writeAll', () => {
  it('lists the whole site: hashed files, pages with the revision they carry, and the other files', () => {
    const { pages, bytes } = writeAll(dist);
    const site = list();
    expect(site).toEqual(buildList(dist));
    expect(site.pages.map(([path]) => path)).toEqual(['/compare/', '/', '/offline/']);
    for (const [path, , revision] of site.pages) expect(read(`${path.slice(1)}index.html`)).toContain(`content="${revision}"`);
    expect(site.other.map(([path]) => path)).toEqual(['/favicon.svg', '/manifest.webmanifest', '/pagefind/pagefind-entry.json', '/pagefind/pagefind.js']);
    expect(site.files.map(([path]) => path)).not.toContain('/_astro/text.hhhhhhhh.woff');
    expect(site.files).toHaveLength(11);
    expect(bytes).toBe([...site.files, ...site.pages, ...site.other].reduce((sum, [, size]) => sum + size, 0));
    expect(pages).toBe(3);
  });

  it('writes the same worker again, and a new version only when the core pages or their files change', () => {
    const { version } = writeAll(dist);
    const worker = read('sw.js');
    expect(worker).toContain(`const VERSION = '${version}'`);
    expect(worker).toContain('function references(text, script = false)');
    expect(worker).not.toMatch(/__VERSION__|\/\* references\.js \*\/|^export /m);
    expect(worker).not.toMatch(/skipWaiting\s*\(/);
    writeAll(dist);
    expect(read('sw.js')).toBe(worker);

    write('compare/index.html', page('Compare', 'more'));
    expect(writeAll(dist).version).toBe(version);
    write('index.html', page('Home', 'news'));
    expect(writeAll(dist).version).not.toBe(version);
  });

  it('needs both core pages', () => {
    rmSync(join(dist, 'offline'), { recursive: true });
    expect(() => writeAll(dist)).toThrow('the build has no /offline/');
  });
});

describe('buildManifest', () => {
  type Icon = { src: string; sizes: string; type: string; purpose: string };
  const icons = buildManifest().icons as Icon[];

  it('lists the SVG icon and the 192, 512 and maskable 512 px PNG icons', () => {
    expect(icons).toEqual([
      { src: '/favicon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' },
      { src: '/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: '/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ]);
  });

  it('points at icon files in public/ whose PNG headers match the declared sizes', () => {
    for (const icon of icons) {
      const file = join(process.cwd(), 'public', icon.src);
      expect(existsSync(file), icon.src).toBe(true);
      if (icon.type !== 'image/png') continue;
      const png = readFileSync(file);
      // Width and height are the first two fields of the IHDR chunk, after the 8-byte signature and the chunk header.
      expect(`${png.readUInt32BE(16)}x${png.readUInt32BE(20)}`, icon.src).toBe(icon.sizes);
    }
  });

  it('paints the install surfaces with the light page ground every reader starts in', () => {
    const manifest = buildManifest();
    expect(manifest.theme_color).toBe(THEME_COLOR.light);
    expect(manifest.background_color).toBe(THEME_COLOR.light);
  });
});
