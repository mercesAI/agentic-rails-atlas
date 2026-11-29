import { readFileSync, readdirSync, statSync } from 'node:fs';
import { basename, join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Internal links written in the content (MDX and JSON under src/content) must point at pages the build makes: an
 * orbit item has a page of its own only when it is starred (src/pages/orbit/[slug].astro); every other item is a
 * card on the orbit hub, reached at /orbit/#orbit-<slug>. Protocol, scenario and persona links must name an entry
 * that exists.
 */
const ROOT = join(__dirname, '../../../src/content');

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return files(path);
    return /\.(mdx?|json)$/.test(name) ? [path] : [];
  });
}

const orbit = readdirSync(join(ROOT, 'orbit'))
  .filter((f) => f.endsWith('.mdx'))
  .map((f) => {
    const head = readFileSync(join(ROOT, 'orbit', f), 'utf8').split(/^---$/m)[1] ?? '';
    return { slug: /^slug:\s*"?([a-z0-9-]+)"?\s*$/m.exec(head)?.[1] ?? '', starred: /^starred:\s*true\s*$/m.test(head) };
  });
const orbitSlugs = new Set(orbit.map((o) => o.slug));
const orbitPages = new Set(orbit.filter((o) => o.starred).map((o) => o.slug));
const protocols = new Set(readdirSync(join(ROOT, 'protocols')).filter((d) => statSync(join(ROOT, 'protocols', d)).isDirectory()));
const scenarios = new Set(readdirSync(join(ROOT, 'scenarios')).filter((f) => f.endsWith('.mdx')).map((f) => basename(f, '.mdx')));
const personas = new Set(readdirSync(join(ROOT, 'personas')).filter((f) => f.endsWith('.json')).map((f) => basename(f, '.json')));

/** Every internal link target in the content (markdown links, href attributes and JSON strings). */
function linksIn(text: string): string[] {
  return [...text.matchAll(/(?:\]\(|href=["']|["'])(\/(?:orbit|p|scenarios|personas)\/[^)"'\s]*)/g)].map((m) => m[1] ?? '');
}

/** Why a link target is broken, or null when the build makes it. */
function broken(href: string): string | null {
  const [path = '', hash = ''] = href.split('#');
  let m = /^\/orbit\/([a-z0-9-]+)\/$/.exec(path);
  if (m) return orbitPages.has(m[1]!) ? null : orbitSlugs.has(m[1]!) ? `no page for ${m[1]}: link /orbit/#orbit-${m[1]}` : `no orbit item ${m[1]}`;
  if (path === '/orbit/' && hash.startsWith('orbit-')) return orbitSlugs.has(hash.slice(6)) ? null : `no orbit card ${hash}`;
  m = /^\/p\/([a-z0-9-]+)\/$/.exec(path);
  if (m) return protocols.has(m[1]!) ? null : `no protocol ${m[1]}`;
  m = /^\/scenarios\/([a-z0-9-]+)\/$/.exec(path);
  if (m) return scenarios.has(m[1]!) ? null : `no scenario ${m[1]}`;
  m = /^\/personas\/([a-z0-9-]+)\/$/.exec(path);
  if (m) return personas.has(m[1]!) ? null : `no persona ${m[1]}`;
  return null;
}

describe('internal links in the content', () => {
  it('finds the orbit items, protocols, scenarios and personas it checks against', () => {
    expect(orbitPages.size).toBeGreaterThan(10);
    expect(orbitSlugs.size).toBeGreaterThan(orbitPages.size);
    expect(protocols.size).toBe(8);
    expect(scenarios.size).toBeGreaterThan(5);
    expect(personas.size).toBeGreaterThan(10);
  });

  it('point at pages and cards that exist', () => {
    const bad: string[] = [];
    let checked = 0;
    for (const file of files(ROOT)) {
      for (const href of linksIn(readFileSync(file, 'utf8'))) {
        checked += 1;
        const why = broken(href);
        if (why) bad.push(`${file.slice(ROOT.length + 1)}: ${href} (${why})`);
      }
    }
    expect(checked).toBeGreaterThan(100);
    expect(bad).toEqual([]);
  });

  it('tells a missing orbit page from a card link and a protocol link', () => {
    const notStarred = orbit.find((o) => !o.starred)!.slug;
    expect(broken(`/orbit/${notStarred}/`)).toMatch(/^no page for/);
    expect(broken(`/orbit/#orbit-${notStarred}`)).toBeNull();
    expect(broken('/p/x402/')).toBeNull();
    expect(broken('/p/nope/')).toBe('no protocol nope');
  });
});
