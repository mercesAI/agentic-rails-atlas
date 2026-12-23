import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { decodeXml, defaultSince, ercStatus, feedItems, parseFeed, renderReport, validateWatchList, versionList, versionsSince } from '../../../scripts/lib/watch';

const RSS = `<?xml version="1.0"?><rss><channel><title>Feed</title>
<item><title><![CDATA[Agents pay over MPP]]></title><link>https://example.com/blog/a</link><pubDate>Mon, 21 Dec 2026 10:00:00 GMT</pubDate></item>
<item><title>How stablecoins work &amp; why</title><link>https://example.com/learn/b</link><pubDate>Sun, 20 Dec 2026 10:00:00 GMT</pubDate></item>
<item><title>Old news</title><link>https://example.com/blog/c</link><pubDate>Mon, 02 Nov 2026 10:00:00 GMT</pubDate></item>
<item><title>No date</title><link>https://example.com/blog/d</link></item>
</channel></rss>`;

const ATOM = `<feed xmlns="http://www.w3.org/2005/Atom"><title>Blog</title>
<entry><title>MCP release</title><link rel="alternate" href="https://example.org/post"/><updated>2026-12-15T08:00:00Z</updated></entry>
</feed>`;

describe('watch helpers', () => {
  it('parses RSS and Atom entries with ISO dates', () => {
    const rss = parseFeed(RSS);
    expect(rss).toHaveLength(4);
    expect(rss[0]).toEqual({ title: 'Agents pay over MPP', link: 'https://example.com/blog/a', date: '2026-12-21T10:00:00.000Z' });
    expect(rss[1]?.title).toBe('How stablecoins work & why');
    expect(rss[3]?.date).toBe('');
    expect(parseFeed(ATOM)).toEqual([{ title: 'MCP release', link: 'https://example.org/post', date: '2026-12-15T08:00:00.000Z' }]);
  });

  it('keeps feed entries in the window that match the title and link patterns, and drops undated ones', () => {
    const entries = parseFeed(RSS);
    expect(feedItems(entries, { label: 'F', url: 'https://example.com/rss' }, '2026-12-01').map((i) => i.what)).toEqual(['F: Agents pay over MPP', 'F: How stablecoins work & why']);
    expect(feedItems(entries, { label: 'F', url: 'https://x', match: 'mpp' }, '2026-12-01')).toHaveLength(1);
    expect(feedItems(entries, { label: 'F', url: 'https://x', linkMatch: '/blog/' }, '2026-12-01').map((i) => i.url)).toEqual(['https://example.com/blog/a']);
  });

  it('lists versions since a date, newest first, without pre-releases', () => {
    const times = { created: '2025-01-01T00:00:00Z', modified: '2026-12-22T00:00:00Z', '2.33.0': '2026-12-01T10:00:00Z', '2.35.0': '2026-12-21T10:00:00Z', '2.32.0': '2026-11-20T10:00:00Z', '0.0.0-main-20261222': '2026-12-22T00:00:00Z' };
    expect(versionsSince(times, '2026-11-28')).toEqual([{ version: '2.35.0', date: '2026-12-21' }, { version: '2.33.0', date: '2026-12-01' }]);
    expect(versionList([1, 2, 3, 4, 5, 6, 7, 8].map((n) => ({ version: `0.${n}.0` })))).toBe('0.1.0, 0.2.0, 0.3.0, 0.4.0, 0.5.0, 0.6.0 and 2 more');
  });

  it('reads the status of an ERC front matter', () => {
    expect(ercStatus('---\neip: 8226\ntitle: X\nstatus: Review\ntype: Standards Track\n---\n\nBody status: Final')).toBe('Review');
    expect(ercStatus('no front matter')).toBe('');
  });

  it('starts the window at the last run, else seven days back', () => {
    expect(defaultSince('2026-12-23', '2026-12-16T07:00:00.000Z')).toBe('2026-12-16');
    expect(defaultSince('2026-12-23')).toBe('2026-12-16');
    expect(defaultSince('2026-03-03')).toBe('2026-02-24');
  });

  it('decodes entities and strips tags', () => {
    expect(decodeXml('A &lt;b&gt; &#8217; &#x2019; <i>c</i>')).toBe('A <b> \u2019 \u2019 c');
  });

  it('renders busy areas first and lists failed checks and manual sources', () => {
    const md = renderReport(
      [
        { key: 'a', label: 'Quiet', items: [], errors: ['npm x: HTTP 404'], manual: ['https://example.com/news'] },
        { key: 'b', label: 'Busy', items: [{ kind: 'commits', what: 'r: 2 commits', date: '2026-12-02' }, { kind: 'advisory', what: 'r GHSA-1', date: '2026-12-01' }], errors: [], manual: [] },
      ],
      '2026-11-28',
      '2026-12-23',
    );
    expect(md.indexOf('## Busy')).toBeLessThan(md.indexOf('## Quiet'));
    expect(md.indexOf('**advisory**')).toBeLessThan(md.indexOf('**commits**'));
    expect(md).toContain('2 items in 1 of 2 areas; 1 checks failed.');
    expect(md).toContain('- npm x: HTTP 404');
    expect(md).toContain('- https://example.com/news');
  });

  it('accepts the repository watch list and rejects a malformed one', () => {
    const list = validateWatchList(JSON.parse(readFileSync(join(process.cwd(), 'research', 'watch.json'), 'utf8')));
    expect(list.areas.length).toBeGreaterThanOrEqual(8);
    expect(() => validateWatchList({ areas: [{ key: 'a', label: 'A', repos: ['not a repo'] }] })).toThrow(/owner\/name/);
    expect(() => validateWatchList({ areas: [{ key: 'a', label: 'A' }, { key: 'a', label: 'B' }] })).toThrow(/duplicate/);
    expect(() => validateWatchList({ areas: [{ key: 'a', label: 'A', feeds: [{ label: 'F', url: 'http://x' }] }] })).toThrow(/https/);
  });
});
