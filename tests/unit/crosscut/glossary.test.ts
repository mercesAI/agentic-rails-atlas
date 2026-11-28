import { describe, expect, it } from 'vitest';
import { plainOf, splitBackticks } from '../../../src/components/crosscut/lib/backticks';
import { rankTerm, searchText } from '../../../src/components/crosscut/lib/glossary';

describe('backtick code spans', () => {
  it('splits a definition into plain and code pieces', () => {
    expect(splitBackticks('the `line_items` array')).toEqual([
      { text: 'the ', code: false },
      { text: 'line_items', code: true },
      { text: ' array', code: false },
    ]);
    expect(splitBackticks('`vct` first')).toEqual([
      { text: 'vct', code: true },
      { text: ' first', code: false },
    ]);
  });
  it('leaves a string with an odd number of backticks alone', () => {
    expect(splitBackticks('a stray ` mark')).toEqual([{ text: 'a stray ` mark', code: false }]);
    expect(splitBackticks('no marks')).toEqual([{ text: 'no marks', code: false }]);
  });
  it('drops the marks for search text', () => {
    expect(plainOf('ACP added the `authentication_required` status')).toBe('ACP added the authentication_required status');
    expect(searchText({ term: 'Mandate', aliases: [], plain: 'a `mandate` record' })).not.toContain('`');
  });
});

describe('glossary ranking', () => {
  const t = (term: string, aliases: string[] = [], plain = '') => ({ term, aliases, plain });
  it('puts the exact term before longer terms and definition matches', () => {
    const terms = [t('Cart Mandate', [], 'a mandate'), t('Mandate'), t('Signer', [], 'signs the mandate'), t('Mandate receipt')];
    const ranked = [...terms].sort((a, b) => rankTerm(b, 'mandate') - rankTerm(a, 'mandate'));
    expect(ranked.map((x) => x.term)).toEqual(['Mandate', 'Mandate receipt', 'Cart Mandate', 'Signer']);
  });
  it('needs every word of the query and ranks an exact alias high', () => {
    expect(rankTerm(t('Facilitator', ['x402 facilitator']), 'x402 facilitator')).toBe(90);
    expect(rankTerm(t('Facilitator'), 'facilitator settle')).toBe(0);
    expect(rankTerm(t('Facilitator', [], 'verifies and settles'), 'facilitator settle')).toBeGreaterThan(0);
  });
  it('matches everything with an empty query', () => {
    expect(rankTerm(t('Anything'), '  ')).toBe(1);
  });
});
