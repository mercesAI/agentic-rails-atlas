/**
 * Scenario pages: each renders and hydrates its flow player without a console or page error. The
 * player's step title is an h3 there, and a copy-link button added to it before hydration made React
 * discard the server render (error #418) on three of the eight pages; the protocol-page checks never saw it.
 */
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';

const DIR = join('dist', 'scenarios');
const slugs = existsSync(DIR) ? readdirSync(DIR).filter((d) => existsSync(join(DIR, d, 'index.html'))) : [];

test.describe('scenario pages', () => {
  test.skip(slugs.length === 0, 'no built scenario pages');

  for (const slug of slugs) {
    test(`${slug}: hydrates the flow player without console errors`, async ({ page }) => {
      const errors: string[] = [];
      page.on('console', (m) => {
        if (m.type() === 'error') errors.push(m.text());
      });
      page.on('pageerror', (e) => errors.push(e.message));
      await page.goto(`/scenarios/${slug}/`);
      const player = page.locator('.fp').first();
      if (await player.count()) {
        await player.scrollIntoViewIfNeeded();
        await page.locator('astro-island[component-url*="FlowPlayer"]:not([ssr])').first().waitFor({ state: 'attached' });
        await expect(player.locator('.fp__count')).toContainText('Step 1 of');
      }
      await page.waitForLoadState('networkidle');
      expect(errors).toEqual([]);
    });
  }

  test('from 1100 px a sticky rail lists the sections, marks the one being read, and every link lands', async ({ page }) => {
    test.skip(test.info().project.name !== 'desktop', 'the rail shows from 1100 px');
    await page.goto(`/scenarios/${slugs[0]}/`);
    const rail = page.locator('.scn__rail');
    await expect(rail).toBeVisible();
    // Beside the body, not under it, and it fits the screen at 1440 x 900.
    const [railBox, bodyBox] = [await rail.boundingBox(), await page.locator('.scn__prose').boundingBox()];
    expect(railBox!.x).toBeGreaterThan(bodyBox!.x + bodyBox!.width);
    expect(await rail.evaluate((r) => r.scrollHeight <= r.clientHeight + 1)).toBe(true);
    const hrefs = await rail.locator('.scn-rail__toc a').evaluateAll((as) => as.map((a) => a.getAttribute('href') ?? ''));
    expect(hrefs.length).toBeGreaterThan(5);
    for (const href of hrefs) await expect(page.locator(href), href).toHaveCount(1);
    // Jump to the third section: the rail stays in view and marks it.
    await rail.locator('.scn-rail__toc a').nth(2).click();
    await expect(rail.locator('.scn-rail__toc a').nth(2)).toHaveAttribute('aria-current', 'location');
    await expect(rail).toBeInViewport();
  });

  test('below 1100 px the rail is not shown', async ({ page }) => {
    test.skip(test.info().project.name !== 'mobile', 'phones');
    await page.goto(`/scenarios/${slugs[0]}/`);
    await expect(page.locator('.scn__rail')).toBeHidden();
  });

  test('the step table folds under its key, opens for a link and prints open', async ({ page }) => {
    await page.goto(`/scenarios/${slugs[0]}/`);
    const fold = page.locator('details.scn__fold');
    await expect(fold).not.toHaveAttribute('open', '');
    await expect(fold.locator('summary')).toContainText(/Show the step table\s*\d+ steps/, { useInnerText: true });
    await page.goto(`/scenarios/${slugs[0]}/#scn-legend-cap`);
    await expect(fold).toHaveAttribute('open', '');
    await expect(page.locator('#scn-legend-cap')).toBeInViewport();
    await page.goto(`/scenarios/${slugs[0]}/`);
    await page.emulateMedia({ media: 'print' });
    await expect(page.locator('.scn__legend tbody tr').first()).toBeVisible();
    await expect(page.locator('.scn__rail')).toBeHidden();
  });
});
