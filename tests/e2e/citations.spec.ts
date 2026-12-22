/**
 * Citation markers, the drawer payload and the source list. The build drops every claim a page never mentions from
 * its payload and moves the payload into a content-hashed file under /data/ (src/lib/build/prune-citations.ts);
 * these tests guard that no marker loses its data, that the drawer opens, reads and passes axe, and that a link into
 * a folded source list opens it.
 */
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { expect, test } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

interface Payload {
  sources: { id: string }[];
  claims: { id: string; sources: string[] }[];
}

function builtPages(dir = 'dist'): { url: string; html: string }[] {
  const out: { url: string; html: string }[] = [];
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) {
      if (name !== 'pagefind' && name !== '_astro' && name !== 'data') out.push(...builtPages(full));
    } else if (name.endsWith('.html')) {
      out.push({ url: `/${relative('dist', full)}`, html: readFileSync(full, 'utf8') });
    }
  }
  return out;
}

/** The page's payload: the file its carrier names (a built page), or the element's own JSON (an older build). */
function payloadOf(html: string): Payload | null {
  const ref = /<script type="application\/json" id="atlas-citations" data-src="\/data\/([^"]+)"><\/script>/.exec(html);
  if (ref) {
    const file = join('dist', 'data', ref[1] ?? '');
    return existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')) as Payload) : null;
  }
  const block = /<script type="application\/json" id="atlas-citations">([\s\S]*?)<\/script>/.exec(html);
  return block ? (JSON.parse(block[1] ?? '{}') as Payload) : null;
}

test.describe('citation payload', () => {
  test('every marker on every built page resolves to its claim, the claim sources and its sources in that page payload', () => {
    test.skip(test.info().project.name !== 'desktop', 'reads dist/ once; the viewport does not matter');
    const problems: string[] = [];
    let markers = 0;
    let moved = 0;
    for (const { url, html } of builtPages()) {
      if (/id="atlas-citations" data-src=/.test(html)) moved++;
      const ids = new Set([...html.matchAll(/data-cite="([^"]*)"/g)].flatMap((m) => (m[1] ?? '').split(/[\s,]+/).filter(Boolean)));
      if (!ids.size) continue;
      markers += ids.size;
      const payload = payloadOf(html);
      if (!payload) {
        problems.push(`${url}: markers but no payload`);
        continue;
      }
      const claims = new Map(payload.claims.map((c) => [c.id, c]));
      const sources = new Set(payload.sources.map((s) => s.id));
      for (const id of ids) {
        if (id.startsWith('clm-')) {
          const claim = claims.get(id);
          if (!claim) problems.push(`${url}: claim ${id} not in the payload`);
          else for (const s of claim.sources) if (!sources.has(s)) problems.push(`${url}: source ${s} of ${id} not in the payload`);
        } else if (!sources.has(id)) problems.push(`${url}: source ${id} not in the payload`);
      }
    }
    expect(markers).toBeGreaterThan(1000);
    // The payloads left the HTML: pages name their file instead of carrying the JSON.
    expect(moved).toBeGreaterThan(40);
    expect(problems).toEqual([]);
  });

  test('a citation marker is joined to the word before it by a no-break space', () => {
    test.skip(test.info().project.name !== 'desktop', 'reads dist/ once');
    const html = readFileSync(join('dist', 'p', 'x402', 'index.html'), 'utf8');
    const body = html.replace(/<(script|style|pre|code|template|astro-island)\b[\s\S]*?<\/\1>/gi, '');
    expect(body).toContain(' <sup class="cite"');
    expect(body.match(/[ \t\n]<sup class="cite"/g) ?? []).toEqual([]);
  });

  test('a claim marker on a scenario page opens the drawer with the claim text and its sources', async ({ page }) => {
    await page.goto('/scenarios/metered-inference/');
    // The drawer hydrates on first use (client:demand): nothing of it runs before a marker is used, and the first
    // activation is replayed once it listens, so it is not lost.
    await expect(page.locator('astro-island[component-url*="CitationDrawer"]')).toHaveAttribute('ssr', '');
    // Markers inside reading-mode blocks the current mode hides are in the DOM but not reachable.
    const marker = page.locator('[data-cite^="clm-"]:visible').first();
    // Keyboard activation: a pointer click from Playwright aims at the first box of the link, which is
    // its clipped screen-reader label, and lands on the paragraph instead.
    await marker.focus();
    await page.keyboard.press('Enter');
    const drawer = page.getByRole('dialog', { name: 'Source details' });
    await expect(drawer).toBeVisible();
    await expect(drawer.locator('.drawer__claim-text').first()).not.toBeEmpty();
    await expect(drawer.locator('.drawer__sources li').first()).toBeVisible();
    await expect(drawer.locator('.drawer__missing')).toHaveCount(0);
    // The sub line counts what the drawer shows.
    await expect(drawer.locator('.drawer__sub')).toContainText(/Markers? \d/);
    await expect(drawer.locator('.drawer__sub')).toContainText(/\d+ sources?/);
  });

  for (const theme of ['light', 'dark'] as const) {
    test(`the open drawer passes axe in the ${theme} theme`, async ({ page }) => {
      await page.addInitScript((t) => localStorage.setItem('atlas:theme', t), theme);
      await page.goto('/p/x402/');
      // The first activation of a marker loads the drawer and is replayed once it listens (client:demand).
      const marker = page.locator('[data-cite^="clm-"]:visible').first();
      await marker.focus();
      await page.keyboard.press('Enter');
      const drawer = page.getByRole('dialog', { name: 'Source details' });
      await expect(drawer.locator('.drawer__sources li').first()).toBeVisible();
      const results = await new AxeBuilder({ page }).include('dialog.drawer').analyze();
      const serious = results.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
      expect(serious.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)).toEqual([]);
    });
  }
});

test.describe('source lists', () => {
  test('a tool page folds its list and a deep link to an entry opens it at that entry', async ({ page }) => {
    await page.goto('/compare/');
    const fold = page.locator('details[data-source-fold]');
    await expect(fold).toHaveCount(1);
    await expect(fold).not.toHaveAttribute('open', '');
    await expect(fold.locator('summary')).toContainText(/Sources/);
    await page.goto('/compare/#src-12');
    await expect(fold).toHaveAttribute('open', '');
    await expect(page.locator('#src-12')).toBeInViewport();
  });

  test('a protocol page keeps its list open', async ({ page }) => {
    await page.goto('/p/x402/');
    await expect(page.locator('#sources details[data-source-fold]')).toHaveCount(0);
    await expect(page.locator('#sources .source-list__items > li').first()).toBeAttached();
  });

  test('headings carry no inserted copy buttons and keep their own names', async ({ page }) => {
    await page.goto('/p/x402/');
    await page.waitForLoadState('networkidle');
    await expect(page.locator('main .copy-link')).toHaveCount(0);
    await expect(page.getByRole('heading', { name: /Copy link to/ })).toHaveCount(0);
  });
});
