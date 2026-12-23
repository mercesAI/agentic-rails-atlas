import { expect, test, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

/**
 * Hub pages: timeline, personas, orbit, learn, notes, what's new.
 * Each page renders, logs no console errors and has no serious or critical
 * axe violations; a few interactions are checked on top.
 */
const PAGES = [
  { path: '/timeline/', h1: 'Timeline' },
  { path: '/personas/', h1: 'Personas' },
  { path: '/personas/consumer/', h1: 'Delegating consumer' },
  { path: '/personas/researcher/', h1: 'Academic researcher' },
  { path: '/orbit/', h1: 'Orbit' },
  { path: '/orbit/erc-3643/', h1: 'ERC-3643' },
  { path: '/scenarios/', h1: 'Scenarios' },
  { path: '/learn/', h1: 'Learn' },
  { path: '/notes/', h1: 'Notes' },
  { path: '/whats-new/', h1: "What's new" },
];

for (const p of PAGES) {
  test.describe(p.path, () => {
    test('renders without console errors', async ({ page }) => {
      const errors: string[] = [];
      page.on('console', (m) => {
        if (m.type() === 'error') errors.push(m.text());
      });
      page.on('pageerror', (e) => errors.push(e.message));
      await page.goto(p.path);
      await expect(page.locator('h1')).toContainText(p.h1);
      await page.waitForLoadState('networkidle');
      expect(errors).toEqual([]);
    });

    test('has no serious or critical axe violations', async ({ page }) => {
      await page.goto(p.path);
      await page.waitForLoadState('networkidle');
      const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
      const bad = results.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
      expect(bad.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).slice(0, 3).join(' | ')}`)).toEqual([]);
    });
  });
}

test('timeline switches to the list view and filters by search', async ({ page }) => {
  await page.goto('/timeline/');
  await expect(page.locator('.tl-marker').first()).toBeVisible();
  // The controls start once the event file has loaded.
  await expect(page.locator('.tl[data-ready]')).toBeAttached();
  await page.getByRole('button', { name: 'List', exact: true }).click();
  await expect(page.locator('.tl-list .tl-event').first()).toBeVisible();
  await page.getByRole('button', { name: 'All years' }).click();
  await page.getByLabel('Search events').fill('zzzz-no-match');
  await expect(page.getByText('No events match these filters.')).toBeVisible();
});

test('persona heatmap uses text values', async ({ page }) => {
  await page.goto('/personas/');
  const cells = page.locator('.heatmap tbody td');
  expect(await cells.count()).toBeGreaterThan(19 * 4);
  const texts = await cells.allInnerTexts();
  for (const t of texts) expect(['High', 'Medium', 'Low', 'None', 'No data yet']).toContain(t.trim());
  // The legend names only the levels the matrix shows.
  const shown = new Set(texts.map((t) => t.trim()));
  const legend = (await page.locator('.hm-legend strong').allInnerTexts()).map((t) => t.trim());
  expect(new Set(legend)).toEqual(shown);
});

test('on a phone, every persona matrix cell that takes keyboard focus shows whole, clear of the sticky names', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/personas/');
  const wrap = page.locator('.table-wrap.heatmap');
  // The matrix scrolls sideways here, so it is a tab stop: start from it.
  await expect(wrap).toHaveAttribute('tabindex', '0');
  await wrap.focus();
  const links = await wrap.locator('a[href]').count();
  let cells = 0;
  for (let i = 0; i < links; i++) {
    await page.keyboard.press('Tab');
    const stop = await page.evaluate(() => {
      const a = document.activeElement as HTMLElement;
      const frame = a.closest('.heatmap');
      if (!frame || !a.closest('td')) return null;
      const box = a.getBoundingClientRect();
      const names = frame.querySelector('tbody th')!.getBoundingClientRect();
      const view = frame.getBoundingClientRect();
      // The tile monograms in the header never run into the next column either.
      const tiles = [...frame.querySelectorAll('thead .monogram')].map((m) => m.getBoundingClientRect());
      const overlap = Math.max(0, ...tiles.slice(1).map((t, j) => tiles[j]!.right - t.left));
      return { left: box.left, right: box.right, start: names.right, end: view.right, overlap };
    });
    if (!stop) continue;
    cells += 1;
    expect(stop.left, `stop ${i + 1} starts under the names`).toBeGreaterThanOrEqual(stop.start - 1);
    expect(stop.right, `stop ${i + 1} is cut at the frame edge`).toBeLessThanOrEqual(stop.end + 1);
    expect(stop.overlap).toBeLessThanOrEqual(0.5);
  }
  expect(cells).toBeGreaterThan(19 * 4);
});

test('a persona page jumps to each seat from its seat strip, collapsed seats included', async ({ page }) => {
  await page.goto('/personas/researcher/');
  const links = page.getByRole('navigation', { name: 'Seats on each protocol' }).getByRole('link');
  await expect(links).toHaveCount(8);
  for (const href of await links.evaluateAll((els) => els.map((e) => e.getAttribute('href') ?? ''))) {
    await expect(page.locator(href), href).toHaveCount(1);
  }
  await expect(page.locator('.seat-none li')).toHaveCount(8);
});

test('a scenario row opens its page from anywhere on it, and its protocol chips stay clickable above it', async ({ page }) => {
  await page.goto('/scenarios/');
  const row = page.locator('.scn-row').first();
  const link = row.locator('.row__link');
  await expect(link).toHaveAttribute('href', /^\/scenarios\/[a-z0-9-]+\/$/);
  const chip = row.locator('.scn-row__chips a').first();
  const href = await chip.getAttribute('href');
  await chip.click();
  await expect(page).toHaveURL(new RegExp(`${href}$`));
  await page.goto('/scenarios/');
  // The summary is under the link's target, so the pointer goes to its place, not to the element.
  const target = await link.getAttribute('href');
  await row.locator('.row__text').scrollIntoViewIfNeeded();
  const box = (await row.locator('.row__text').boundingBox())!;
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await expect(page).toHaveURL(new RegExp(`${target}$`));
});

test('orbit rows link to mini pages or external primary sources', async ({ page }) => {
  await page.goto('/orbit/');
  // The name of an item with a page is a link; any other name is plain text.
  await expect(page.locator('.orbit-row[data-starred] .row__link[href="/orbit/erc-3643/"]')).toHaveCount(1);
  expect(await page.locator('.orbit-row[data-starred]').count()).toBe(await page.locator('.orbit-row .row__link').count());
  await expect(page.locator('.orbit-row:not([data-starred]) .row__name a')).toHaveCount(0);
  const external = page.locator('.orbit-row__link a.ext');
  expect(await external.count()).toBeGreaterThan(0);
  await expect(external.first()).toHaveAttribute('rel', /external/);
  await page.goto('/orbit/erc-3643/');
  await expect(page.locator('table').first()).toContainText('ERC-8004');
  await expect(page.getByRole('heading', { name: /come from T-REX/i })).toBeVisible();
});

/** Dates (YYYY-MM-DD) in `main` whose characters sit on more than one line. */
const splitDates = (page: Page) =>
  page.evaluate(() => {
    const out: string[] = [];
    const walk = document.createTreeWalker(document.querySelector('main')!, NodeFilter.SHOW_TEXT);
    for (let n = walk.nextNode(); n; n = walk.nextNode()) {
      for (const m of (n as Text).data.matchAll(/\d{4}-\d{2}-\d{2}/g)) {
        const r = document.createRange();
        r.setStart(n, m.index);
        r.setEnd(n, m.index + 10);
        const tops = new Set([...r.getClientRects()].filter((x) => x.width > 0.5).map((x) => Math.round(x.top)));
        if (tops.size > 1) out.push(m[0]);
      }
    }
    return out;
  });

test('dates stay whole in orbit notes and relation tables, persona seats and scenario rows on a narrow phone', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 800 });
  for (const path of ['/orbit/web-bot-auth/', '/orbit/mcp/', '/orbit/chatgpt-wallet/', '/personas/network/', '/personas/ai-platform/', '/scenarios/']) {
    await page.goto(path);
    expect(await splitDates(page), path).toEqual([]);
  }
  // A clamped scenario summary never ends inside a date: every date in one is a <time>, laid out as one box.
  const loose = await page.locator('.scn-row__summary').evaluateAll((ps) => {
    let n = 0;
    for (const p of ps) {
      const walk = document.createTreeWalker(p, NodeFilter.SHOW_TEXT);
      for (let t = walk.nextNode(); t; t = walk.nextNode()) if (!t.parentElement?.closest('time') && /\d{4}-\d{2}-\d{2}/.test(t.textContent ?? '')) n += 1;
    }
    return n;
  });
  expect(loose).toBe(0);
  expect(await page.locator('.scn-row__summary time').evaluateAll((ts) => ts.every((t) => getComputedStyle(t).display === 'inline-block'))).toBe(true);
});

test('orbit notes start folded, open in place and carry no copy-link buttons', async ({ page }) => {
  await page.goto('/orbit/');
  const note = page.locator('details.orbit-row__note').first();
  await expect(note).not.toHaveAttribute('open', '');
  await expect(note.locator('summary')).toHaveText(/Read the note .*\(\d+ words\)/);
  await note.locator('summary').click();
  await expect(note).toHaveAttribute('open', '');
  await expect(note.locator('.orbit-row__body')).toBeVisible();
  await expect(page.locator('.orbit-rows .copy-link')).toHaveCount(0);
  // Relation chips show short names and carry the full name for assistive technology.
  const chip = page.locator('.orbit-row__rel a[href="/p/visa-tap/"]').first();
  await expect(chip).toHaveAccessibleName(/^Visa TAP \(Visa Trusted Agent Protocol\)$/);
});

test('learn checklist progress survives a reload', async ({ page }) => {
  await page.goto('/learn/');
  const box = page.locator('#learn-f-http-402');
  await expect(box).toHaveAccessibleName(/^Done: HTTP 402/);
  // A box checked before the island hydrates and binds its handler is not saved.
  await page.locator('astro-island[component-url*="LearnPath"]:not([ssr])').first().waitFor({ state: 'attached' });
  await box.check();
  await page.reload();
  await expect(page.locator('#learn-f-http-402')).toBeChecked();
  await expect(page.locator('#level-3')).toBeVisible();
});

test('a learn quiz gate opens its quiz in its own row and moves focus to the quiz heading', async ({ page }) => {
  await page.goto('/learn/');
  await page.locator('astro-island[component-url*="LearnPath"]:not([ssr])').first().waitFor({ state: 'attached' });
  const gate = page.locator('.learn-gate').first();
  const open = gate.getByRole('button', { name: 'Take the quiz here' });
  // No control points at a panel that does not exist yet.
  await expect(open).not.toHaveAttribute('aria-controls', /./);
  await open.click();
  const panel = gate.locator('.learn-quiz');
  await expect(panel).toBeVisible();
  await expect(gate.getByRole('button', { name: 'Close quiz' })).toHaveAttribute('aria-controls', (await panel.getAttribute('id')) ?? 'missing');
  await expect(panel.locator('h4')).toBeFocused();
  // The panel rises in; measure where it settles.
  await panel.evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)));
  const row = await gate.locator('.learn-gate__row').boundingBox();
  const box = await panel.boundingBox();
  expect(Math.abs(box!.y - (row!.y + row!.height))).toBeLessThan(4);
  const dangling = await page.evaluate(() =>
    [...document.querySelectorAll('[aria-controls]')].filter((el) => !document.getElementById(el.getAttribute('aria-controls') ?? '')).length,
  );
  expect(dangling).toBe(0);
});

test('notes page lists, searches and deletes stored notes', async ({ page }) => {
  await page.addInitScript(() => {
    if (sessionStorage.getItem('seeded')) return;
    sessionStorage.setItem('seeded', '1');
    localStorage.setItem(
      'atlas:notes',
      JSON.stringify({
        'x402/b-explanation': { text: 'Facilitator pays gas', updated: '2026-10-10T10:00:00Z' },
        'ap2/flags': { text: 'Check mandate expiry', updated: '2026-10-11T10:00:00Z' },
      }),
    );
  });
  await page.goto('/notes/');
  await expect(page.locator('.note-row')).toHaveCount(2);
  // Edit puts the caret in the note's editor.
  await page.getByRole('button', { name: /^Edit/ }).first().click();
  await expect(page.locator('.note-row textarea')).toBeFocused();
  await page.getByRole('button', { name: 'Cancel' }).click();
  await page.getByLabel('Search notes').fill('gas');
  await expect(page.locator('.note-row')).toHaveCount(1);
  await page.getByRole('button', { name: /Delete/ }).click();
  await page.getByRole('button', { name: 'Confirm delete' }).click();
  await page.getByLabel('Search notes').fill('');
  await expect(page.locator('.note-row')).toHaveCount(1);
});

test('the notes page without notes offers a first note and an import', async ({ page }) => {
  await page.goto('/notes/');
  const empty = page.locator('.notes-empty');
  await expect(empty).toBeVisible();
  await expect(empty.getByRole('link', { name: /Write a note on the .+ page/ })).toHaveAttribute('href', /\/p\/[a-z0-9-]+\/#t-notes$/);
  await expect(empty.getByRole('button', { name: 'Import a file' })).toBeVisible();
});
