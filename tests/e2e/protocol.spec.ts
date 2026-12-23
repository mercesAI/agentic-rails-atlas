import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { SECTION_IDS, SECTION_TITLES } from '../../src/lib/schemas';

/** Every protocol that has an index.mdx is built to /p/<slug>/. */
const PROTOCOLS_DIR = join(process.cwd(), 'src', 'content', 'protocols');
const slugs = existsSync(PROTOCOLS_DIR)
  ? readdirSync(PROTOCOLS_DIR).filter((d) => existsSync(join(PROTOCOLS_DIR, d, 'index.mdx')))
  : [];

/** Scrolls through the page so every client:visible island hydrates. */
async function scrollThrough(page: Page) {
  await page.evaluate(async () => {
    const step = Math.max(window.innerHeight * 0.8, 400);
    for (let y = 0; y < document.body.scrollHeight; y += step) {
      window.scrollTo({ top: y, behavior: 'instant' });
      await new Promise((r) => setTimeout(r, 40));
    }
    // Instant, not the site's smooth scrolling: axe must not run while the sticky header still covers a link mid-scroll.
    window.scrollTo({ top: 0, behavior: 'instant' });
  });
}

/**
 * Waits until the right rail is still: filled by the page script, and either fully shown or hidden. The rail fades in
 * once it is filled and again when it stops standing aside (back from the source list at the foot of the page, or
 * past a wide block), so a contrast check made during the fade measures its muted text at part opacity.
 */
async function railSettled(page: Page) {
  await page.waitForFunction(() => {
    const inner = document.querySelector<HTMLElement>('.proto__right-inner');
    // No rail at this width (it shows from 1280 px).
    if (!inner || inner.getClientRects().length === 0) return true;
    if (!inner.hasAttribute('data-ready')) return false;
    const cs = getComputedStyle(inner);
    return cs.visibility === 'hidden' || cs.opacity === '1';
  });
}

test.describe('protocol page template', () => {
  test.skip(slugs.length === 0, 'no protocol content yet');

  for (const slug of slugs) {
    test.describe(slug, () => {
      test('renders all 20 lettered sections in order', async ({ page }) => {
        await page.goto(`/p/${slug}/`);
        const ids = await page.locator('[data-section]').evaluateAll((els) => els.map((e) => e.id));
        expect(ids).toEqual([...SECTION_IDS]);
        for (const id of SECTION_IDS) {
          const section = page.locator(`section#${id}[data-section]`);
          await expect(section).toHaveAttribute('aria-labelledby', `${id}-h`);
          const text = (await page.locator(`#${id}-h`).innerText()).replace(/#\s*$/, '').trim();
          expect(text.startsWith(`${id.charAt(0).toUpperCase()}. ${SECTION_TITLES[id]}`)).toBe(true);
        }
        await expect(page.locator(`[transition\\:name], .proto-header`).first()).toBeVisible();
        await expect(page.locator('#sources')).toBeAttached();
      });

      test('has no console errors after the islands hydrate', async ({ page }) => {
        const errors: string[] = [];
        page.on('console', (m) => {
          if (m.type() === 'error') errors.push(m.text());
        });
        page.on('pageerror', (e) => errors.push(e.message));
        await page.goto(`/p/${slug}/`);
        await scrollThrough(page);
        await page.waitForTimeout(500);
        expect(errors).toEqual([]);
      });

      test('shows diagrams, the flow player and the state explorer', async ({ page }) => {
        await page.goto(`/p/${slug}/`);
        // Every diagram slot is either a figure or an "in progress" placeholder (content still being written).
        const figures = page.locator('#c-diagrams figure[data-diagram]');
        const pending = page.locator('#c-diagrams .in-progress');
        expect((await figures.count()) + (await pending.count())).toBeGreaterThan(0);
        if (await figures.count()) {
          await expect(figures.first().getByText('Text alternative')).toBeVisible();
          await expect(figures.first().getByText(/Source of truth/)).toBeVisible();
          await figures.first().scrollIntoViewIfNeeded();
          await expect(figures.first().locator('svg, pre').first()).toBeAttached();
        }
        const stage = page.locator('.fp__stage').first();
        if (await stage.count()) {
          await stage.scrollIntoViewIfNeeded();
          // The flow player is a client:visible island: a key pressed before it hydrates and binds its keys is lost.
          await expect(page.locator('astro-island[component-url*="FlowPlayer"]').filter({ has: page.locator('.fp') }).first()).not.toHaveAttribute('ssr');
          await expect(page.locator('.fp').first()).toHaveAttribute('data-keys', 'ready');
          await expect(page.locator('.fp__count').first()).toContainText('Step 1 of');
          await stage.focus();
          await page.keyboard.press('ArrowRight');
          await expect(page.locator('.fp__count').first()).toContainText('Step 2 of');
          await page.keyboard.press('ArrowLeft');
          await expect(page.locator('.fp__count').first()).toContainText('Step 1 of');
        }
        const sm = page.locator('.sm').first();
        if (await sm.count()) {
          await sm.scrollIntoViewIfNeeded();
          const second = sm.locator('.sm__tbtn').nth(1);
          if (await second.count()) {
            // The state explorer is an island too: a click before it hydrates and binds its handlers is lost.
            await expect(page.locator('astro-island[component-url*="StateMachineExplorer"]').filter({ has: page.locator('.sm') }).first()).not.toHaveAttribute('ssr');
            await second.click();
            await expect(second).toHaveAttribute('aria-pressed', 'true');
            await expect(sm.locator('.sm__detail')).toContainText('Trigger');
          }
        }
      });

      test('reading-mode switch hides B in STE mode and persists', async ({ page }) => {
        await page.goto(`/p/${slug}/`);
        const group = page.getByRole('radiogroup', { name: 'Reading mode' }).first();
        await group.getByRole('radio', { name: 'STE' }).click();
        await expect(page.locator('html')).toHaveAttribute('data-reading-mode', 'ste');
        await expect(page.locator('#b-explanation')).toBeHidden();
        await expect(page.locator('#d-ste')).toBeVisible();
        const order = await page.evaluate(() => {
          const a = document.getElementById('a-tldr')!.getBoundingClientRect().top;
          const c = document.getElementById('c-diagrams')!.getBoundingClientRect().top;
          const d = document.getElementById('d-ste')!.getBoundingClientRect().top;
          return { aBeforeD: a < d, dBeforeC: d < c };
        });
        expect(order).toEqual({ aBeforeD: true, dBeforeC: true });
        await page.reload();
        await expect(page.locator('html')).toHaveAttribute('data-reading-mode', 'ste');
        await page.getByRole('radiogroup', { name: 'Reading mode' }).first().getByRole('radio', { name: 'Practitioner' }).click();
        await expect(page.locator('#b-explanation')).toBeVisible();
      });

      test('flag an issue adds a prefilled note', async ({ page }) => {
        await page.goto(`/p/${slug}/`);
        await page.getByRole('button', { name: 'Flag an issue' }).click();
        const notes = await page.evaluate(() => JSON.parse(localStorage.getItem('atlas:notes') ?? '{}'));
        expect(Object.keys(notes)).toContain(`${slug}/flags`);
      });

      for (const theme of ['dark', 'light'] as const) {
        test(`has no serious or critical axe violations (${theme})`, async ({ page }) => {
          test.setTimeout(120_000);
          await page.addInitScript((t) => localStorage.setItem('atlas:theme', t), theme);
          await page.goto(`/p/${slug}/`);
          await scrollThrough(page);
          await railSettled(page);
          const results = await new AxeBuilder({ page })
            .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'])
            .analyze();
          const bad = results.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
          expect(bad.map((v) => `${v.id}: ${v.nodes.length} (${v.nodes[0]?.target.join(' ')})`)).toEqual([]);
        });

        // The page as it first loads, before any scrolling: lazy figures still wait for their drawings, and a canvas
        // whose reserved width already scrolls sideways must be a tab stop by then. 1440 px on the desktop profile,
        // 390 px on the phone profile.
        test(`has no serious or critical axe violations on first load, before any scrolling (${theme})`, async ({ page }) => {
          test.setTimeout(120_000);
          const phone = test.info().project.name === 'mobile';
          await page.setViewportSize(phone ? { width: 390, height: 844 } : { width: 1440, height: 900 });
          await page.addInitScript((t) => localStorage.setItem('atlas:theme', t), theme);
          await page.goto(`/p/${slug}/`);
          // The figure script has checked every figure once (each lazy one included).
          await page.waitForFunction(() => document.querySelectorAll('.diagram-figure[data-rendered="true"]:not([data-measured])').length === 0);
          await railSettled(page);
          expect(await page.evaluate(() => window.scrollY)).toBe(0);
          const results = await new AxeBuilder({ page })
            .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'])
            .analyze();
          const bad = results.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
          expect(bad.map((v) => `${v.id}: ${v.nodes.length} (${v.nodes[0]?.target.join(' ')})`)).toEqual([]);
        });
      }
    });
  }
});

test.describe('reading modes on /p/x402/', () => {
  test.skip(!slugs.includes('x402'), 'x402 content missing');
  const expected = {
    eli5: { eli5: true, practitioner: false, table: false, d: true },
    practitioner: { eli5: false, practitioner: true, table: false, d: true },
    spec: { eli5: false, practitioner: true, table: true, d: true },
    ste: { eli5: false, practitioner: false, table: false, d: true },
  } as const;
  const labels = { eli5: 'ELI5', practitioner: 'Practitioner', spec: 'Spec-deep', ste: 'STE' } as const;

  for (const mode of Object.keys(expected) as (keyof typeof expected)[]) {
    test(`${mode} mode shows the right content and the single switch reflects it`, async ({ page }) => {
      await page.goto('/p/x402/');
      // One switch only, in the reading bar between section A and the explanation; visible in every mode.
      const groups = page.locator('[role="radiogroup"][aria-label="Reading mode"]');
      await expect(groups).toHaveCount(1);
      await page.getByRole('radiogroup', { name: 'Reading mode' }).getByRole('radio', { name: labels[mode] }).click();
      await expect(page.locator('.reading-bar')).toBeVisible();
      await expect(page.locator('html')).toHaveAttribute('data-reading-mode', mode);
      const e = expected[mode];
      const body = page.locator('#b-explanation .protocol-body');
      await expect(body.locator('> .mode-block[data-modes~="eli5"] p').first())[e.eli5 ? 'toBeVisible' : 'toBeHidden']();
      await expect(body.locator('> p').first())[e.practitioner ? 'toBeVisible' : 'toBeHidden']();
      await expect(body.locator('.mode-block[data-modes="spec"] table').first())[e.table ? 'toBeVisible' : 'toBeHidden']();
      await expect(page.locator('#d-ste')).toBeVisible();
      await expect(page.locator('.mode-banner__line:visible').first()).toContainText(`${labels[mode]} mode`);
      await expect(groups.locator(`[data-value="${mode}"]`)).toHaveAttribute('aria-checked', 'true');
      await expect(groups.locator('[aria-checked="true"]')).toHaveCount(1);
    });
  }

  test('the switch works by keyboard, with one tab stop, before the UI framework is loaded', async ({ page }) => {
    const scripts: string[] = [];
    page.on('request', (r) => {
      if (r.resourceType() === 'script') scripts.push(new URL(r.url()).pathname);
    });
    await page.goto('/p/x402/');
    const group = page.getByRole('radiogroup', { name: 'Reading mode' });
    const checked = group.locator('[aria-checked="true"]');
    await group.getByRole('radio', { name: 'Practitioner' }).focus();
    for (const [key, name] of [['ArrowRight', 'Spec-deep'], ['ArrowDown', 'STE'], ['ArrowRight', 'ELI5'], ['ArrowLeft', 'STE'], ['Home', 'ELI5'], ['End', 'STE']] as const) {
      await page.keyboard.press(key);
      await expect(group.getByRole('radio', { name, exact: true })).toBeFocused();
      await expect(checked).toHaveText(name);
      await expect(group.locator('[tabindex="0"]')).toHaveText(name);
    }
    await expect(page.locator('html')).toHaveAttribute('data-reading-mode', 'ste');
    // A choice made earlier is marked on the next page too, after a client-side navigation.
    await page.evaluate(() => document.querySelector<HTMLAnchorElement>('a[href="/p/ap2/"]')?.click());
    await page.waitForURL('**/p/ap2/');
    await expect(group.locator('[aria-checked="true"]')).toHaveText('STE');
    await page.goto('/p/x402/');
    await expect(checked).toHaveText('STE');
    // The page starts without React: it comes with the first island on screen.
    const start = await page.evaluate(() => [...document.querySelectorAll<HTMLScriptElement>('script[src]')].map((s) => new URL(s.src).pathname));
    const framework = await page.evaluate(() => document.querySelector('astro-island[renderer-url]')?.getAttribute('renderer-url') ?? '');
    expect(framework).toMatch(/^\/_astro\/client\./);
    expect(start).not.toContain(framework);
    await expect(page.locator('astro-island[client="load"]')).toHaveCount(0);
    expect(scripts.length).toBeGreaterThan(0);
  });

  test('the switch sits above the explanation, so a change is announced without a toast', async ({ page }) => {
    await page.goto('/p/x402/');
    await page.locator('.reading-bar').scrollIntoViewIfNeeded();
    await page.getByRole('radiogroup', { name: 'Reading mode' }).getByRole('radio', { name: 'ELI5', exact: true }).click();
    await expect(page.locator('#mode-live')).toHaveText('ELI5 applied to section B');
    await expect(page.locator('#mode-toast')).toBeHidden();
    // The line that says what the mode shows is part of the bar, right above the explanation.
    await expect(page.locator('.reading-bar .mode-banner__line:visible').first()).toContainText('ELI5 mode');
  });

  test('in Spec-deep the bar links to the first block the mode adds', async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('atlas:reading-mode', 'spec'));
    await page.goto('/p/x402/');
    const go = page.locator('.reading-bar').getByRole('link', { name: 'Go to the first spec block' });
    await expect(go).toBeVisible();
    await go.click();
    await expect(page).toHaveURL(/#b-spec-first$/);
    await expect(page.locator('#b-spec-first')).toBeInViewport();
    await expect(page.locator('#b-spec-first')).toHaveAttribute('data-modes', 'spec');
  });

  test('the dock at the end of the explanation leads back to the switch and focuses the selected mode', async ({ page }) => {
    await page.goto('/p/x402/');
    const dock = page.locator('[data-mode-dock] a');
    // While the bar is on screen the dock steps aside.
    await page.locator('.reading-bar').scrollIntoViewIfNeeded();
    await expect(page.locator('[data-mode-dock]')).toHaveAttribute('data-bar-shown', '');
    // Deep in section B, reading on, it stays off the text; scrolling back up brings it to the bottom of the screen.
    await page.locator('#b-explanation h3').nth(4).scrollIntoViewIfNeeded();
    await page.mouse.move(400, 400);
    await page.mouse.wheel(0, 300);
    await expect(page.locator('[data-mode-dock]')).not.toHaveAttribute('data-bar-shown', '');
    await expect(dock).toHaveCSS('opacity', '0');
    await page.mouse.wheel(0, -200);
    await expect(dock).toHaveCSS('opacity', '1');
    await expect(dock).toBeInViewport();
    await expect(dock).toContainText('Practitioner');
    await dock.click();
    await expect(page.locator('.reading-bar')).toBeInViewport();
    await expect(page.getByRole('radiogroup', { name: 'Reading mode' }).getByRole('radio', { name: 'Practitioner' })).toBeFocused();
  });

  test('the dock steps aside while the keyboard focus moves through the explanation', async ({ page }) => {
    await page.goto('/p/x402/');
    const dock = page.locator('[data-mode-dock] a');
    const heading = page.locator('#b-explanation h3').nth(4);
    await heading.scrollIntoViewIfNeeded();
    await page.mouse.move(400, 400);
    await page.mouse.wheel(0, -200);
    await expect(dock).toHaveCSS('opacity', '1');
    // A link that takes the focus from the keyboard is never under the dock.
    await heading.locator('a').focus();
    await page.keyboard.press('Tab');
    await expect(page.locator('[data-mode-dock]')).toHaveAttribute('data-focus-in', '');
    await expect(dock).toHaveCSS('opacity', '0');
    // The dock itself stays in the tab order and shows when it has the focus.
    await dock.focus();
    await page.keyboard.press('Shift+Tab');
    await page.keyboard.press('Tab');
    await expect(dock).toBeFocused();
    await expect(dock).toHaveCSS('opacity', '1');
  });
});

test.describe('folded lists on /p/x402/', () => {
  test.skip(!slugs.includes('x402'), 'x402 content missing');

  test('what changed recently shows the five newest and folds the rest', async ({ page }) => {
    await page.goto('/p/x402/');
    const block = page.locator('[data-changed]');
    await expect(block.locator(':scope > .changed-list > li')).toHaveCount(5);
    const more = block.locator('details.changed__more');
    const hidden = await more.locator('.changed-list > li').count();
    await expect(more.locator('summary')).toContainText(`Show all ${hidden + 5} changes since`);
    await more.locator('summary').click();
    await expect(more.locator('.changed-list > li').first()).toBeVisible();
    await expect(more.locator('summary')).toContainText('Show only the five newest');
  });

  test('a deep link to a folded paper opens its group and its details', async ({ page }) => {
    await page.goto('/p/x402/');
    const id = await page.locator('#g-publications details.pub-group__more li.pub').first().getAttribute('id');
    expect(id).toMatch(/^pub-/);
    // A fresh load with the fragment (not a same-page hash change).
    await page.goto('about:blank');
    await page.goto(`/p/x402/#${id}`);
    const paper = page.locator(`[id="${id}"]`);
    await expect(paper).toBeInViewport();
    await expect(paper.locator('xpath=ancestor::details[1]')).toHaveAttribute('open', '');
    await expect(paper.locator(':scope > details.pub__more')).toHaveAttribute('open', '');
    await expect(paper.locator('.pub__summary')).toBeVisible();
  });

  test('the BibTeX copy button copies and says so', async ({ page, context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await page.goto('/p/x402/');
    const paper = page.locator('#g-publications li.pub').first();
    await paper.locator('summary').click();
    const button = paper.getByRole('button', { name: /^Copy BibTeX/ });
    await button.click();
    await expect(button).toHaveAttribute('data-copied', '');
    await expect(page.locator('#proto-live')).toHaveText('BibTeX copied.');
  });

  test('timeline kind filters show one kind and count what is shown', async ({ page }) => {
    await page.goto('/p/x402/');
    const filters = page.getByRole('group', { name: 'Show events of one kind' });
    await expect(filters).toBeVisible();
    const security = filters.getByRole('button', { name: /^Security/ });
    const n = Number((await security.locator('.toggle-chip__count').innerText()).trim());
    await security.click();
    await expect(security).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('#m-timeline .timeline__item:visible')).toHaveCount(n);
    await expect(page.locator('#m-timeline [data-tl-status]')).toContainText(`Showing ${n} of`);
    await filters.getByRole('button', { name: /^All/ }).click();
    const total = Number((await filters.getByRole('button', { name: /^All/ }).locator('.toggle-chip__count').innerText()).trim());
    await expect(page.locator('#m-timeline .timeline__item:visible')).toHaveCount(total);
  });
});

test.describe('fragments on /p/x402/', () => {
  test.skip(!slugs.includes('x402'), 'x402 content missing');

  test('a link to one question of the self-test lands on it and opens the quiz there', async ({ page }) => {
    await page.goto('/p/x402/');
    const third = page.locator('#s-self-test .quiz__item').nth(2);
    const id = await third.getAttribute('id');
    expect(id).toMatch(/^quiz-x402-/);
    await page.goto('about:blank');
    await page.goto(`/p/x402/#${id}`);
    const target = page.locator(`[id="${id}"]`);
    await expect(target).toBeVisible();
    await expect(target).toBeInViewport();
    // Once the island is ready, the question is the current one and the first one steps aside.
    await expect(page.locator('#s-self-test .quiz')).toHaveAttribute('data-ready', '');
    await expect(target).toHaveAttribute('data-current', 'true');
    await expect(page.locator('#s-self-test .quiz__item:visible')).toHaveCount(1);
  });

  test('a section heading links to its section and a click copies that address', async ({ page, context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await page.goto('/p/x402/');
    const link = page.locator('#h-security-h > a');
    await expect(link).toHaveAttribute('href', '#h-security');
    await link.click();
    await expect(page).toHaveURL(/#h-security$/);
    await expect(link).toHaveAttribute('data-copied', '');
    await expect(page.locator('#copy-link-live')).toHaveText('Link to this section copied.');
    expect(await page.evaluate(() => navigator.clipboard.readText())).toMatch(/\/p\/x402\/#h-security$/);
  });

  test('the alternative and failure flows of section C are folded; a link to one of their figures and print open the fold', async ({ page }) => {
    await page.goto('/p/x402/');
    const folds = page.locator('#c-diagrams details.diagram-group__more');
    await expect(folds).toHaveCount(2);
    for (const fold of await folds.all()) await expect(fold).not.toHaveAttribute('open', '');
    // The index above still lists every figure, the folded ones included.
    const id = (await folds.last().locator('figure[data-diagram]').first().getAttribute('id')) ?? '';
    expect(id).toMatch(/^diagram-x402-/);
    await expect(page.locator(`#c-diagrams .diagram-index__link[href="#${id}"]`)).toHaveCount(1);
    // Printing opens every fold.
    await page.evaluate(() => window.dispatchEvent(new Event('beforeprint')));
    for (const fold of await folds.all()) await expect(fold).toHaveAttribute('open', '');
    await page.evaluate(() => window.dispatchEvent(new Event('afterprint')));
    // A link to a folded figure opens its fold and lands on it.
    await page.goto('about:blank');
    await page.goto(`/p/x402/#${id}`);
    await expect(folds.last()).toHaveAttribute('open', '');
    await expect(page.locator(`[id="${id}"]`)).toBeInViewport();
  });

  test('a malformed fragment breaks nothing on the page', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    await page.goto('/p/x402/#50%');
    await page.locator('#s-self-test').scrollIntoViewIfNeeded();
    await expect(page.locator('#s-self-test .quiz')).toHaveAttribute('data-ready', '');
    await expect(page.locator('#s-self-test .quiz__item')).toHaveCount(10);
    expect(errors).toEqual([]);
  });
});

test.describe('diagrams stay readable', () => {
  test.skip(!slugs.includes('ap2'), 'ap2 content missing');

  async function stateFigure(page: Page) {
    await page.goto('/p/ap2/');
    const figure = page.locator('.diagram-figure').filter({ hasText: 'mandate lifecycle' }).first();
    await figure.scrollIntoViewIfNeeded();
    await expect(figure.locator('svg:visible').first()).toBeVisible();
    return figure;
  }
  function stateFigureCanvas(page: Page) {
    const figure = page.locator('.diagram-figure').filter({ hasText: 'mandate lifecycle' }).first();
    return figure.getByRole('region', { name: /diagram preview/ });
  }

  test('a wide state diagram is fitted to the column down to readable labels; "Actual size" restores its natural size', async ({ page }) => {
    const figure = await stateFigure(page);
    const canvas = figure.getByRole('region', { name: /diagram preview/ });
    /** The drawn size of a state's own label (the first label in document order belongs to an edge, and is often empty). */
    const labelSize = () =>
      figure.evaluate((f) => {
        const svg = [...f.querySelectorAll('svg')].find((s) => s.getBoundingClientRect().width > 0)!;
        const label = svg.querySelector('.node .nodeLabel, .node text')!;
        const scale = svg.getBoundingClientRect().width / svg.viewBox.baseVal.width;
        return parseFloat(getComputedStyle(label).fontSize) * scale;
      });
    // In a figure of 900 px or more the drawing is fitted to the column while that keeps the labels at 13 px or more; a
    // drawing that would need more shrinking stays at that size and scrolls sideways (a tab stop then, with the hint).
    // A narrower figure (a phone) shows the whole drawing as a preview; full screen is its reading view.
    const { fitScale, width } = await figure.evaluate((f) => {
      const svg = [...f.querySelectorAll('svg')].find((s) => s.getBoundingClientRect().width > 0)!;
      const w = f.querySelector('.diagram-figure__canvas')!.clientWidth;
      return { fitScale: w / Number(svg.dataset.naturalWidth), width: w };
    });
    const hint = figure.getByText('Scroll sideways to see the whole diagram');
    if (width < 900 || fitScale >= 0.8125) {
      await expect(canvas).toHaveAttribute('data-fit', '');
      await expect(canvas).not.toHaveAttribute('tabindex', /./);
      await expect(hint).toBeHidden();
    } else {
      await expect(canvas).toHaveAttribute('data-floor', '');
      await expect(canvas).toHaveAttribute('tabindex', '0');
      await expect(hint).toBeVisible();
    }
    if (width >= 900) expect(await labelSize()).toBeGreaterThanOrEqual(12.9);
    // One toggle shows at a time: in the head while the drawing is fitted, in the bar above it while it scrolls.
    const toggle = figure.getByRole('button', { name: /Actual size/ });
    await expect(toggle).toHaveCount(1);
    await expect(toggle).toHaveAttribute('aria-pressed', 'false');
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-pressed', 'true');
    await expect(canvas).not.toHaveAttribute('data-fit', '');
    await expect(canvas).not.toHaveAttribute('data-floor', '');
    await expect(canvas).toHaveAttribute('tabindex', '0');
    expect(await labelSize()).toBeGreaterThanOrEqual(14);
    // The hint and the toggle sit in the bar above the drawing, which stays under the site header while the figure is
    // on screen, and the right edge fades until the drawing is scrolled to its end.
    await expect(hint).toBeVisible();
    await expect(toggle).toBeFocused();
    const frame = figure.locator('.diagram-figure__frame');
    await expect(frame).toHaveAttribute('data-more-right', '');
    await canvas.evaluate((c) => c.scrollTo({ left: c.scrollWidth, behavior: 'instant' }));
    await expect(frame).not.toHaveAttribute('data-more-right', '');
    await expect(frame).toHaveAttribute('data-more-left', '');
    const bar = figure.locator('.diagram-figure__bar');
    const box = await figure.boundingBox();
    if (box && box.height > 600) {
      await page.evaluate((y) => window.scrollTo({ top: y, behavior: 'instant' }), box.y + (await page.evaluate(() => window.scrollY)) + 400);
      const stuck = await bar.boundingBox();
      const header = await page.locator('.site-header').boundingBox();
      expect(Math.abs((stuck?.y ?? 0) - ((header?.y ?? 0) + (header?.height ?? 0)))).toBeLessThan(80);
    }
    // The preference is remembered for the page and the next one.
    await page.reload();
    await expect(stateFigureCanvas(page)).not.toHaveAttribute('data-fit', '');
    await expect(stateFigureCanvas(page)).not.toHaveAttribute('data-floor', '');
    await page.evaluate(() => localStorage.removeItem('atlas:diagram-size'));
  });

  test('state notes open at the width of the plate', async ({ page }) => {
    const figure = await stateFigure(page);
    const notes = figure.locator('details.diagram-figure__notes');
    await notes.locator('summary').click();
    await expect(notes).toHaveAttribute('open', '');
    await expect(notes.locator('dd').first()).toBeVisible();
    const { note, plate } = await notes.evaluate((d) => ({
      note: Math.min(...[...d.querySelectorAll('dd')].map((dd) => dd.getBoundingClientRect().width)),
      plate: d.closest('figcaption')!.getBoundingClientRect().width,
    }));
    // Every note gets at least 20rem beside its state (most of the plate under it on a phone).
    expect(note).toBeGreaterThanOrEqual(Math.min(320, plate * 0.7));
  });

  test('full-screen dialog opens and closes with the keyboard', async ({ page }) => {
    const figure = await stateFigure(page);
    const button = figure.getByRole('button', { name: /View full screen/ });
    await button.focus();
    await page.keyboard.press('Enter');
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    // The dialog opens fitted to its width, at most 100 % and never under 87.5 % (labels at 14 px or more); Zoom in is
    // one step (x1.25) up from there.
    const level = dialog.locator('.diagram-dialog__level');
    await expect(level).toHaveText(/^\d+%$/);
    // The fitted scale follows the body's width (a scrollbar may appear once the drawing is in): read it once settled.
    let fitted = 0;
    await expect(async () => {
      const first = Number(await dialog.getAttribute('data-scale'));
      await page.waitForTimeout(150);
      fitted = Number(await dialog.getAttribute('data-scale'));
      expect(fitted).toBe(first);
    }).toPass();
    expect(fitted).toBeGreaterThanOrEqual(0.875);
    expect(fitted).toBeLessThanOrEqual(1);
    await expect(level).toHaveText(`${Math.round(fitted * 100)}%`);
    // The drawing is drawn at the level shown, also when the page shows the figure at the label floor.
    const drawnScale = () =>
      dialog.locator('.diagram-dialog__body svg').first().evaluate((svg: SVGSVGElement) => {
        const r = svg.getBoundingClientRect();
        const vb = svg.viewBox.baseVal;
        return Math.min(r.width, (r.height * vb.width) / vb.height) / Number(svg.dataset.naturalWidth);
      });
    expect(Math.abs((await drawnScale()) - fitted)).toBeLessThan(0.01);
    await dialog.getByRole('button', { name: 'Zoom in' }).click();
    await expect(level).toHaveText(`${Math.round(fitted * 1.25 * 100)}%`);
    expect(Math.abs((await drawnScale()) - fitted * 1.25)).toBeLessThan(0.01);
    await dialog.getByRole('button', { name: 'Reset zoom' }).click();
    await expect(dialog.locator('.diagram-dialog__level')).toHaveText('100%');
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(button).toBeFocused();
  });
});
