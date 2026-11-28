import { describe, expect, it } from 'vitest';
import { bulletCount, keepDates, phoneSafeHtml, plural, splitSections, tableRows, tablesOf, withoutTables, wrapsAtHyphens } from '../../../src/components/crosscut/lib/logs';

const log = `Intro line.

| # | Said | Correct |
|---|---|---|
| 1 | a | b |
| 2 | c | d |

## Found during the 2026-11-21 refresh

Text before.

| # | Said | Correct |
|---|---|---|
| F1 | e | f |

## Empty round
`;

describe('methodology logs', () => {
  it('splits at level-2 headings and keeps the text before the first one', () => {
    const parts = splitSections(log);
    expect(parts.map((p) => p.title)).toEqual([null, 'Found during the 2026-11-21 refresh', 'Empty round']);
    expect(parts[0]?.body.startsWith('Intro line.')).toBe(true);
  });
  it('counts table body rows, not header or separator rows', () => {
    expect(tableRows(log)).toBe(3);
    expect(tableRows(splitSections(log)[1]!.body)).toBe(1);
  });
  it('separates an introduction from its table', () => {
    const first = splitSections(log)[0]!.body;
    expect(withoutTables(first)).toBe('Intro line.');
    expect(tablesOf(first).split('\n')).toHaveLength(4);
  });
  it('counts bullets and says sizes in words', () => {
    expect(bulletCount('- a\n- b\n  - nested is not counted\n- c')).toBe(3);
    expect(plural(1, 'entry', 'entries')).toBe('1 entry');
    expect(plural(184, 'entry', 'entries')).toBe('184 entries');
  });
  it('lets long URLs wrap after their separators and puts an unbreakable word in a scrolling span', () => {
    const url = phoneSafeHtml('<p><a href="https://www.example.org/a/b">https://www.searchenginejournal.com/some/path</a></p>');
    expect(url).toContain('href="https://www.example.org/a/b"');
    expect(url).toContain('<wbr>');
    expect(url).not.toContain('cc-scrollword');
    const hex = phoneSafeHtml('<li>a proxy at 0x8004Cc8439f36fd5F9F049D9fF86523Df6dAAB58 on Base</li>');
    expect(hex).toContain('<span class="cc-scrollword" tabindex="0">0x8004Cc8439f36fd5F9F049D9fF86523Df6dAAB58</span>');
    expect(phoneSafeHtml('<p>short words only</p>')).toBe('<p>short words only</p>');
  });
  it('leaves a long hyphenated slug to wrap at its hyphens, in a link or in text', () => {
    const link = phoneSafeHtml(
      '<p><a href="https://fidoalliance.org/x/">https://fidoalliance.org/fido-alliance-to-develop-standards-for-trusted-ai-agent-interactions/</a></p>',
    );
    expect(link).not.toMatch(/cc-(scroll|cut)word/);
    expect(link).toContain('fido-alliance-to-develop-standards-for-trusted-ai-agent-interactions/');
    expect(phoneSafeHtml('<td>draft-ietf-webbotauth-httpsig-protocol-01</td>')).toBe('<td>draft-ietf-webbotauth-httpsig-protocol-01</td>');
    expect(wrapsAtHyphens('google-opens-native-ai-checkout-to-eligible-shopify-merchants-490407')).toBe(true);
    expect(wrapsAtHyphens('address-0x8004Cc8439f36fd5F9F049D9fF86523Df6dAAB58')).toBe(false);
  });
  it('keeps every date whole, in text and in links, but never inside a tag', () => {
    expect(phoneSafeHtml('<td>MPP IETF draft renamed 2026-09-09</td>')).toBe('<td>MPP IETF draft renamed <time datetime="2026-09-09">2026-09-09</time></td>');
    expect(phoneSafeHtml('<a href="https://x.org/2026-09-09">on 2026-09-09</a>')).toBe('<a href="https://x.org/2026-09-09">on <time datetime="2026-09-09">2026-09-09</time></a>');
    expect(keepDates('snapshot 20261007012440 and 12026-01-011')).toBe('snapshot 20261007012440 and 12026-01-011');
  });
  it('never puts a scrolling span inside a link: an unbreakable word there is cut with an ellipsis', () => {
    const html = phoneSafeHtml('<p>See <a href="https://basescan.org/a">0x8004Cc8439f36fd5F9F049D9fF86523Df6dAAB58</a> and 0x8004Cc8439f36fd5F9F049D9fF86523Df6dAAB58.</p>');
    expect(html).toContain('<a href="https://basescan.org/a"><span class="cc-cutword">0x8004Cc8439f36fd5F9F049D9fF86523Df6dAAB58</span></a>');
    expect(html).toContain(' and <span class="cc-scrollword" tabindex="0">0x8004Cc8439f36fd5F9F049D9fF86523Df6dAAB58.</span>');
    expect(html).not.toMatch(/<a [^>]*>[^]*cc-scrollword[^]*<\/a>/);
  });
});
