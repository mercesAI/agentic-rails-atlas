import { describe, expect, it } from 'vitest';
import { bulletCount, phoneSafeHtml, plural, splitSections, tableRows, tablesOf, withoutTables } from '../../../src/components/crosscut/lib/logs';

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
    expect(hex).toContain('<span class="cc-scrollword">0x8004Cc8439f36fd5F9F049D9fF86523Df6dAAB58</span>');
    expect(phoneSafeHtml('<p>short words only</p>')).toBe('<p>short words only</p>');
  });
});
