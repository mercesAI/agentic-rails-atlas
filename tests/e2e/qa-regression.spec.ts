/** Regression tests for the 2026-10-14 QA sweep. */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

async function hydrated(page: Page) {
  await page.waitForFunction(() => {
    const el = document.querySelector('astro-island[component-url*="BubbleUniverse"]');
    return Boolean(el && !el.hasAttribute('ssr'));
  });
}

/**
 * The j, k and g shortcuts are installed by the page script (lib/client/keys.ts), which marks the command palette's
 * dialog once its listener is attached; a key pressed before that is lost.
 */
async function shortcutsReady(page: Page) {
  await page.locator('dialog.command-palette[data-shortcuts="ready"]').waitFor({ state: 'attached' });
}

test.describe('QA-001 orbit satellites', () => {
  test.skip(({ viewport }) => (viewport?.width ?? 0) < 710, 'desktop canvas only');

  test('every satellite resolves: internal pages exist, others are external', async ({ page, request }) => {
    await page.goto('/');
    await page.locator('.universe').scrollIntoViewIfNeeded();
    await hydrated(page);
    await page.getByRole('button', { name: /orbit/i }).first().click();
    const sats = await page.locator('a.usat').evaluateAll((els) =>
      els.map((e) => ({ href: e.getAttribute('href') ?? '', rel: e.getAttribute('rel') ?? '' })),
    );
    expect(sats.length).toBeGreaterThan(20);
    for (const s of sats) {
      if (s.href.startsWith('/orbit/')) {
        const res = await request.get(s.href);
        expect(res.status(), s.href).toBe(200);
      } else {
        expect(s.href, 'external satellite').toMatch(/^https:\/\//);
        expect(s.rel).toContain('external');
      }
    }
  });
});

function builtPages(): string[] {
  const out: string[] = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const full = join(dir, name);
      if (statSync(full).isDirectory()) {
        if (name !== 'pagefind' && name !== '_astro') walk(full);
      } else if (name === 'index.html') {
        out.push(dir === 'dist' ? '/' : `/${relative('dist', dir)}/`);
      }
    }
  };
  walk('dist');
  return out.sort();
}

test.describe('QA-002 to QA-004, QA-012: no sideways page scroll', () => {
  test.describe.configure({ timeout: 240_000 });
  // 320 px is a desktop window at 400 % zoom (WCAG 1.4.10 reflow).
  for (const width of [320, 360, 375, 768, 1440]) {
    test(`no page scrolls horizontally at ${width} px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 800 });
      const failures: string[] = [];
      for (const url of builtPages()) {
        await page.goto(url, { waitUntil: 'load' });
        const [sw, iw] = await page.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth]);
        if (sw > iw) failures.push(`${url}: scrollWidth ${sw} > ${iw}`);
      }
      expect(failures).toEqual([]);
    });
  }

  test('flow player stays inside its column at desktop width', async ({ page }) => {
    test.skip((page.viewportSize()?.width ?? 0) < 1024, 'desktop only');
    for (const slug of ['mastercard-agent-pay', 'visa-tap']) {
      await page.goto(`/p/${slug}/`);
      const fp = page.locator('.fp').first();
      await fp.scrollIntoViewIfNeeded();
      const box = await fp.boundingBox();
      const col = await page.locator('.psec').first().boundingBox();
      expect(box!.x + box!.width, slug).toBeLessThanOrEqual(col!.x + col!.width + 1);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    }
  });
});

test.describe('wide pages line up with the header on large monitors', () => {
  test.skip(({ viewport }) => (viewport?.width ?? 0) < 1024, 'desktop project only');
  for (const width of [1920, 2560]) {
    for (const url of ['/compare/', '/orbit/']) {
      test(`${url} at ${width} px: the page title starts at the brand's left edge`, async ({ page }) => {
        await page.setViewportSize({ width, height: 1200 });
        await page.goto(url);
        const brand = await page.locator('.site-header .brand').boundingBox();
        const title = await page.locator('main h1').first().boundingBox();
        expect(brand && title).toBeTruthy();
        expect(Math.abs(title!.x - brand!.x)).toBeLessThanOrEqual(1);
      });
    }
  }
});

test.describe('header menus', () => {
  test('a menu closes when focus leaves it, and ArrowDown opens it at the first item', async ({ page }) => {
    test.skip((page.viewportSize()?.width ?? 0) < 1100, 'one-row header only');
    await page.goto('/compare/');
    const trigger = page.locator('.site-nav__group--protocols > .site-nav__trigger');
    await expect(trigger).toHaveAttribute('aria-expanded', 'false');
    await trigger.click();
    await expect(page.locator('#nav-protocols')).toBeVisible();
    const links = await page.locator('#nav-protocols a').count();
    for (let i = 0; i <= links; i++) await page.keyboard.press('Tab');
    await expect(trigger).toHaveAttribute('aria-expanded', 'false');
    await expect(page.locator('#nav-protocols')).toBeHidden();
    await trigger.focus();
    await page.keyboard.press('ArrowDown');
    await expect(page.locator('#nav-protocols a').first()).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(trigger).toBeFocused();
    await expect(page.locator('#nav-protocols')).toBeHidden();
  });

  test('the one-row header fits from 1100 px: no two header items overlap', async ({ page }) => {
    test.skip((page.viewportSize()?.width ?? 0) < 1100, 'one-row header only');
    await page.goto('/p/x402/');
    for (let w = 1100; w <= 1340; w += 20) {
      await page.setViewportSize({ width: w, height: 800 });
      const overlaps = await page.evaluate(() => {
        const items = [...document.querySelectorAll<HTMLElement>('.brand, .site-nav__list > li > :is(a, button), .search-btn--panel, .site-header__controls')]
          .filter((e) => e.getClientRects().length > 0)
          .map((e) => ({ name: (e.textContent ?? '').trim().slice(0, 12) || e.className, r: e.getBoundingClientRect() }));
        const out: string[] = [];
        for (let i = 0; i < items.length; i++)
          for (let k = i + 1; k < items.length; k++) {
            const a = items[i]!.r;
            const b = items[k]!.r;
            if (Math.min(a.right, b.right) - Math.max(a.left, b.left) > 0.5 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 0.5) out.push(`${items[i]!.name} x ${items[k]!.name}`);
          }
        return out;
      });
      expect(overlaps, `header items overlap at ${w} px`).toEqual([]);
    }
  });

  test('the phone sheet lists the eight protocols, says Close, and returns focus on Escape', async ({ page }) => {
    test.skip((page.viewportSize()?.width ?? 0) >= 1100, 'menu sheet only');
    await page.goto('/');
    const menu = page.getByRole('button', { name: 'Menu' });
    await menu.click();
    await expect(page.locator('[data-menu-toggle]')).toHaveAttribute('aria-expanded', 'true');
    await expect(page.locator('[data-menu-label]')).toHaveText('Close');
    await expect(page.locator('#site-nav-panel .mega__item:visible')).toHaveCount(8);
    await page.keyboard.press('Escape');
    await expect(page.locator('[data-menu-toggle]')).toBeFocused();
    await expect(page.locator('#site-nav-panel')).toBeHidden();
  });

  test('Tab from the Close button of the open sheet moves into the sheet, which stays open', async ({ page }) => {
    test.skip((page.viewportSize()?.width ?? 0) >= 1100, 'menu sheet only');
    await page.goto('/compare/');
    const menu = page.locator('[data-menu-toggle]');
    await menu.focus();
    await page.keyboard.press('Enter');
    await expect(menu).toHaveAttribute('aria-expanded', 'true');
    await page.keyboard.press('Tab');
    await expect(page.locator('#site-nav-panel .site-nav__home a')).toBeFocused();
    await expect(menu).toHaveAttribute('aria-expanded', 'true');
  });
});

test.describe('header without JavaScript', () => {
  test.use({ javaScriptEnabled: false });
  test('menus stay reachable and controls that need a script are hidden', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('.search-btn:visible')).toHaveCount(0);
    await expect(page.locator('.theme-switch:visible')).toHaveCount(0);
    if ((page.viewportSize()?.width ?? 0) >= 1100) {
      await page.locator('.site-nav__group--protocols').hover();
      await expect(page.locator('#nav-protocols')).toBeVisible();
    } else {
      const link = page.locator('a.menu-btn--link');
      await expect(link).toBeVisible();
      await expect(link).toHaveAttribute('href', '#site-footer-nav');
      await expect(page.locator('#site-footer-nav')).toHaveCount(1);
    }
  });

  test('a protocol page lists its twenty section links, and the section bar that needs a script is hidden', async ({ page }) => {
    await page.goto('/p/x402/');
    await expect(page.locator('.proto-bar')).toBeHidden();
    await expect(page.locator('.proto__left a.toc__link:visible')).toHaveCount(20);
    await expect(page.locator('.toc__reset')).toBeHidden();
  });
});

test.describe('QA-006 j and k move through sections', () => {
  test.skip(({ viewport }) => (viewport?.width ?? 0) < 1024, 'desktop only');

  test('j steps forward one section at a time, k steps back', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/p/x402/');
    await shortcutsReady(page);
    await page.locator('main').click({ position: { x: 5, y: 5 } }).catch(() => undefined);
    const ids = await page.locator('[data-section]').evaluateAll((els) => els.map((e) => e.id));
    expect(ids.length).toBeGreaterThan(6);
    const topOf = (id: string) => page.evaluate((i) => document.getElementById(i)!.getBoundingClientRect().top, id);
    const offset = await page.evaluate(() => parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop));
    const seen: number[] = [];
    for (let n = 0; n < 5; n++) {
      await page.keyboard.press('j');
      await expect.poll(async () => Math.abs((await topOf(ids[n]!)) - offset), { timeout: 3000 }).toBeLessThan(3);
      seen.push(await page.evaluate(() => window.scrollY));
    }
    expect([...seen].sort((a, b) => a - b)).toEqual(seen);
    expect(new Set(seen).size).toBe(seen.length);
    for (let n = 3; n >= 0; n--) {
      await page.keyboard.press('k');
      await expect.poll(async () => Math.abs((await topOf(ids[n]!)) - offset), { timeout: 3000 }).toBeLessThan(3);
    }
  });

  test('in STE mode j and k follow the visual order (A, D, C, E) and skip the hidden section B', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.addInitScript(() => localStorage.setItem('atlas:reading-mode', 'ste'));
    await page.goto('/p/x402/');
    await expect(page.locator('html')).toHaveAttribute('data-reading-mode', 'ste');
    await shortcutsReady(page);
    await page.locator('main').click({ position: { x: 5, y: 5 } }).catch(() => undefined);
    const offset = await page.evaluate(() => parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop));
    const topOf = (id: string) => page.evaluate((i) => document.getElementById(i)!.getBoundingClientRect().top, id);
    for (const id of ['a-tldr', 'd-ste', 'c-diagrams', 'e-personas']) {
      await page.keyboard.press('j');
      await expect.poll(async () => Math.abs((await topOf(id)) - offset), { timeout: 3000 }).toBeLessThan(3);
      await expect(page.locator(`[data-toc-link="${id}"]`)).toHaveAttribute('aria-current', 'location');
    }
    await page.keyboard.press('k');
    await expect.poll(async () => Math.abs((await topOf('c-diagrams')) - offset), { timeout: 3000 }).toBeLessThan(3);
    await page.keyboard.press('k');
    await expect.poll(async () => Math.abs((await topOf('d-ste')) - offset), { timeout: 3000 }).toBeLessThan(3);
  });
});

test.describe('QA-005 offline support', () => {
  test('visited and unvisited pages load with the network off; manifest exists', async ({ page, context, request }) => {
    const manifest = await request.get('/manifest.webmanifest');
    expect(manifest.status()).toBe(200);
    const m = await manifest.json();
    expect(m).toMatchObject({ display: 'standalone', start_url: '/' });
    expect(m.name && m.short_name && m.theme_color && m.background_color && m.icons?.length).toBeTruthy();

    await page.goto('/');
    await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined));
    await page.goto('/p/x402/');
    await expect
      .poll(
        () =>
          page.evaluate(async () => {
            const keys = (await caches.keys()).filter((k) => k.startsWith('atlas-'));
            if (keys.length !== 1) return 0;
            return (await (await caches.open(keys[0]!)).keys()).length;
          }),
        { timeout: 60_000 },
      )
      .toBeGreaterThan(150);
    // Reload once so the page is controlled by the worker.
    await page.reload();
    await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined));

    await context.setOffline(true);
    try {
      await page.reload();
      await expect(page.locator('h1').first()).toContainText(/x402/i);
      await page.goto('/p/ap2/');
      await expect(page.locator('h1').first()).toContainText(/AP2|Agent Payments/i);
      await page.goto('/glossary/');
      await expect(page.locator('h1').first()).toBeVisible();
      await page.goto('/');
      await expect(page.locator('h1').first()).toBeVisible();
    } finally {
      await context.setOffline(false);
    }
  });
});

test.describe('QA-009, QA-010 headings and table headers', () => {
  const pages = ['/library/', '/scenarios/metered-inference/', '/scenarios/agent-buys-one-api-call/', '/scenarios/shopper-in-gemini/'];
  for (const url of pages) {
    test(`axe finds no heading-order or empty-table-header issue on ${url}`, async ({ page }) => {
      await page.goto(url);
      await page.waitForLoadState('networkidle');
      const results = await new AxeBuilder({ page }).withRules(['heading-order', 'empty-table-header', 'empty-heading']).analyze();
      expect(results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)).toEqual([]);
    });
  }
});

test.describe('QA-007 glossary scoping and tooltip text', () => {
  test('a Stripe MPP term does not annotate x402 prose, and tooltips show no backticks', async ({ page }) => {
    await page.goto('/p/x402/');
    expect(await page.locator('button.term[data-term="charge"]').count()).toBe(0);
    await page.goto('/p/stripe-mpp/');
    const term = page.locator('button.term[data-term="charge"]').first();
    await term.scrollIntoViewIfNeeded();
    await term.focus();
    const tip = page.locator('#term-tooltip');
    await expect(tip).toBeVisible();
    expect(await tip.innerText()).not.toContain('`');
    await expect(tip).toContainText(/glossary/i);
  });
});

test.describe('QA-008 findings link to existing targets', () => {
  for (const slug of ['visa-tap', 'mastercard-agent-pay']) {
    test(`${slug}: every in-page paper link has a target`, async ({ page }) => {
      await page.goto(`/p/${slug}/`);
      const hrefs = await page.locator('.finding-list a[href^="#pub-"]').evaluateAll((els) => els.map((e) => e.getAttribute('href')!));
      for (const h of hrefs) expect(await page.locator(h).count(), h).toBeGreaterThan(0);
    });
  }
});

test.describe('QA-017 empty search results', () => {
  test('library, compare and glossary say when nothing matches', async ({ page }) => {
    // The library and compare search boxes live in client:visible islands; typing before
    // hydration leaves the text in the input without a React change event.
    // Scoped to main: the command palette's field (also a hydrated search input) sits outside it, in a closed dialog.
    const hydratedSearch = () => page.locator('main astro-island:not([ssr]) input[type="search"]').first();
    await page.goto('/library/');
    await hydratedSearch().fill('zzzzqqq');
    await expect(page.getByText(/No entries match/)).toBeVisible();
    await page.goto('/compare/');
    await hydratedSearch().fill('zzzzqqq');
    await expect(page.getByText(/No dimension matches/)).toBeVisible();
    await page.goto('/glossary/');
    await page.locator('#gl-q').fill('zzzzqqq');
    await expect(page.locator('#gl-empty')).toBeVisible();
  });
});

test.describe('document titles', () => {
  /** The text of a built page's <title>, with the entities Astro writes decoded, so it is measured as a reader sees it. */
  const titleOf = (html: string) =>
    (/<title>([^<]*)<\/title>/.exec(html)?.[1] ?? '')
      .replace(/&#39;/g, "'")
      .replace(/&quot;/g, '"')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&amp;/g, '&');

  test('every built page has a <title> of at most 60 characters, and keeps its longer search title for sharing', () => {
    test.skip(test.info().project.name !== 'desktop', 'reads dist/ once; the viewport does not matter');
    const pages = [...builtPages().map((url) => join('dist', url, 'index.html')), join('dist', '404.html')];
    const long: string[] = [];
    let shared = 0;
    for (const file of pages) {
      const html = readFileSync(file, 'utf8');
      const title = titleOf(html);
      expect(title, file).not.toBe('');
      if (title.length > 60) long.push(`${file}: ${title.length} "${title}"`);
      if (/<meta property="og:title" content="[^"]{61,}"/.test(html)) shared++;
    }
    expect(pages.length).toBeGreaterThan(60);
    expect(long).toEqual([]);
    // The long titles written for search results stay in og:title and twitter:title.
    expect(shared).toBeGreaterThan(40);
  });
});

test.describe('footer on phones', () => {
  test('the three link lists fold under buttons that name and count them, and each opens with a press', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/notes/');
    const nav = page.locator('#site-footer-nav');
    const protocols = nav.getByRole('button', { name: /^Protocol pages/ });
    await expect(nav.getByRole('button')).toHaveCount(3);
    await expect(protocols).toHaveAttribute('aria-expanded', 'false');
    await expect(nav.locator('a').first()).toBeHidden();
    // About a screen tall instead of two.
    expect((await page.locator('footer.site-footer').boundingBox())?.height ?? 0).toBeLessThan(700);
    await protocols.click();
    await expect(protocols).toHaveAttribute('aria-expanded', 'true');
    await expect(nav.locator('#site-footer-protocols a')).toHaveCount(await nav.locator('#site-footer-protocols li').count());
    await expect(nav.locator('#site-footer-protocols a').first()).toBeVisible();
    // A closed list waits for find in page (hidden="until-found"); from 768 px every list shows, with no buttons.
    await expect(nav.locator('#site-footer-explore')).toHaveAttribute('hidden', 'until-found');
    await page.setViewportSize({ width: 1024, height: 800 });
    await expect(nav.getByRole('button')).toHaveCount(0);
    await expect(nav.locator('#site-footer-explore a').first()).toBeVisible();
  });
});

test.describe('footer without JavaScript', () => {
  test.use({ javaScriptEnabled: false });
  test('every footer link shows on a phone, so the menu link that points to it stays whole', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/notes/');
    const links = page.locator('#site-footer-nav a');
    expect(await links.count()).toBeGreaterThan(20);
    for (const link of await links.all()) await expect(link).toBeVisible();
    await expect(page.locator('#site-footer-nav button:visible')).toHaveCount(0);
  });
});
