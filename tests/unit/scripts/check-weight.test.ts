import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { LIMITS, anatomy, checkWeight, weigh, type Limits } from '../../../scripts/verify/check-weight.ts';

const folders: string[] = [];
/** A build with the given files. */
function build(files: Record<string, string>): string {
  const dist = mkdtempSync(join(tmpdir(), 'weight-'));
  folders.push(dist);
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dist, path)), { recursive: true });
    writeFileSync(join(dist, path), text);
  }
  return dist;
}
afterEach(() => folders.splice(0).forEach((dir) => rmSync(dir, { recursive: true, force: true })));

/** Text that gzip cannot make much smaller. */
const dense = (length: number, seed = 7): string => {
  let x = seed;
  return Array.from({ length }, () => String.fromCharCode(33 + ((x = (x * 48271) % 2147483647) % 90))).join('').replace(/[<>"'&]/g, '-');
};
const page = (body = '', head = ''): string => `<!DOCTYPE html><html><head><meta charset="utf-8">${head}</head><body><main>${body}</main></body></html>`;
const roomy: Limits = { html: 1e9, protocolHtml: 1e9, styles: 1e9, scripts: 1e9, appScripts: 1e9, firstVisit: 1e9 };

describe('check-weight', () => {
  it('counts the styles and scripts a page starts with, each once, and not what waits for the reader', () => {
    const dist = build({
      '_astro/site.aaaaaaaa.css': dense(3000),
      '_astro/start.bbbbbbbb.js': `import{a}from"./shared.cccccccc.js";import"./effect.dddddddd.js";const later=()=>import("./later.eeeeeeee.js");`,
      '_astro/shared.cccccccc.js': `export const a="${dense(2000, 11)}"`,
      '_astro/effect.dddddddd.js': `import"./shared.cccccccc.js";"${dense(1000, 13)}"`,
      '_astro/later.eeeeeeee.js': `"${dense(50_000, 17)}"`,
      '_astro/now.ffffffff.js': `"${dense(1500, 19)}"`,
      '_astro/runtime.gggggggg.js': `"${dense(500, 23)}"`,
      '_astro/seen.hhhhhhhh.js': `"${dense(60_000, 29)}"`,
    });
    const html = page(
      '<astro-island component-url="/_astro/now.ffffffff.js" renderer-url="/_astro/runtime.gggggggg.js" client="load"></astro-island>' +
        '<astro-island component-url="/_astro/seen.hhhhhhhh.js" renderer-url="/_astro/runtime.gggggggg.js" client="visible"></astro-island>',
      '<link rel="stylesheet" href="/_astro/site.aaaaaaaa.css"><script type="module" src="/_astro/start.bbbbbbbb.js"></script><script>inline()</script>',
    );
    const weights = weigh(dist, html);
    expect(weights.styles).toBeGreaterThan(2000);
    expect(weights.styles).toBeLessThan(3100);
    // 2,000 + 1,000 + 1,500 + 500 characters and the import lines; the two large files would add 100,000.
    expect(weights.scripts).toBeGreaterThan(4000);
    expect(weights.scripts).toBeLessThan(6000);
  });

  it('names the page, the part and the limit, with more room for the text of a protocol page', () => {
    const dist = build({
      'index.html': page(),
      'offline/index.html': page(),
      'compare/index.html': page(dense(9000)),
      'p/x402/index.html': page(dense(9000)),
    });
    const { errors, pages } = checkWeight(dist, { ...roomy, html: 5000, protocolHtml: 20_000 });
    expect(pages.map((p) => p.path)).toEqual(['/compare/', '/', '/offline/', '/p/x402/']);
    expect(errors).toHaveLength(1);
    expect(errors[0]).toMatch(/^\/compare\/: \d KB of HTML, the limit is 5 KB$/);
  });

  it('adds up what the first visit saves: the core pages with every file they lead to, each once', () => {
    const files = {
      'index.html': page('', '<script type="module" src="/_astro/start.bbbbbbbb.js"></script>'),
      'offline/index.html': page('', '<script type="module" src="/_astro/start.bbbbbbbb.js"></script>'),
      '_astro/start.bbbbbbbb.js': 'const later=()=>import("./later.eeeeeeee.js");',
      '_astro/later.eeeeeeee.js': `"${dense(10_000)}"`,
      'compare/index.html': page(dense(30_000)),
    };
    const { firstVisit, errors } = checkWeight(build(files), { ...roomy, firstVisit: 5000 });
    expect(firstVisit).toBeGreaterThan(8000);
    expect(firstVisit).toBeLessThan(12_000);
    expect(errors).toEqual([expect.stringMatching(/^the first visit saves \d+ KB for offline use, the limit is 5 KB$/)]);
  });

  it('shows where the bytes of a page go, the heaviest part first', () => {
    const parts = anatomy(
      page(
        `<section id="a-tldr"><p>${dense(500)}</p></section><section id="b-explanation"><p>${dense(4000, 11)}</p><script>${dense(900, 13)}</script></section>`,
        `<style>${dense(1500, 17)}</style>`,
      ),
    );
    expect(parts.map((p) => p.part)).toEqual(['section b-explanation', 'inline styles', 'inline scripts and data', 'section a-tldr']);
    const b = parts[0];
    expect(b?.raw).toBeGreaterThan(4900);
    // The text of the section, without its script.
    expect(b?.text).toBeLessThan(4200);
  });

  it('gives the text of protocol pages, and the scripts of a page that is one island, more room than the rest', () => {
    expect(LIMITS.protocolHtml).toBeGreaterThan(LIMITS.html);
    const files = { '_astro/app.aaaaaaaa.js': `"${dense(9000)}"` };
    const body = page('', '<script type="module" src="/_astro/app.aaaaaaaa.js"></script>');
    const { errors } = checkWeight(build({ ...files, 'index.html': page(), 'offline/index.html': page(), 'compare/index.html': body, 'notes/index.html': body }), { ...roomy, scripts: 2000 });
    expect(errors).toEqual([expect.stringMatching(/^\/compare\/: \d+ KB of scripts, the limit is 2 KB$/)]);
  });
});
