import { expect, test, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

const MODES = ['Constellation', 'Layers', 'Rails map', 'Timeline'] as const;

/** The island hydrates when it scrolls into view (client:visible), so bring it on screen first. */
async function hydrated(page: Page) {
  await page.locator('.universe').first().scrollIntoViewIfNeeded();
  await page.waitForFunction(() => {
    const el = document.querySelector('astro-island[component-url*="BubbleUniverse"]');
    return Boolean(el && !el.hasAttribute('ssr'));
  });
}

async function protocolSlugs(page: Page): Promise<string[]> {
  const hrefs = await page.locator('.protocol-list .protocol-list__link').evaluateAll((els) =>
    els.map((e) => e.getAttribute('href') ?? ''),
  );
  return hrefs.map((h) => h.replace(/^\/p\/|\/$/g, ''));
}

async function axeSerious(page: Page) {
  const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
  return results.violations
    .filter((v) => v.impact === 'serious' || v.impact === 'critical')
    .map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`);
}

async function shortcutsReady(page: Page) {
  await page.locator('dialog.command-palette[data-shortcuts="ready"]').waitFor({ state: 'attached' });
}

test.describe('home universe (desktop)', () => {
  test.skip(({ viewport }) => (viewport?.width ?? 0) < 710, 'desktop canvas only');

  test('renders one bubble per protocol and the list of protocols', async ({ page }) => {
    await page.goto('/');
    const slugs = await protocolSlugs(page);
    expect(slugs.length).toBeGreaterThan(0);
    await expect(page.locator('.universe__inline .ub')).toHaveCount(slugs.length);
    for (const s of slugs) {
      await expect(page.locator(`.ub[data-slug="${s}"]`)).toHaveAttribute('href', `/p/${s}/`);
      await expect(page.locator(`.ub[data-slug="${s}"] .ub__disc`)).toHaveCSS('view-transition-name', `bubble-${s}`);
    }
    await expect(page.getByRole('heading', { name: 'Protocols', level: 2 })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Start here' })).toHaveAttribute('href', '/learn/');
    await expect(page.getByRole('heading', { name: 'Changed in the last 60 days' })).toBeVisible();
    await expect(page.locator('.progress-ring')).toBeAttached();
  });

  test('the plate carries the view name and the size caveat', async ({ page }) => {
    await page.goto('/');
    await hydrated(page);
    const foot = page.locator('.universe__inline .u-plate__foot');
    await expect(foot).toContainText('Constellation view');
    await expect(foot).toContainText('Bubble size is not adoption');
    await page.getByRole('group', { name: 'Layout' }).getByRole('button', { name: 'Timeline', exact: true }).click();
    await expect(foot).toContainText('Timeline view');
  });

  test('the bubbles are one Tab stop, arrow keys reach every bubble, and Tab goes on into the card', async ({ page }) => {
    await page.goto('/');
    await hydrated(page);
    const slugs = await protocolSlugs(page);
    const activeSlug = () => page.evaluate(() => document.activeElement?.getAttribute('data-slug') ?? '');
    await expect(page.locator('.universe__inline .ub[tabindex="0"]')).toHaveCount(1);
    await page.locator('.u-persona summary').focus();
    await page.keyboard.press('Tab');
    const start = await activeSlug();
    expect(slugs).toContain(start);
    await expect(page.locator('.ucard')).toBeVisible();
    // Every bubble can be reached with the arrow keys from the one that holds the Tab stop.
    const reached = new Set([start]);
    const queue = [start];
    while (queue.length) {
      const s = queue.shift()!;
      for (const key of ['ArrowRight', 'ArrowLeft', 'ArrowUp', 'ArrowDown']) {
        await page.locator(`.universe__inline .ub[data-slug="${s}"]`).focus();
        await page.keyboard.press(key);
        const t = await activeSlug();
        if (t && !reached.has(t)) {
          reached.add(t);
          queue.push(t);
        }
      }
    }
    expect([...reached].sort()).toEqual([...slugs].sort());
    // The Tab stop follows the bubble last focused; Tab from it moves into the card it shows.
    const last = slugs[slugs.length - 1]!;
    await page.locator(`.universe__inline .ub[data-slug="${last}"]`).focus();
    await expect(page.locator(`.universe__inline .ub[data-slug="${last}"]`)).toHaveAttribute('tabindex', '0');
    await page.keyboard.press('Tab');
    expect(await page.evaluate(() => Boolean(document.activeElement?.closest('.universe__aside')))).toBe(true);
    await expect(page.locator('.ucard__open')).toHaveAttribute('href', `/p/${last}/`);
  });

  test('Enter on each bubble opens its protocol page', async ({ page }) => {
    test.slow();
    await page.goto('/');
    const slugs = await protocolSlugs(page);
    for (const s of slugs) {
      await page.goto('/');
      await hydrated(page);
      await page.locator(`.ub[data-slug="${s}"]`).focus();
      await page.keyboard.press('Enter');
      await page.waitForURL(`**/p/${s}/`);
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    }
  });

  test('hover shows the inspector with every relation and an open link, and the page does not move', async ({ page }) => {
    await page.goto('/');
    await hydrated(page);
    await page.locator('.universe__body').scrollIntoViewIfNeeded();
    const height = await page.evaluate(() => document.documentElement.scrollHeight);
    const withEdges = page.locator('.ub[data-slug="x402"]');
    const slug = (await withEdges.count()) > 0 ? 'x402' : ((await page.locator('.ub').first().getAttribute('data-slug')) ?? '');
    await page.locator(`.ub[data-slug="${slug}"]`).hover();
    const card = page.locator('.ucard');
    await expect(card).toBeVisible();
    await expect(card).toContainText('First announced');
    await expect(card).toContainText('Latest version');
    await expect(card).toContainText('Stewards');
    // One row per relation the chart draws (the list scrolls inside the card when it is long).
    const lines = await page.locator('.u-edges--active line').count();
    if (lines > 0) {
      await expect(card.locator('.ucard__rel-list li')).toHaveCount(lines);
      await expect(card.locator('.ucard__count')).toHaveText(String(lines));
    }
    expect(await page.evaluate(() => document.documentElement.scrollHeight)).toBe(height);
    // The link at the foot of the card stays when the pointer leaves the bubble for it. The click goes
    // where the pointer rests: a scroll would move the plate away under it and close the card, as it should.
    const open = card.locator('.ucard__open');
    await expect(open).toHaveAttribute('href', `/p/${slug}/`);
    await expect(open).toHaveText(/^Open /);
    await card.evaluate((el) => Promise.all(el.getAnimations({ subtree: true }).map((a) => a.finished)));
    const box = (await open.boundingBox())!;
    const at = { x: box.x + 12, y: box.y + box.height / 2 };
    await page.mouse.move(at.x, at.y);
    await expect(open).toBeVisible();
    await expect(open).toHaveAttribute('href', `/p/${slug}/`);
    await page.mouse.click(at.x, at.y);
    await page.waitForURL(`**/p/${slug}/`);
  });

  test('each layout mode switches', async ({ page }) => {
    await page.goto('/');
    await hydrated(page);
    const stage = page.locator('.universe__inline .universe__stage');
    const firstBubble = page.locator('.ub').first();
    const positions = new Set<string>();
    for (const label of MODES) {
      const btn = page.getByRole('group', { name: 'Layout' }).getByRole('button', { name: label, exact: true });
      await btn.click();
      await expect(btn).toHaveAttribute('aria-pressed', 'true');
      await expect(stage).toHaveAttribute('data-mode', /.+/);
      positions.add(await firstBubble.evaluate((el) => `${(el as HTMLElement).style.left},${(el as HTMLElement).style.top}`));
      if (label === 'Layers') await expect(page.locator('.u-label--row')).toHaveCount(8);
      if (label === 'Timeline') await expect(page.locator('.u-label--tick').first()).toBeAttached();
    }
    expect(positions.size).toBeGreaterThan(1);
  });

  test('orbit toggle and persona filter', async ({ page }) => {
    await page.goto('/');
    await hydrated(page);
    const orbit = page.getByRole('button', { name: 'Orbit' });
    await orbit.click();
    await expect(orbit).toHaveAttribute('aria-pressed', 'true');
    expect(await page.locator('.usat').count()).toBeGreaterThanOrEqual(20);
    await page.locator('.u-persona summary').click();
    await page.locator('.u-persona input[value="agent-dev"]').check();
    await expect(page.locator('.ub[data-relevance="high"]').first()).toBeAttached();
    await expect(page.locator('.u-persona__current')).not.toHaveText('All personas');
    // The panel closes after a pointer choice; reopen it to pick another.
    expect(await page.locator('.u-persona').evaluate((el) => (el as HTMLDetailsElement).open)).toBe(false);
    await page.locator('.u-persona summary').click();
    await page.locator('.u-persona input[value=""]').check();
    await expect(page.locator('.ub[data-relevance="low"]')).toHaveCount(0);
  });

  test('persona picker closes on Escape and keeps arrow-key browsing open', async ({ page }) => {
    await page.goto('/');
    await hydrated(page);
    const picker = page.locator('.u-persona');
    await picker.locator('summary').click();
    await page.keyboard.press('Tab');
    await page.keyboard.press('ArrowDown');
    expect(await picker.evaluate((el) => (el as HTMLDetailsElement).open)).toBe(true);
    await page.keyboard.press('Escape');
    expect(await picker.evaluate((el) => (el as HTMLDetailsElement).open)).toBe(false);
    await expect(picker.locator('summary')).toBeFocused();
  });

  test('orbit satellites are one tab stop with arrow keys and show in the inspector', async ({ page }) => {
    await page.goto('/');
    await hydrated(page);
    await page.getByRole('button', { name: 'Orbit' }).click();
    const sats = page.locator('.usat');
    const total = await sats.count();
    expect(total).toBeGreaterThanOrEqual(20);
    expect(await sats.evaluateAll((els) => els.filter((e) => (e as HTMLElement).tabIndex === 0).length)).toBe(1);
    // Each arc names its category and how many standards it holds; the counts add up to the satellites.
    const arcs = await page.locator('.universe__inline .u-guides:not(.u-guides--leaving) .u-label--category').allTextContents();
    expect(arcs.length).toBeGreaterThan(0);
    const sum = arcs.map((t) => Number(/, (\d+)$/.exec(t.trim())?.[1] ?? NaN)).reduce((a, b) => a + b, 0);
    expect(sum).toBe(total);
    const last = page.locator('.universe__inline .ub').last();
    await last.focus();
    await page.keyboard.press('Tab');
    const first = await page.evaluate(() => document.activeElement?.getAttribute('aria-label'));
    expect(first).toBeTruthy();
    await page.keyboard.press('ArrowRight');
    const next = await page.evaluate(() => document.activeElement?.getAttribute('aria-label'));
    expect(next).toBeTruthy();
    expect(next).not.toBe(first);
    const shown = (await page.locator('.ucard--sat .ucard__name').textContent())?.trim() ?? '';
    expect(shown.length).toBeGreaterThan(0);
    expect(next!.startsWith(`${shown},`)).toBe(true);
  });

  for (const theme of ['dark', 'light'] as const) {
    test(`axe finds no serious or critical issues with the universe open (${theme})`, async ({ page }) => {
      // Reduced motion: layout transitions finish at once, so axe sees settled positions.
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await page.addInitScript((t) => localStorage.setItem('atlas:theme', t), theme);
      await page.goto('/');
      await hydrated(page);
      expect(await axeSerious(page)).toEqual([]);
      await page.getByRole('button', { name: 'Orbit' }).click();
      await page.locator('.u-persona summary').click();
      await page.locator('.u-persona input[value="agent-dev"]').check();
      expect(await axeSerious(page)).toEqual([]);
      await page.locator('.u-persona summary').click();
      await page.locator('.ub').first().focus();
      expect(await axeSerious(page)).toEqual([]);
      for (const label of MODES.slice(1)) {
        await page.getByRole('group', { name: 'Layout' }).getByRole('button', { name: label, exact: true }).click();
        expect(await axeSerious(page)).toEqual([]);
      }
    });
  }
});

test.describe('home universe on a large monitor', () => {
  test.use({ viewport: { width: 1920, height: 1080 } });

  test('status text stays between 12 and 14 px at 1920', async ({ page }) => {
    // The viewport is set here, so one project is enough.
    test.skip(test.info().project.name !== 'desktop', 'desktop project only');
    await page.goto('/');
    await hydrated(page);
    const sizes = (sel: string) => page.locator(sel).evaluateAll((els) => els.map((e) => parseFloat(getComputedStyle(e).fontSize)));
    const legend = await sizes('.ulegend .ub__status');
    expect(legend.length).toBeGreaterThan(0);
    for (const s of legend) {
      expect(s).toBeLessThanOrEqual(14);
      expect(s).toBeGreaterThanOrEqual(12);
    }
    await page.locator('.ub').first().hover();
    for (const s of [...(await sizes('.ucard .ub__status')), ...(await sizes('.universe__inline .ub .ub__status'))]) {
      expect(s).toBeLessThanOrEqual(14);
      expect(s).toBeGreaterThanOrEqual(12);
    }
  });
});

test.describe('home universe captions on the wide chart', () => {
  // The chart's canvas is capped by the window's height too, so these sizes cover canvases from 887 px (no taglines)
  // and 904 px (taglines at their narrowest) to the widest the page gives (1112 px).
  const SIZES = [[1024, 768], [1024, 900], [1280, 800], [1280, 900], [1440, 900], [1920, 1080], [2560, 1440]] as const;
  for (const [w, h] of SIZES) {
    for (const theme of ['light', 'dark'] as const) {
      test(`no caption meets another bubble, caption or guide label at ${w}x${h}, every view (${theme})`, async ({ page }) => {
        // The viewport is set here, so one project is enough.
        test.skip(test.info().project.name !== 'desktop', 'desktop project only');
        await page.setViewportSize({ width: w, height: h });
        await page.emulateMedia({ reducedMotion: 'reduce' });
        await page.addInitScript((t) => localStorage.setItem('atlas:theme', t), theme);
        await page.goto('/');
        await hydrated(page);
        const stage = page.locator('.universe__inline .universe__stage');
        for (const label of MODES) {
          await stage.getByRole('group', { name: 'Layout' }).getByRole('button', { name: label, exact: true }).click();
          await expect(stage).toHaveAttribute('data-mode', /.+/);
          await page.mouse.move(1, 1);
          // Each caption row with the patch of plate color behind it (a 3 px spread shadow), against every other disc,
          // every caption of another bubble and every label of the guide layer.
          const hits = await stage.evaluate((s) => {
            const out: string[] = [];
            const bubbles = [...s.querySelectorAll<HTMLElement>('.universe__canvas a.ub')];
            const discs = bubbles.map((a) => {
              const r = a.querySelector('.ub__disc')!.getBoundingClientRect();
              return { slug: a.dataset.slug ?? '', cx: r.left + r.width / 2, cy: r.top + r.height / 2, r: r.width / 2 };
            });
            const caps = bubbles.flatMap((a) =>
              [...a.querySelectorAll('.ub__below > :is(.ub__tagline, .ub__status, .ub__name, .ub__date)')]
                .filter((el) => getComputedStyle(el).display !== 'none' && el.getClientRects().length > 0)
                .map((el) => {
                  const r = el.getBoundingClientRect();
                  return { slug: a.dataset.slug ?? '', kind: el.className.split(' ')[0], x0: r.left - 3, y0: r.top - 3, x1: r.right + 3, y1: r.bottom + 3 };
                }),
            );
            const guides = [...s.querySelectorAll('.universe__svg--wide .u-guides:not(.u-guides--leaving) :is(text:not(:has(tspan)), tspan)')]
              .filter((t) => getComputedStyle(t).display !== 'none' && t.getClientRects().length > 0)
              .map((t) => {
                const r = t.getBoundingClientRect();
                return { text: t.textContent ?? '', left: r.left, top: r.top, right: r.right, bottom: r.bottom };
              });
            const meet = (a: { x0: number; y0: number; x1: number; y1: number }, b: { x0: number; y0: number; x1: number; y1: number }) =>
              Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0) > 0.5 && Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0) > 0.5;
            for (const c of caps) {
              for (const d of discs) {
                if (d.slug === c.slug) continue;
                const nx = Math.max(c.x0, Math.min(d.cx, c.x1));
                const ny = Math.max(c.y0, Math.min(d.cy, c.y1));
                if (Math.hypot(nx - d.cx, ny - d.cy) < d.r - 0.5) out.push(`${c.slug} ${c.kind} meets the ${d.slug} disc`);
              }
              for (const o of caps) if (o.slug > c.slug && meet(c, o)) out.push(`${c.slug} ${c.kind} meets ${o.slug} ${o.kind}`);
              for (const g of guides) if (meet(c, { x0: g.left, y0: g.top, x1: g.right, y1: g.bottom })) out.push(`${c.slug} ${c.kind} meets "${g.text}"`);
            }
            return out;
          });
          expect(hits, `${label} at ${w}x${h} (${theme})`).toEqual([]);
        }
      });
    }
  }
});

test.describe('home universe (under 710 px)', () => {
  test.skip(({ viewport }) => (viewport?.width ?? 1440) >= 710, 'mobile only');

  test('the chart on the page is the portrait one: every view reads without zoom and stays inside its plate', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/');
    await hydrated(page);
    await expect(page.locator('.universe__inline')).toHaveCount(0);
    const stage = page.locator('.universe__portrait .universe__stage--inline');
    await expect(stage.locator('.ub')).toHaveCount((await protocolSlugs(page)).length);
    for (const label of MODES) {
      await stage.getByRole('group', { name: 'Layout' }).getByRole('button', { name: label, exact: true }).click();
      await expect(stage).toHaveAttribute('data-mode', /.+/);
      // Rendered sizes (an SVG label times its drawing's scale): nothing under 12 px, nothing past the chart's edges.
      const found = await stage.locator('.universe__canvas').evaluate((cv) => {
        const box = cv.getBoundingClientRect();
        const small: string[] = [];
        const outside: string[] = [];
        for (const el of cv.querySelectorAll<Element>('.ub__label, .ub__name, .ub__status, .ub__date, .u-label')) {
          const cs = getComputedStyle(el);
          if (cs.display === 'none' || el.getClientRects().length === 0) continue;
          const svg = el.closest('svg');
          const scale = svg ? svg.getBoundingClientRect().width / svg.viewBox.baseVal.width : 1;
          const size = parseFloat(cs.fontSize) * scale;
          if (size < 11.95) small.push(`${el.textContent} ${size.toFixed(1)}`);
          const r = el.getBoundingClientRect();
          if (r.left < box.left - 1 || r.right > box.right + 1) outside.push(el.textContent ?? '');
        }
        return { small, outside };
      });
      expect(found.small, label).toEqual([]);
      expect(found.outside, label).toEqual([]);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(await page.evaluate(() => window.innerWidth));
    await expect(stage.locator('.ub .ub__disc').first()).toHaveCSS('view-transition-name', /^bubble-/);
  });

  test('a focused bubble opens its card at the foot of the screen; Close puts focus back and keeps the card down', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/');
    await hydrated(page);
    const stage = page.locator('.universe__portrait .universe__stage--inline');
    const card = stage.locator('.universe__aside');
    await expect(card).toBeHidden();
    // The bubbles are one Tab stop: Tab from the persona picker (a native list on a phone) lands on it and opens its card.
    await stage.getByRole('combobox', { name: 'Persona' }).focus();
    await page.keyboard.press('Tab');
    const slug = (await page.evaluate(() => document.activeElement?.getAttribute('data-slug'))) ?? '';
    expect(slug).not.toBe('');
    await expect(card).toHaveAttribute('data-open', 'true');
    await expect(card.locator('.ucard__open')).toHaveAttribute('href', `/p/${slug}/`);
    // The bubble in focus stays clear of the card.
    const [bubbleBottom, cardTop] = await page.evaluate(() => {
      const b = document.activeElement!.getBoundingClientRect().bottom;
      const c = document.querySelector('.universe__portrait .universe__aside')!.getBoundingClientRect().top;
      return [b, c];
    });
    expect(bubbleBottom).toBeLessThanOrEqual(cardTop);
    await page.keyboard.press('Tab');
    await expect(card.getByRole('button', { name: 'Close the details' })).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(card).toBeHidden();
    await expect(stage.locator(`.ub[data-slug="${slug}"]`)).toBeFocused();
    // Arrow keys move to another bubble and its card opens again; Escape closes it.
    await page.keyboard.press('ArrowDown');
    await expect(card).toHaveAttribute('data-open', 'true');
    await page.keyboard.press('Escape');
    await expect(card).toBeHidden();
    expect(await axeSerious(page)).toEqual([]);
  });

  test('opens the wide chart in a fitted pan-and-zoom dialog', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/');
    await hydrated(page);
    await expect(page.locator('.protocol-list')).toBeVisible();
    await expect(page.locator('.universe__inline')).toHaveCount(0);
    await page.getByRole('button', { name: 'View universe' }).click();
    const dialog = page.getByRole('dialog', { name: 'Protocol universe' });
    await expect(dialog).toBeVisible();
    const slugs = await protocolSlugs(page);
    await expect(dialog.locator('.ub')).toHaveCount(slugs.length);
    // It opens fitted: no disc and no guide label passes either edge of the viewport.
    await expect(dialog.locator('.universe__canvas')).toHaveAttribute('style', /transform/);
    const cut = await dialog.locator('.universe__viewport').evaluate((vp) => {
      const v = vp.getBoundingClientRect();
      return [...vp.querySelectorAll('.ub__disc, .u-label')]
        .map((e) => e.getBoundingClientRect())
        .filter((r) => r.left < v.left - 1 || r.right > v.right + 1).length;
    });
    expect(cut).toBe(0);
    await dialog.getByRole('button', { name: 'Zoom in' }).click();
    await expect(dialog.locator('.universe__canvas')).toHaveAttribute('style', /transform/);
    await dialog.getByRole('button', { name: 'Layers', exact: true }).click();
    await expect(dialog.locator('.universe__stage')).toHaveAttribute('data-mode', 'layers');
    expect(await axeSerious(page)).toEqual([]);
    await dialog.getByRole('button', { name: 'Close' }).click();
    await expect(dialog).toBeHidden();
  });
});

test.describe('command palette', () => {
  test('one Escape closes it with text in the field; help focuses Close; the dialog is never a Tab stop', async ({ page }) => {
    await page.goto('/');
    await shortcutsReady(page);
    await page.keyboard.press('/');
    const field = page.getByRole('combobox', { name: /^Search pages/ });
    await expect(field).toBeFocused();
    await expect(page.locator('dialog.command-palette')).toHaveAttribute('tabindex', '-1');
    await expect(page.locator('.palette__list')).toHaveAttribute('tabindex', '-1');
    await field.fill('x402');
    await page.getByRole('button', { name: 'Clear the search' }).click();
    await expect(field).toHaveValue('');
    await expect(field).toBeFocused();
    await field.fill('x402');
    await page.keyboard.press('Escape');
    await expect(field).toBeHidden();
    // The next open starts with an empty field (the old results stay in place while the dialog fades out).
    await page.keyboard.press('/');
    await expect(field).toBeFocused();
    await expect(field).toHaveValue('');
    await page.keyboard.press('Escape');
    await expect(field).toBeHidden();
    await page.keyboard.press('?');
    await expect(page.getByRole('button', { name: 'Close' })).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(page.locator('dialog.command-palette')).not.toHaveAttribute('open', '');
  });

  test('the option the arrow keys reach stays inside the visible part of the list', async ({ page }) => {
    await page.goto('/');
    await shortcutsReady(page);
    await page.keyboard.press('/');
    const field = page.getByRole('combobox', { name: /^Search pages/ });
    await field.fill('mandate');
    await expect.poll(() => page.locator('.palette__item').count(), { timeout: 10_000 }).toBeGreaterThan(9);
    const n = await page.locator('.palette__item').count();
    for (let i = 1; i < n; i++) await page.keyboard.press('ArrowDown');
    const box = await page.evaluate(() => {
      const id = document.getElementById('palette-input')!.getAttribute('aria-activedescendant');
      const opt = document.getElementById(id ?? '')!.getBoundingClientRect();
      const list = document.querySelector('.palette__list')!.getBoundingClientRect();
      return { optTop: opt.top, optBottom: opt.bottom, listTop: list.top, listBottom: list.bottom };
    });
    expect(box.optTop).toBeGreaterThanOrEqual(box.listTop - 1);
    expect(box.optBottom).toBeLessThanOrEqual(box.listBottom + 1);
  });

  test('full-text results of an older query never show under a new one', async ({ page }) => {
    await page.goto('/');
    await shortcutsReady(page);
    await page.keyboard.press('/');
    const field = page.getByRole('combobox', { name: /^Search pages/ });
    await field.fill('refund');
    await expect(page.locator('.palette__kind', { hasText: 'full text' }).first()).toBeVisible({ timeout: 10_000 });
    const stale = await page.evaluate(async () => {
      const input = document.querySelector<HTMLInputElement>('#palette-input')!;
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, 'qqzzxxkkvv');
      input.dispatchEvent(new Event('input', { bubbles: true }));
      await new Promise((r) => requestAnimationFrame(() => r(null)));
      return document.querySelectorAll('.palette__item').length;
    });
    expect(stale).toBe(0);
    await expect(page.getByText('No results.')).toBeVisible();
  });
});

test.describe('protocol lanes', () => {
  test('every protocol is a row as wide as its lane: name, intro and facts side by side, one under the other on a phone', async ({ page }) => {
    await page.goto('/');
    const lanes = await page.locator('.lane__rows').evaluateAll((lists) => {
      const box = (el: Element) => {
        const { left, right, top, bottom, width } = el.getBoundingClientRect();
        return { left, right, top, bottom, width };
      };
      return lists.map((ol) => ({
        width: box(ol).width,
        rows: [...ol.children].map((li) => ({ ...box(li), parts: ['.row__head', '.row__text', '.row__facts'].map((q) => box(li.querySelector(q)!)) })),
      }));
    });
    expect(lanes.reduce((n, l) => n + l.rows.length, 0)).toBe((await protocolSlugs(page)).length);
    const wide = (page.viewportSize()?.width ?? 0) >= 1100;
    for (const lane of lanes) {
      lane.rows.forEach((row, i) => {
        expect(row.width).toBeGreaterThan(lane.width - 2);
        if (i > 0) expect(row.top).toBeGreaterThanOrEqual(lane.rows[i - 1]!.bottom - 1);
        const [head, text, facts] = row.parts;
        if (wide) {
          expect(text!.left).toBeGreaterThan(head!.right);
          expect(facts!.left).toBeGreaterThan(text!.right);
        } else {
          expect(text!.top).toBeGreaterThanOrEqual(head!.bottom);
          expect(facts!.top).toBeGreaterThanOrEqual(text!.bottom);
        }
      });
    }
  });
});
