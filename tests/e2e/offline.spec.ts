import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { filesOf, stamp, type OfflineList } from '../../scripts/build-sw';
import { startEdgeServer, type EdgeServer } from './support/edge-server';

/**
 * What the service worker (scripts/sw/worker.js) saves on a reader's device, and what it costs them: the production
 * build behind the stand-in for the edge, whose request log shows every download. Each test has a server of its own.
 */
const DIST = join(process.cwd(), 'dist');
const html = (path: string): string => readFileSync(join(DIST, path, 'index.html'), 'utf8');
const list = (): OfflineList => JSON.parse(readFileSync(join(DIST, 'offline-files.json'), 'utf8')) as OfflineList;

let edge: EdgeServer;
test.use({ actionTimeout: 10_000 });
test.beforeEach(async () => {
  test.skip(test.info().project.name !== 'desktop', 'the desktop profile is enough');
  test.setTimeout(60_000);
  edge = await startEdgeServer(DIST);
});
test.afterEach(async () => {
  await edge?.close();
});

const requestsFor = (path: string) => edge.requests.filter((r) => r.path === path);
async function workerInControl(page: Page): Promise<void> {
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined));
  await expect.poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller))).toBe(true);
}
/** Paths in one of the worker's caches. */
const saved = (page: Page, cache: 'atlas-pages-1' | 'atlas-files-1'): Promise<string[]> =>
  page.evaluate(async (name) => (await (await caches.open(name)).keys()).map((r) => new URL(r.url).pathname).sort(), cache);
/** Waits until a page and every file it leads to are saved. */
async function pageSaved(page: Page, path: string): Promise<void> {
  const files = filesOf(DIST, html(path), path);
  await expect
    .poll(async () => {
      const held = new Set(await saved(page, 'atlas-files-1'));
      return [...((await saved(page, 'atlas-pages-1')).includes(path) ? [] : [path]), ...[...files].filter((f) => !held.has(f))];
    }, { timeout: 30_000 })
    .toEqual([]);
}
const footer = (page: Page) => page.locator('[data-offline]');
/** The version of the worker that is active. */
const workerVersion = (page: Page): Promise<string> =>
  page.evaluate(
    () =>
      new Promise<string>((resolve) => {
        const { port1, port2 } = new MessageChannel();
        port1.onmessage = (e) => resolve((e.data as { version: string }).version);
        void navigator.serviceWorker.ready.then((reg) => reg.active?.postMessage({ type: 'state' }, [port2]));
      }),
  );

test('the first visit saves the core pages and the page that was opened, and nothing else', async ({ page }) => {
  await page.goto(`${edge.url}/compare/`);
  await workerInControl(page);
  await pageSaved(page, '/compare/');
  await pageSaved(page, '/');
  expect(await saved(page, 'atlas-pages-1')).toEqual(['/', '/compare/', '/offline/']);
  // The page that was open before the worker came was not downloaded a second time.
  expect(requestsFor('/compare/')).toHaveLength(1);
  const pages = edge.requests.map((r) => r.path).filter((p) => p.endsWith('/'));
  expect([...new Set(pages)].sort()).toEqual(['/', '/compare/', '/offline/']);
  expect(edge.requests.filter((r) => r.path.startsWith('/pagefind/'))).toEqual([]);
  // No file twice either, the web manifest and icons aside.
  const twice = edge.requests.map((r) => r.path).filter((p, i, all) => /^\/(_astro|data)\//.test(p) && all.indexOf(p) !== i);
  expect(twice).toEqual([]);
});

test('without a connection, an opened page works whole, and any other page says that it is not saved', async ({ page, context }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`${edge.url}/`);
  await workerInControl(page);
  await page.locator('a[href="/p/ap2/"]').filter({ visible: true }).first().click();
  await page.waitForURL(`${edge.url}/p/ap2/`);
  await pageSaved(page, '/p/ap2/');

  await context.setOffline(true);
  await page.goto(`${edge.url}/p/ap2/`);
  await expect(page.locator('h1').first()).toContainText('AP2');
  // None of this was used while the page was online: every island on the way down the page (those in a closed disclosure
  // aside, which wait for it to open), and the details of a source.
  let started = 0;
  for (const island of await page.locator('main astro-island[client="visible"]').all()) {
    const shown = await island.evaluate((el) => {
      el.firstElementChild?.scrollIntoView({ block: 'center' });
      return el.firstElementChild?.checkVisibility({ contentVisibilityAuto: true }) ?? false;
    });
    if (!shown) continue;
    await expect(island).not.toHaveAttribute('ssr');
    started += 1;
  }
  expect(started).toBeGreaterThan(5);
  await page.locator('main [data-cite]').filter({ visible: true }).first().click();
  await expect(page.locator('dialog[open]')).toBeVisible();
  await page.keyboard.press('Escape');

  // The titles are searched on the device. The full text needs the connection, and works again once it is back.
  const fullText = page.locator('.palette__kind', { hasText: 'full text' });
  await page.keyboard.press('/');
  const field = page.getByRole('combobox', { name: /^Search pages/ });
  await field.fill('mandate');
  await expect(page.locator('.palette__item').first()).toBeVisible();
  await page.waitForTimeout(500);
  await expect(fullText).toHaveCount(0);
  await context.setOffline(false);
  await field.fill('mandates');
  await expect(fullText.first()).toBeVisible();
  await page.keyboard.press('Escape');
  await context.setOffline(true);

  // A page that was never opened, asked for in the address bar, then by a click.
  await page.goto(`${edge.url}/p/x402/`);
  await expect(page.getByRole('heading', { level: 1, name: 'You are offline' })).toBeVisible();
  expect(new URL(page.url()).pathname).toBe('/p/x402/');
  const links = page.locator('[data-offline-list] a');
  await expect(links).toHaveText(['Home', /AP2/]);
  await links.last().click();
  await expect(page.locator('h1').first()).toContainText('AP2');
  await page.locator('footer a[href="/glossary/"]').click();
  await expect(page.getByRole('heading', { level: 1, name: 'You are offline' })).toBeVisible();
  await expect(page).toHaveURL(`${edge.url}/glossary/`);

  // A connection that comes back while the reader is on the way to a saved page does not take them back.
  await expect(links).toHaveText(['Home', /AP2/]);
  await links.last().evaluate((link: HTMLElement) => {
    link.click();
    window.dispatchEvent(new Event('online'));
  });
  await expect(page.locator('h1').first()).toContainText('AP2');
  await page.goto(`${edge.url}/stack/`);
  await page.goto(`${edge.url}/p/ap2/`);
  await expect(page.locator('h1').first()).toContainText('AP2');
  await page.goto(`${edge.url}/glossary/`);
  await expect(page.getByRole('heading', { level: 1, name: 'You are offline' })).toBeVisible();

  // Back online, the page the reader asked for comes by itself.
  await context.setOffline(false);
  await expect(page.getByRole('heading', { level: 1, name: 'Glossary' })).toBeVisible();
  expect(errors).toEqual([]);
});

test('"Save for offline" keeps the whole site with its search, survives a reload, and "Remove" leaves the opened pages', async ({ page, context }) => {
  await page.goto(`${edge.url}/`);
  await workerInControl(page);
  await expect(footer(page)).toContainText(/Save for offline\s*10 MB/);
  await footer(page).getByRole('button').click();
  await expect(footer(page)).toContainText(/Saving \d+ of 10 MB/);
  await expect(footer(page)).toContainText('Saved for offline', { timeout: 60_000 });
  const { files, pages, other } = list();
  expect(await saved(page, 'atlas-files-1')).toEqual(files.map(([p]) => p).sort());
  expect(await saved(page, 'atlas-pages-1')).toEqual([...pages, ...other].map(([p]) => p).concat('/offline-files.json').sort());

  await context.setOffline(true);
  await page.goto(`${edge.url}/p/ap2/`);
  await expect(page.locator('h1').first()).toContainText('AP2');
  await page.keyboard.press('/');
  await page.getByRole('combobox', { name: /^Search pages/ }).fill('chargeback');
  await expect(page.locator('.palette__kind', { hasText: 'full text' }).first()).toBeVisible();
  await page.keyboard.press('Escape');
  await context.setOffline(false);

  const before = edge.requests.length;
  await page.goto(`${edge.url}/p/ap2/`);
  await expect(footer(page)).toContainText('Saved for offline');
  await page.waitForLoadState('networkidle');
  // The copy is checked against the list, and nothing on it is fetched again.
  const again = edge.requests.slice(before).map((r) => r.path);
  expect(again).toContain('/offline-files.json');
  expect(again.filter((p) => p.startsWith('/_astro/') || p.startsWith('/data/') || p.endsWith('/'))).toEqual(['/p/ap2/']);

  await footer(page).getByRole('button', { name: 'Remove the offline copy' }).click();
  await expect(footer(page)).toContainText(/Save for offline\s*10 MB/);
  await expect.poll(() => saved(page, 'atlas-pages-1')).toEqual(['/', '/offline/', '/p/ap2/']);
  await expect.poll(async () => (await saved(page, 'atlas-files-1')).filter((p) => p.startsWith('/pagefind/'))).toEqual([]);
  await pageSaved(page, '/p/ap2/');
});

test('a download that was stopped leaves nothing behind, and one that was cut off goes on at the next visit', async ({ page, context }) => {
  await page.goto(`${edge.url}/`);
  await workerInControl(page);
  // The largest file holds up the first step long enough to press Stop.
  const slow = [...list().files].sort((a, b) => b[1] - a[1])[0]![0];
  edge.delay(slow, 4_000);
  // Past the moment in which the button takes no second click of a double click.
  const press = async () => {
    await page.waitForTimeout(600);
    await footer(page).getByRole('button').click();
  };
  await press();
  await expect(footer(page)).toContainText(/Saving [1-9]\d* of/);
  await press();
  await expect(footer(page)).toContainText(/Save for offline\s*10 MB/);
  await expect.poll(() => saved(page, 'atlas-pages-1'), { timeout: 15_000 }).toEqual(['/', '/offline/']);
  const core = new Set([...filesOf(DIST, html('/'), '/'), ...filesOf(DIST, html('/offline/'), '/offline/')]);
  await expect.poll(() => saved(page, 'atlas-files-1'), { timeout: 15_000 }).toEqual([...core].sort());

  await press();
  await expect(footer(page)).toContainText(/Saving [1-9]\d* of/);
  await page.close();
  edge.delay(slow, 0);
  const next = await context.newPage();
  await next.goto(`${edge.url}/notes/`);
  await expect(footer(next)).toContainText('Saved for offline', { timeout: 60_000 });
});

test('after a deploy, a returning reader downloads only what has changed', async ({ page, context }) => {
  await page.goto(`${edge.url}/compare/`);
  await workerInControl(page);
  await pageSaved(page, '/compare/');
  await pageSaved(page, '/');

  // A deploy that changes the home page, one of its scripts, and Compare; the old script is gone from the host.
  const script = /\/_astro\/ClientRouter[\w.-]*\.js/.exec(html('/'))?.[0] ?? [...filesOf(DIST, html('/'), '/')].find((f) => f.endsWith('.js'))!;
  const renamed = script.replace(/\.[\w-]{8}\.js$/, '.NEWNEW00.js');
  edge.replace(renamed, readFileSync(join(DIST, script), 'utf8'));
  edge.replace('/', stamp(html('/').replaceAll(script, renamed), 10e6).html);
  edge.replace('/compare/', stamp(html('/compare/').replace('</h1>', ' again</h1>'), 10e6).html);
  edge.replace('/sw.js', readFileSync(join(DIST, 'sw.js'), 'utf8').replace(/const VERSION = '\w+'/, "const VERSION = 'next'"));

  let before = edge.requests.length;
  await page.evaluate(() => navigator.serviceWorker.getRegistration().then((reg) => reg?.update()).then(() => undefined));
  await expect.poll(() => page.evaluate(async () => Boolean((await navigator.serviceWorker.getRegistration())?.waiting))).toBe(true);
  expect(edge.requests.slice(before).map((r) => r.path).sort()).toEqual(['/', renamed, '/offline/', '/sw.js'].sort());

  // The new worker takes over once the old pages are closed and the old worker has finished its work. A page opened
  // before that still belongs to the old one, so a reader who is that quick closes it and comes back.
  await page.close();
  let next!: Page;
  await expect(async () => {
    before = edge.requests.length;
    next = await context.newPage();
    await next.goto(`${edge.url}/compare/`);
    const version = await workerVersion(next);
    if (version !== 'next') await next.close();
    expect(version).toBe('next');
  }).toPass({ timeout: 30_000 });
  // The page that is opened brings its own copy up to date.
  await expect(next.getByRole('heading', { level: 1, name: 'Compare again' })).toBeVisible();
  // The old script goes only if no saved page needs it any more: Compare still names it.
  await expect.poll(() => saved(next, 'atlas-files-1')).toContain(renamed);
  await next.waitForLoadState('networkidle');
  expect(edge.requests.slice(before).map((r) => r.path).filter((p) => /^\/(_astro|data)\//.test(p) || p.endsWith('/'))).toEqual(['/compare/']);

  await context.setOffline(true);
  await next.goto(`${edge.url}/`);
  await expect(next.getByRole('heading', { level: 1, name: 'Atlas' })).toBeVisible();
  await next.goto(`${edge.url}/compare/`);
  await expect(next.getByRole('heading', { level: 1, name: 'Compare again' })).toBeVisible();
});
