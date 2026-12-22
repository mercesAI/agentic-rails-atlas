/**
 * Renders social preview images (1200 by 630 PNG) into public/og/ with
 * Playwright Chromium or the installed Chrome (scripts/lib/browser.ts): one
 * default image and one per protocol.
 * Run after content or design changes: `pnpm og`. The PNGs are committed, so
 * the normal build needs no browser.
 */
import { mkdirSync, readFileSync, readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { SITE_URL } from '../src/lib/constants';
import { launchBrowser } from './lib/browser.ts';

const HOST = new URL(SITE_URL).host;

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const OUT = join(ROOT, 'public', 'og');
mkdirSync(OUT, { recursive: true });

const tokens = readFileSync(join(ROOT, 'src', 'styles', 'tokens.css'), 'utf8');
const token = (name: string, fallback: string) => new RegExp(`--${name}:\\s*([^;]+);`).exec(tokens)?.[1]?.trim() ?? fallback;

type Fm = Record<string, string | undefined>;
function frontmatter(path: string): Fm {
  const m = /^---\n([\s\S]*?)\n---/.exec(readFileSync(path, 'utf8'));
  const fm: Fm = {};
  for (const line of (m?.[1] ?? '').split('\n')) {
    const kv = /^([a-zA-Z]+):\s*"?(.*?)"?\s*$/.exec(line);
    if (kv?.[1] && kv[2]) fm[kv[1]] = kv[2];
  }
  return fm;
}

/** Instrument Sans, loaded into the render page as a data URL so the cards are set in the site's own type. */
const SANS = readFileSync(join(ROOT, 'node_modules', '@fontsource-variable', 'instrument-sans', 'files', 'instrument-sans-latin-wght-normal.woff2')).toString('base64');

function card(opts: { title: string; lede?: string; sub: string; wordmark?: boolean }): string {
  const bg = token('bg', '#ffffff');
  const fg = token('fg', '#0e0f12');
  const muted = token('fg-muted', '#4a505a');
  const dim = token('fg-subtle', '#5c626d');
  const line = token('border', '#d5d8de');
  const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
  const size = opts.title.length > 34 ? 56 : 68;
  return `<!doctype html><html><head><meta charset="utf-8"><style>
  @font-face{font-family:'Instrument Sans';src:url(data:font/woff2;base64,${SANS}) format('woff2');font-weight:400 700;font-display:block}
  html,body{margin:0;width:1200px;height:630px;background:${bg};color:${fg};font-family:'Instrument Sans',Arial,sans-serif}
  .c{width:1200px;height:630px;padding:72px 80px 64px;box-sizing:border-box;display:flex;flex-direction:column;justify-content:space-between}
  .mark{font-size:30px;line-height:1;margin-bottom:40px}
  .mark b{font-weight:600;letter-spacing:-.045em}
  .mark span{font-weight:400;letter-spacing:-.02em;color:${dim}}
  h1{font-size:${size}px;line-height:1.08;margin:0;max-width:900px;letter-spacing:-.02em;font-weight:600}
  .lede{font-size:32px;line-height:1.3;font-weight:400;color:${dim};max-width:900px;margin-top:18px}
  .sub{font-size:26px;line-height:1.4;color:${muted};max-width:900px;margin-top:26px}
  .foot{display:flex;justify-content:space-between;align-items:flex-end;padding-top:24px;border-top:1px solid ${line};font-size:24px;color:${dim}}
  .foot b{color:${fg};font-weight:600}
  </style></head><body><div class="c">
  <div>${opts.wordmark ? '<div class="mark" translate="no"><span>atlas.</span><b>merces</b><span>.ai</span></div>' : ''}<h1>${esc(opts.title)}</h1>${opts.lede ? `<div class="lede">${esc(opts.lede)}</div>` : ''}<div class="sub">${esc(opts.sub)}</div></div>
  <div class="foot"><span><b>Agentic Rails Atlas</b> by merces.ai</span><span>${HOST}</span></div></div></body></html>`;
}

const jobs: { file: string; html: string }[] = [
  {
    file: 'default.png',
    html: card({
      wordmark: true,
      title: 'Agentic Rails Atlas',
      lede: 'Agent identity, checkout and payment protocols, explained',
      sub: 'ERC-8004, x402, Visa TAP, ACP, UCP, MPP, AP2 and Mastercard Agent Pay. Sourced claims, diagrams, security and controls.',
    }),
  },
];
const protocolsDir = join(ROOT, 'src', 'content', 'protocols');
for (const slug of readdirSync(protocolsDir)) {
  const file = join(protocolsDir, slug, 'index.mdx');
  if (!existsSync(file)) continue;
  const fm = frontmatter(file);
  jobs.push({
    file: `${slug}.png`,
    html: card({ title: fm.name ?? slug, lede: `Protocol: ${fm.tagline ?? ''}`, sub: (fm.intro ?? '').split(/(?<=\.)\s/).slice(0, 2).join(' ') }),
  });
}
const browser = await launchBrowser({ tag: 'build-og' });
try {
  const page = await browser.newPage({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 1 });
  for (const job of jobs) {
    await page.setContent(job.html, { waitUntil: 'load' });
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({ path: join(OUT, job.file), type: 'png' });
    console.log('wrote public/og/' + job.file);
  }
} finally {
  await browser.close();
}
