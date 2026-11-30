import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

/**
 * The timeline and what's new pages: first screen, the marker panel, the keyboard model of the lanes, the chip
 * filters, deep links into a lane or a folded day, the weight of the timeline island, and both themes in axe.
 */

/** The island has started and its event data has loaded, so the controls are live. */
async function ready(page: Page) {
  await page.locator('.tl[data-ready]').waitFor();
}

const wide = (page: Page) => (page.viewportSize()?.width ?? 0) >= 1200;
const narrow = (page: Page) => (page.viewportSize()?.width ?? 0) < 900;

/** Below 900 px the chip rows and the zoom fold behind the Filters button. */
async function openFilters(page: Page) {
  const btn = page.locator('.tl-filters-btn');
  if (narrow(page) && (await btn.getAttribute('aria-expanded')) !== 'true') await btn.click();
}

/**
 * Tabs from the first chip of a row to its last and checks that every chip that takes focus shows whole, clear of the
 * row's edge fades (on phones a row keeps one line and scrolls sideways). Returns the number of chips visited.
 */
async function tabThroughChipRow(page: Page, first: string): Promise<number> {
  const start = page.locator(first).first();
  await start.focus();
  await start.evaluate((el) => el.closest('.tl-chips__list')?.setAttribute('data-test-row', ''));
  let visited = 0;
  for (;;) {
    const box = await page.evaluate(() => {
      const chip = document.activeElement as HTMLElement | null;
      const row = chip?.closest<HTMLElement>('.tl-chips__list[data-test-row]');
      if (!chip || !row) {
        document.querySelector('[data-test-row]')?.removeAttribute('data-test-row');
        return null;
      }
      const r = chip.getBoundingClientRect();
      const l = row.getBoundingClientRect();
      const fadeStart = parseFloat(getComputedStyle(row).paddingLeft) - 4;
      return { text: chip.innerText.trim(), left: r.left - l.left, right: l.right - r.right, fadeStart, scrolls: row.scrollWidth > row.clientWidth };
    });
    if (!box) return visited;
    visited += 1;
    if (box.scrolls) {
      // The left fade ends where the 2 px ring (2 px outside the chip) starts; the right fade is 2rem wide.
      expect(box.left, `${box.text}: left edge`).toBeGreaterThanOrEqual(box.fadeStart + 3.5);
      expect(box.right, `${box.text}: right edge`).toBeGreaterThanOrEqual(32 + 3.5);
    }
    await page.keyboard.press('Tab');
  }
}

test.describe('/timeline/', () => {
  test('the chart starts on the first screen, fitted to its events', async ({ page }) => {
    await page.goto('/timeline/');
    const height = page.viewportSize()?.height ?? 0;
    const top = await page.locator('.tl-chart').evaluate((el) => el.getBoundingClientRect().top);
    // Desktop: in the upper two thirds of the screen; phones: with at least two lanes above the fold.
    expect(top).toBeLessThan(height * (narrow(page) ? 0.85 : 0.65));
    await ready(page);
    // The axis ends one month after the last event shown, so a single late event leaves no blank year.
    const last = (await page.locator('.tl-status time').last().getAttribute('datetime')) ?? '';
    const end = (await page.locator('.tl-chart').getAttribute('data-axis-end')) ?? '';
    const months = (s: string) => Number(s.slice(0, 4)) * 12 + Number(s.slice(5, 7));
    expect(months(end) - months(last)).toBe(1);
  });

  test('the island carries a summary, not the whole timeline', async ({ page }) => {
    await page.goto('/timeline/');
    const props = (await page.locator('astro-island[component-url*="TimelineExplorer"]').getAttribute('props')) ?? '';
    expect(props.length).toBeGreaterThan(1_000);
    expect(props.length).toBeLessThan(40_000);
    expect(props).toContain('timeline-events.');
  });

  test('a marker shows its events in the panel', async ({ page }) => {
    await page.goto('/timeline/');
    await ready(page);
    const marker = page.locator('#lane-x402 .tl-marker[tabindex="0"]');
    const label = (await marker.getAttribute('aria-label')) ?? '';
    const n = Number(/: (\d+) events?/.exec(label)?.[1]);
    await marker.click();
    await expect(marker).toHaveAttribute('aria-pressed', 'true');
    const heading = page.locator('#tl-panel-h');
    await expect(heading).toHaveText(/^x402, \d{4}-\d{2}$/);
    await expect(page.locator('.tl-panel__list > li')).toHaveCount(n);
    if (wide(page)) {
      // Beside the chart the panel is already in view: focus stays on the marker.
      await expect(marker).toBeFocused();
      await expect(heading).toBeInViewport();
    } else {
      // Below 1200 px the panel scrolls into view and focus moves to its heading; Back returns to the marker.
      await expect(heading).toBeFocused();
      await expect(heading).toBeInViewport();
      await page.getByRole('button', { name: 'Back to the marker' }).click();
      await expect(marker).toBeFocused();
    }
  });

  test('each lane is one tab stop and the arrow keys move between markers', async ({ page }) => {
    await page.goto('/timeline/');
    await ready(page);
    const rows = await page.locator('.tl-row').count();
    await expect(page.locator('.tl-marker[tabindex="0"]')).toHaveCount(rows);
    const start = page.locator('#lane-x402 .tl-marker[tabindex="0"]');
    await start.focus();
    const first = await start.getAttribute('data-key');
    await page.keyboard.press('ArrowLeft');
    const left = page.locator(':focus');
    await expect(left).toHaveClass(/tl-marker/);
    expect(await left.getAttribute('data-key')).not.toBe(first);
    expect(await left.getAttribute('data-key')).toMatch(/^x402::/);
    await page.keyboard.press('ArrowDown');
    expect(await page.locator(':focus').getAttribute('data-key')).toMatch(/^visa-tap::/);
    // The lane remembers the marker that had focus: it is the lane's tab stop now.
    await expect(page.locator('#lane-visa-tap .tl-marker[tabindex="0"]')).toBeFocused();
  });

  test('lane chips filter the chart and Reset brings every lane back', async ({ page }) => {
    await page.goto('/timeline/');
    await ready(page);
    const all = await page.locator('.tl-row').count();
    await openFilters(page);
    const chip = page.locator('.tl-chips--lanes .tl-chip', { hasText: /^x402/ });
    await chip.click();
    await expect(chip).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('.tl-row')).toHaveCount(1);
    await expect(page.locator('.tl-filters-btn')).toContainText('(1 active)');
    await page.locator('.tl-reset').click();
    await expect(page.locator('.tl-row')).toHaveCount(all);
    await expect(page.locator('.tl-reset')).toBeDisabled();
    // From the keyboard, Reset keeps focus once it has nothing left to reset (it is aria-disabled, not disabled).
    await chip.click();
    await page.locator('.tl-reset').focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('.tl-row')).toHaveCount(all);
    await expect(page.locator('.tl-reset')).toBeFocused();
  });

  test('a lane link selects that lane over all years', async ({ page }) => {
    await page.goto('/timeline/#lane-Prehistory');
    await ready(page);
    await expect(page.locator('.tl-row')).toHaveCount(1);
    await expect(page.locator('#lane-Prehistory')).toBeVisible();
    await expect(page.getByRole('button', { name: 'All years' })).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('.tl-chart')).toHaveAttribute('data-mode', 'year');
  });

  test('the list view pages its events', async ({ page }) => {
    await page.goto('/timeline/');
    await ready(page);
    await page.getByRole('button', { name: 'List', exact: true }).click();
    await expect(page.locator('.tl-list .tl-event')).toHaveCount(60);
    await page.locator('.tl-list__more').click();
    await expect(page.locator('.tl-list .tl-event')).toHaveCount(120);
  });

  test('no sideways scroll at 320 px with the filters open', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 800 });
    await page.goto('/timeline/');
    await ready(page);
    await openFilters(page);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  });

  test('pressing a lane chip leaves the toolbar and the chip row where they are', async ({ page }) => {
    test.skip(test.info().project.name !== 'desktop', 'the one-row toolbar is a desktop layout');
    for (const width of [1440, 1920]) {
      await page.setViewportSize({ width, height: 1000 });
      await page.goto('/timeline/');
      await ready(page);
      const chip = page.locator('.tl-chips--lanes .tl-chip', { hasText: /^x402/ });
      const top = async () => chip.evaluate((el) => Math.round(el.getBoundingClientRect().top));
      const before = await top();
      await chip.click();
      await expect(chip).toHaveAttribute('aria-pressed', 'true');
      await expect(page.locator('.tl-filters-btn')).toContainText('(1 active)');
      expect(await top(), `chip row at ${width} px after a press`).toBe(before);
      await chip.click();
      await expect(chip).toHaveAttribute('aria-pressed', 'false');
      expect(await top(), `chip row at ${width} px after the press is undone`).toBe(before);
    }
  });

  test('on a phone every filter chip shows whole when Tab reaches it', async ({ page }) => {
    test.skip(test.info().project.name !== 'mobile', 'the chip rows scroll sideways on phones only');
    for (const width of [390, 320]) {
      await page.setViewportSize({ width, height: 844 });
      await page.goto('/timeline/');
      await ready(page);
      await openFilters(page);
      for (const row of ['tl-f-lanes', 'tl-f-kinds', 'tl-f-conf']) {
        expect(await tabThroughChipRow(page, `[aria-labelledby="${row}"] .tl-chip:not(:disabled)`)).toBeGreaterThan(1);
      }
    }
  });
});

test.describe('/whats-new/', () => {
  test('one section per day, lane chips filter the days', async ({ page }) => {
    await page.goto('/whats-new/');
    const days = page.locator('.wn-days').first().locator('.wn-day');
    expect(await days.count()).toBeGreaterThan(3);
    await expect(days.first().locator('h3 time')).toHaveAttribute('datetime', /^\d{4}-\d{2}-\d{2}$/);
    // The status line speaks only while a lane filter is on (the header gives the total).
    const status = page.locator('[data-wn-status]');
    await expect(status).toHaveText('');
    await page.locator('button[data-wn-lane="x402"]').click();
    await expect(status).toHaveText(/^Showing \d+ of \d+ events, from 1 lane\.$/);
    const lanes = await page.locator('.wn-days .tl-event:visible').evaluateAll((els) => [...new Set(els.map((e) => e.getAttribute('data-lane')))]);
    expect(lanes).toEqual(['x402']);
    await page.getByRole('button', { name: 'Show every lane' }).click();
    await expect(status).toHaveText('');
    await expect(page.locator('button[data-wn-lane="x402"]')).toHaveAttribute('aria-pressed', 'false');
  });

  test('older days fold behind Show older and open for a link', async ({ page }) => {
    await page.goto('/whats-new/');
    const fold = page.locator('details[data-wn-older]');
    await expect(fold).not.toHaveAttribute('open', '');
    expect(await fold.locator('summary').innerText()).toMatch(/^Show older\s*\(\d+\)$/);
    const id = await fold.locator('.wn-day').first().getAttribute('id');
    await page.goto(`/whats-new/#${id}`);
    await expect(page.locator('details[data-wn-older]')).toHaveAttribute('open', '');
    await expect(page.locator(`#${id} h3`)).toBeInViewport();
  });

  test('repository dates stay on one line and carry no new mark', async ({ page }) => {
    await page.goto('/whats-new/');
    await expect(page.locator('.wn-mark')).toHaveCount(0);
    const lines = await page.locator('.wn-repos time').evaluateAll((els) => els.map((e) => e.getClientRects().length));
    expect(lines.length).toBeGreaterThan(10);
    expect(lines.every((n) => n === 1)).toBe(true);
  });

  test('no sideways scroll at 320 px', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 800 });
    await page.goto('/whats-new/');
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  });

  test('on a phone every lane chip shows whole when Tab reaches it', async ({ page }) => {
    test.skip(test.info().project.name !== 'mobile', 'the chip row scrolls sideways on phones only');
    for (const width of [390, 320]) {
      await page.setViewportSize({ width, height: 844 });
      await page.goto('/whats-new/');
      await page.locator('[data-wn][data-wn-ready]').waitFor();
      const chips = await page.locator('button[data-wn-lane]').count();
      expect(await tabThroughChipRow(page, 'button[data-wn-lane]')).toBe(chips);
    }
  });
});

for (const theme of ['light', 'dark'] as const) {
  for (const path of ['/timeline/', '/whats-new/']) {
    test(`${path} has no serious or critical axe violations (${theme})`, async ({ page }) => {
      await page.addInitScript((t) => localStorage.setItem('atlas:theme', t), theme);
      await page.goto(path);
      if (path === '/timeline/') await ready(page);
      await page.waitForLoadState('networkidle');
      const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
      const bad = results.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
      expect(bad.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).slice(0, 3).join(' | ')}`)).toEqual([]);
    });
  }
}
