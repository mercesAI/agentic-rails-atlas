/**
 * Renders the install icons (icon-192.png, icon-512.png and icon-maskable-512.png) into public/ from
 * public/favicon.svg, full bleed, with Playwright Chromium or the installed Chrome (scripts/lib/browser.ts).
 * The mark stays inside the maskable safe zone (a circle of 40% of the side around the centre), so one render
 * serves both purposes. Run by hand after the icon changes: `pnpm icons`. The PNGs are committed.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { launchBrowser } from './lib/browser.ts';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const PUBLIC = join(ROOT, 'public');
const svg = readFileSync(join(PUBLIC, 'favicon.svg'), 'utf8');
const jobs = [
  { file: 'icon-192.png', size: 192 },
  { file: 'icon-512.png', size: 512 },
  { file: 'icon-maskable-512.png', size: 512 },
];

const browser = await launchBrowser({ tag: 'build-icons' });
try {
  for (const job of jobs) {
    const page = await browser.newPage({ viewport: { width: job.size, height: job.size }, deviceScaleFactor: 1 });
    const html = `<!doctype html><html><head><style>html,body{margin:0;width:${job.size}px;height:${job.size}px;overflow:hidden}svg{display:block;width:100%;height:100%}</style></head><body>${svg}</body></html>`;
    await page.setContent(html, { waitUntil: 'load' });
    await page.screenshot({ path: join(PUBLIC, job.file), type: 'png', omitBackground: false });
    await page.close();
    console.log('wrote public/' + job.file);
  }
} finally {
  await browser.close();
}
