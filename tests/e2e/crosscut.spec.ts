/**
 * Cross-cutting pages: compare, stack, controls, glossary, library, methodology.
 * Each page renders, logs no console errors and has no serious or critical axe
 * violations in both themes; the main interactions work.
 * Run on a non-default port, for example:
 *   PLAYWRIGHT_CHANNEL=chrome pnpm exec playwright test tests/e2e/crosscut.spec.ts
 * (the default config previews on 4321; a scratch config may point baseURL elsewhere).
 */
import { expect, test, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

const PAGES = [
  { path: '/compare/', h1: 'Compare' },
  { path: '/stack/', h1: 'Stack' },
  { path: '/controls/', h1: 'Controls' },
  { path: '/glossary/', h1: 'Glossary' },
  { path: '/library/', h1: 'Library' },
  { path: '/methodology/', h1: 'Methodology' },
];

function trackErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  page.on('pageerror', (e) => errors.push(e.message));
  return errors;
}

async function settle(page: Page) {
  await page.waitForLoadState('networkidle');
  // Scroll through so client:visible islands hydrate.
  await page.evaluate(async () => {
    for (let y = 0; y < document.body.scrollHeight; y += 800) {
      window.scrollTo({ top: y, behavior: 'instant' });
      await new Promise((r) => setTimeout(r, 30));
    }
    // Instant, not the site's smooth scrolling: axe must not run while the sticky header still covers a link mid-scroll.
    window.scrollTo({ top: 0, behavior: 'instant' });
  });
  await page.waitForLoadState('networkidle');
  // Web fonts swap in after load; axe must measure the settled layout.
  await page.evaluate(() => document.fonts.ready);
}

for (const { path, h1 } of PAGES) {
  test.describe(path, () => {
    test('renders without console errors', async ({ page }) => {
      const errors = trackErrors(page);
      const res = await page.goto(path);
      expect(res?.status()).toBe(200);
      await expect(page.getByRole('heading', { level: 1, name: h1 })).toBeVisible();
      await settle(page);
      expect(errors).toEqual([]);
    });

    for (const theme of ['dark', 'light'] as const) {
      test(`has no serious or critical axe violations (${theme})`, async ({ page }) => {
        await page.addInitScript((t) => localStorage.setItem('atlas:theme', t), theme);
        await page.goto(path);
        await settle(page);
        const results = await new AxeBuilder({ page })
          .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'])
          .analyze();
        const bad = results.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
        expect(bad.map((v) => `${v.id}: ${v.nodes.slice(0, 3).map((n) => n.target.join(' ')).join(' | ')}`)).toEqual([]);
      });
    }
  });
}

test('compare: filters, citation markers and pick two', async ({ page }) => {
  await page.goto('/compare/');
  await settle(page);
  const matrix = page.locator('.cc-compare');
  // The matrix is static HTML: the island hides rows and columns that the filters leave out.
  const rows = matrix.locator('tbody tr:not([hidden]) th[scope="row"]');
  await expect(rows.first()).toBeVisible();
  const before = await rows.count();
  await matrix.getByLabel('Search cells').fill('who pays (short)');
  await expect(rows).toHaveCount(1);
  await expect(rows).toHaveText('Who pays (short)');
  await matrix.getByLabel('Search cells').fill('');
  await expect(rows).toHaveCount(before);
  // A protocol chip hides and shows its column (on phones the chips fold behind the Filters button).
  const filters = matrix.getByRole('button', { name: /^Filters/ });
  if (await filters.isVisible()) await filters.click();
  const x402 = matrix.getByRole('button', { name: 'x402', exact: true });
  await x402.click();
  await expect(x402).toHaveAttribute('aria-pressed', 'false');
  await expect(matrix.locator('thead th[data-slug="x402"]')).toBeHidden();
  // Group rows span the visible columns only, so no empty column opens beside them.
  const visibleCols = await matrix.locator('thead th[data-slug]:not([hidden])').count();
  await expect(matrix.locator('tr.cc-group th').first()).toHaveAttribute('colspan', String(visibleCols + 1));
  await x402.click();
  await expect(matrix.locator('thead th[data-slug="x402"]')).toBeVisible();
  // Citation markers point at numbered footer entries that exist on the page.
  const href = await matrix.locator('[data-cite]').first().getAttribute('href');
  expect(href).toMatch(/^#src-\d+$/);
  await expect(page.locator(href ?? '#none')).toHaveCount(1);
  // The drawer opening is covered by the CitationDrawer owner's tests: at the time of writing the
  // ClientRouter marks same-page hash clicks as defaultPrevented, which the drawer ignores.
  const diff = page.locator('.cc-diff');
  await diff.scrollIntoViewIfNeeded();
  await expect(page.locator('astro-island:has(.cc-diff__controls)')).not.toHaveAttribute('ssr', /.*/);
  const hide = diff.getByRole('button', { name: /Hide identical rows/ });
  await hide.click();
  await expect(hide).toHaveAttribute('aria-pressed', 'true');
  await expect(diff.locator('.cc-diff-row[data-status="same"]:not([hidden])')).toHaveCount(0);
  await hide.click();
  // Another pair: the tables take the cells of the matrix above.
  await diff.getByLabel('Second protocol').selectOption('ap2');
  await expect(diff.locator('thead th[data-side="b"]').first()).toContainText('AP2');
  await expect(diff.locator('thead th[data-side="b"]').last()).toContainText('AP2');
  const copied = await diff.locator('tbody tr[data-dim="primary-job"] td[data-side="b"] .cc-cell__value').textContent();
  expect(copied).toBe(await page.locator('#mx-ap2--primary-job .cc-cell__value').textContent());
  const statuses = await diff.locator('.cc-diff-row').evaluateAll((els) => els.map((r) => r.getAttribute('data-status')));
  expect(statuses.every((s) => s === 'same' || s === 'different' || s === 'missing')).toBe(true);
});

test('compare: from 2200 px every protocol column shows whole; narrower, the hint names each column that is cut', async ({ page }) => {
  test.skip(test.info().project.name !== 'desktop', 'large monitors only');
  /** The protocol columns that do not show whole between the sticky dimension column and the frame's right edge. */
  const cut = () =>
    page.locator('#cc-mx-frame').evaluate((el) => {
      const f = el.getBoundingClientRect();
      const left = f.left + (el.querySelector('thead th')?.getBoundingClientRect().width ?? 0);
      const right = f.left + el.clientWidth;
      return [...el.querySelectorAll<HTMLElement>('thead th[data-slug]')]
        .filter((th) => {
          const r = th.getBoundingClientRect();
          return Math.min(r.right, right) - Math.max(r.left, left) < r.width - 1;
        })
        .map((th) => th.dataset.name ?? '');
    });
  for (const width of [2200, 2560]) {
    await page.setViewportSize({ width, height: 1300 });
    await page.goto('/compare/');
    await page.locator('#matrix-h').scrollIntoViewIfNeeded();
    await expect(page.locator('astro-island:has(.cc-mx__controls)')).not.toHaveAttribute('ssr', /.*/);
    await expect(page.locator('.cc-mx')).toHaveAttribute('data-fits', '');
    expect(await cut(), `${width} px`).toEqual([]);
    await expect(page.locator('.cc-mx__hint')).toHaveCount(0);
    // The frame stays one screen tall and scrolls down inside itself, so pick two stays a short scroll away.
    const frame = await page.locator('#cc-mx-frame').evaluate((el) => ({ h: el.clientHeight, sh: el.scrollHeight }));
    expect(frame.h, `${width} px`).toBeLessThan(1300);
    expect(frame.sh, `${width} px`).toBeGreaterThan(frame.h);
    await expect(page.locator('#cc-mx-frame')).toHaveAttribute('tabindex', '0');
  }
  // A frame that scrolls neither way is no tab stop; it is one again once it scrolls.
  await page.locator('.cc-compare').getByLabel('Search cells').fill('who pays (short)');
  await expect(page.locator('#cc-mx-frame')).not.toHaveAttribute('tabindex', /.*/);
  await page.locator('.cc-compare').getByLabel('Search cells').fill('');
  await expect(page.locator('#cc-mx-frame')).toHaveAttribute('tabindex', '0');
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/compare/');
  await page.locator('#matrix-h').scrollIntoViewIfNeeded();
  await expect(page.locator('.cc-mx__hint')).toBeVisible();
  const names = await cut();
  expect(names.length).toBeGreaterThan(0);
  const hint = (await page.locator('.cc-mx__hint').textContent()) ?? '';
  if (names.length <= 4) for (const name of names) expect(hint).toContain(name);
  else expect(hint).toContain(`${names.length} more protocols`);
});

test('compare: pick two folds its groups (the first open) with details off, links open a fold, and print shows all', async ({ page }) => {
  await page.goto('/compare/');
  const open = await page.locator('details.cc-diff-group__more').evaluateAll((ds) => ds.map((d) => (d as HTMLDetailsElement).open));
  expect(open.length).toBeGreaterThan(3);
  expect(open).toEqual(open.map((_, i) => i === 0));
  // Each heading names its group and its count; the fold's switch says what it shows.
  await expect(page.locator('#diff-g-mechanics')).toContainText(/Mechanics\s*\d+/);
  await expect(page.locator('#diff-fold-mechanics > summary')).toHaveText(/^Show\s+the \d+ Mechanics dimensions$/, { useInnerText: true });
  // Details start folded with the script; the Details chip shows them.
  const firstDetail = page.locator('.cc-diff-groups .cc-cell__detail').first();
  await expect(firstDetail).toBeHidden();
  await page.locator('.cc-diff__controls').scrollIntoViewIfNeeded();
  await expect(page.locator('astro-island:has(.cc-diff__controls)')).not.toHaveAttribute('ssr', /.*/);
  const details = page.locator('.cc-diff__controls').getByRole('button', { name: 'Details' });
  await expect(details).toHaveAttribute('aria-pressed', 'false');
  await details.click();
  await expect(firstDetail).toBeVisible();
  // The radar values table folds under the charts.
  await expect(page.locator('#radar-values')).not.toHaveAttribute('open', '');
  // A deep link into a closed group, and one to the values table, open their folds and land in view.
  for (const id of ['diff-transports', 'radar-values']) {
    await page.goto(`/compare/#${id}`);
    await expect(page.locator(`#${id}`)).toBeInViewport();
    await expect(page.locator(`#${id}`).locator('xpath=ancestor-or-self::details[1]')).toHaveAttribute('open', '');
  }
  // Print shows every fold's content.
  await page.goto('/compare/');
  await page.emulateMedia({ media: 'print' });
  await expect(page.locator('#diff-biggest-open-question')).toBeVisible();
  await expect(page.locator('#radar-table-cap')).toBeVisible();
});

test('compare: each radar card is one tab stop and the arrow keys read its axes', async ({ page }) => {
  await page.goto('/compare/');
  const card = page.locator('.cc-radar-card').first();
  await card.scrollIntoViewIfNeeded();
  const tabs = card.getByRole('tab');
  await expect(tabs).toHaveCount(6);
  expect(await tabs.evaluateAll((els) => els.filter((e) => (e as HTMLElement).tabIndex === 0).length)).toBe(1);
  await tabs.first().focus();
  await page.keyboard.press('ArrowRight');
  await expect(tabs.nth(1)).toBeFocused();
  await expect(tabs.nth(1)).toHaveAttribute('aria-selected', 'true');
  const panel = await tabs.nth(1).getAttribute('aria-controls');
  await expect(page.locator(`#${panel}`)).toBeVisible();
  await expect(page.locator(`#${panel}`)).toContainText('of 5');
});

test('controls: selecting a cell shows its note in the panel, and Escape closes it', async ({ page }) => {
  await page.goto('/controls/');
  await settle(page);
  const btn = page.locator('.cc-ctrl-btn').first();
  await btn.click();
  await expect(btn).toHaveAttribute('aria-pressed', 'true');
  const panel = page.locator('.cc-ctrl-panel[data-open]');
  await expect(panel.locator('h3')).toBeVisible();
  await expect(panel.locator('.cc-ctrl-panel__note')).not.toBeEmpty();
  await expect(panel.locator('.cc-ctrl-panel__note [data-cite]').first()).toBeAttached();
  await page.keyboard.press('Escape');
  await expect(page.locator('.cc-ctrl-panel[data-open]')).toHaveCount(0);
  await expect(btn).toBeFocused();
  await expect(btn).toHaveAttribute('aria-pressed', 'false');
});

test('compare and library: Reset keeps focus after it clears the filters, and the empty state hands focus to search', async ({ page }) => {
  await page.goto('/compare/');
  await settle(page);
  const matrix = page.locator('.cc-mx__controls');
  await expect(page.locator('astro-island:has(.cc-mx__controls)')).not.toHaveAttribute('ssr', /.*/);
  const search = matrix.getByLabel('Search cells');
  await search.fill('refund');
  const reset = matrix.locator('.cc-reset');
  await reset.focus();
  await page.keyboard.press('Enter');
  await expect(search).toHaveValue('');
  await expect(reset).toBeFocused();
  await expect(reset).toHaveAttribute('aria-disabled', 'true');
  await search.fill('no cell says this');
  await page.locator('.cc-empty button').focus();
  await page.keyboard.press('Enter');
  await expect(search).toBeFocused();

  await page.goto('/library/');
  await settle(page);
  await expect(page.locator('astro-island:has(.cc-lib)')).not.toHaveAttribute('ssr', /.*/);
  await page.getByLabel('Search', { exact: true }).fill('x402');
  const libReset = page.locator('.cc-lib .cc-reset');
  await libReset.focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('.cc-lib-active')).toHaveCount(0);
  await expect(libReset).toBeFocused();
});

test('glossary: anchors exist and the filter narrows the list', async ({ page }) => {
  await page.goto('/glossary/');
  await settle(page);
  const firstId = await page.locator('.cc-gl-term').first().getAttribute('id');
  expect(firstId).toBeTruthy();
  const total = await page.locator('.cc-gl-term').count();
  await page.getByLabel('Search terms').fill('mandate');
  const visible = await page.locator('.cc-gl-term:not([hidden])').count();
  expect(visible).toBeGreaterThan(0);
  expect(visible).toBeLessThan(total);
  // Results are ranked: the exact term comes first, and letters with no match are disabled.
  await expect(page.locator('#gl-results > li h3').first()).toHaveText('Mandate');
  expect(await page.locator('.cc-letters a[aria-disabled="true"]').count()).toBeGreaterThan(0);
  // Clearing the search puts every term back under its letter.
  await page.getByLabel('Search terms').fill('');
  await expect(page.locator('#gl-results > li')).toHaveCount(0);
  await expect(page.locator('.gl-group .cc-gl-term:not([hidden])')).toHaveCount(total);
  // Backtick spans render as code, never as raw backticks.
  expect(await page.locator('.cc-gl-defs').first().evaluate(() => [...document.querySelectorAll('.cc-gl-defs')].some((d) => d.textContent?.includes('`')))).toBe(false);
});

test('glossary on a phone: every letter and Stubs show at once, and a letter link lands clear of the bar', async ({ page }) => {
  test.skip(test.info().project.name !== 'mobile', 'phones only');
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 844 });
    await page.goto('/glossary/');
    const bar = await page.locator('.cc-letters').evaluate((ul) => {
      const box = ul.getBoundingClientRect();
      const links = [...ul.querySelectorAll('a')].map((a) => a.getBoundingClientRect());
      return {
        scrolls: ul.scrollWidth > ul.clientWidth + 1,
        outside: links.filter((r) => r.left < box.left - 0.5 || r.right > box.right + 0.5).length,
        small: links.filter((r) => r.width < 24 || r.height < 24).length,
        rows: new Set(links.map((r) => Math.round(r.top))).size,
      };
    });
    expect(bar, `${width} px`).toEqual({ scrolls: false, outside: 0, small: 0, rows: width >= 368 ? 2 : 3 });
    await page.goto('/glossary/#letter-m');
    await page.locator('#gl-q[data-bound]').waitFor({ state: 'attached' });
    const land = await page.evaluate(() => {
      const b = document.querySelector('.cc-letters-bar')!.getBoundingClientRect();
      return { bar: b.bottom, head: document.getElementById('letter-m')!.getBoundingClientRect().top };
    });
    expect(land.head, `${width} px`).toBeGreaterThanOrEqual(land.bar);
    await expect(page.locator('.cc-letters a[aria-current]')).toHaveText('M');
  }
});

test('library: filters show as chips, and export downloads a BibTeX file', async ({ page }) => {
  await page.goto('/library/');
  await settle(page);
  // The first page is static HTML; a search loads the whole list and the island renders the matches.
  await expect(page.locator('.cc-lib-first .cc-lib-item')).toHaveCount(60);
  await page.getByLabel('Search', { exact: true }).fill('x402');
  await expect(page.locator('.cc-lib-active').getByRole('button', { name: /Remove the filter Search: x402/ })).toBeVisible();
  await expect(page.locator('.cc-lib-first')).toBeHidden();
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Export BibTeX' }).click()]);
  expect(download.suggestedFilename()).toMatch(/\.bib$/);
  await page.getByRole('button', { name: 'Clear all' }).click();
  await expect(page.locator('.cc-lib-first')).toBeVisible();
  await expect(page.locator('.cc-lib-active')).toHaveCount(0);
});

test('methodology: the logs start closed and say their size; a link to a log opens it', async ({ page }) => {
  await page.goto('/methodology/');
  const logs = page.locator('details.cc-log');
  expect(await logs.count()).toBeGreaterThan(3);
  expect(await logs.evaluateAll((els) => els.filter((d) => (d as HTMLDetailsElement).open).length)).toBe(0);
  await expect(page.locator('#blocked-log .cc-log__size')).toHaveText(/^\d+ entr(y|ies)$/);
  await page.locator('.cc-jump a[href="#blocked"]').click();
  await expect(page.locator('#blocked-log')).toHaveAttribute('open', '');
  await page.goto('/methodology/#conflicts');
  await expect(page.locator('#conflicts-log')).toHaveAttribute('open', '');
});

for (const theme of ['dark', 'light'] as const) {
  test(`methodology: no serious or critical axe violations with every log open (${theme})`, async ({ page }) => {
    await page.addInitScript((t) => localStorage.setItem('atlas:theme', t), theme);
    await page.goto('/methodology/');
    await settle(page);
    await page.evaluate(() => document.querySelectorAll<HTMLDetailsElement>('main details').forEach((d) => (d.open = true)));
    // The opened logs lay out, and their scroll words settle whether they are tab stops, before axe measures.
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
    // Long URLs wrap at their slashes and hyphens: no link holds a scrolling span.
    await expect(page.locator('main a .cc-scrollword')).toHaveCount(0);
    const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
    const bad = results.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
    expect(bad.map((v) => `${v.id}: ${v.nodes.slice(0, 3).map((n) => n.target.join(' ')).join(' | ')}`)).toEqual([]);
  });
}

test('controls on a phone: every stage chip shows at once and takes focus in view', async ({ page }) => {
  test.skip(test.info().project.name !== 'mobile', 'the stage chips show on phones only');
  for (const width of [320, 390]) {
    await page.setViewportSize({ width, height: 844 });
    await page.goto('/controls/');
    const row = page.locator('.cc-points__stages');
    await expect(row).toBeVisible();
    // The chips wrap into rows: the row never scrolls sideways, so no chip hides past its edge.
    expect(await row.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
    const chips = row.locator('[data-stage]');
    const n = await chips.count();
    expect(n).toBe(5);
    await chips.first().focus();
    for (let i = 0; i < n; i++) {
      const box = await page.evaluate(() => {
        const r = (document.activeElement as HTMLElement).getBoundingClientRect();
        return { left: r.left, right: r.right, stage: (document.activeElement as HTMLElement).dataset.stage ?? '' };
      });
      expect(box.stage, `chip ${i + 1} has focus`).not.toBe('');
      expect(box.left).toBeGreaterThanOrEqual(0);
      expect(box.right).toBeLessThanOrEqual(width);
      if (i < n - 1) await page.keyboard.press('Tab');
    }
  }
});

test('stack on a phone: a map block that takes keyboard focus comes clear of the sticky layer column', async ({ page }) => {
  test.skip(test.info().project.name !== 'mobile', 'the map scrolls sideways on phones only');
  await page.setViewportSize({ width: 320, height: 844 });
  await page.goto('/stack/');
  const frame = page.locator('.cc-stackmap[role="region"]');
  await expect(frame).toBeVisible();
  expect(await frame.evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true);
  await frame.focus();
  // Every stop inside the map (the protocol header links, then the blocks) until focus leaves it.
  let blocks = 0;
  for (let i = 0; i < 80; i++) {
    await page.keyboard.press('Tab');
    const box = await page.evaluate(() => {
      const el = document.activeElement as HTMLElement;
      const map = el.closest<HTMLElement>('.cc-stackmap');
      if (!map || el === map) return null;
      const cell = el.closest('td, th');
      const lead = cell?.parentElement instanceof HTMLTableRowElement ? cell.parentElement.cells[0] : undefined;
      const sticky = !!lead && lead !== cell && getComputedStyle(lead).position === 'sticky';
      const f = map.getBoundingClientRect();
      const r = el.getBoundingClientRect();
      return { name: el.getAttribute('aria-label') ?? el.textContent?.trim() ?? '', block: el.matches('.cc-stack-block'), left: r.left, right: r.right, column: sticky ? lead!.getBoundingClientRect().right : f.left, frameRight: f.right };
    });
    if (!box) break;
    if (box.block) blocks++;
    expect(box.left, `${box.name}: clear of the sticky column`).toBeGreaterThanOrEqual(box.column - 1);
    expect(box.right, `${box.name}: inside the frame`).toBeLessThanOrEqual(box.frameRight + 1);
  }
  expect(blocks).toBeGreaterThan(3);
});

test('stack: the map is one table whose blocks open the protocol page', async ({ page }) => {
  await page.goto('/stack/');
  await expect(page.getByRole('table')).toHaveCount(1);
  await expect(page.getByRole('table')).toBeVisible();
  const block = page.locator('.cc-stack-block[href^="/p/"]').first();
  await expect(block).toBeVisible();
  const href = (await block.getAttribute('href')) ?? '';
  await block.click();
  await expect(page).toHaveURL(new RegExp(`${href.replace(/\//g, '\\/')}$`));
});
