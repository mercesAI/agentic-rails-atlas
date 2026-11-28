import { describe, expect, it } from 'vitest';
import { splitFirstSentence } from '@/lib/sentence';

describe('splitFirstSentence', () => {
  it('splits after the first sentence', () => {
    expect(splitFirstSentence('Protocol V2 has been live since 2025-12-11. The upto binding is newer.')).toEqual({
      first: 'Protocol V2 has been live since 2025-12-11.',
      rest: 'The upto binding is newer.',
    });
  });

  it('keeps version numbers and dates inside the first sentence', () => {
    const s = splitFirstSentence('The specification is v0.2.0 (2026-04-28), a draft with samples. Google says more.');
    expect(s.first).toBe('The specification is v0.2.0 (2026-04-28), a draft with samples.');
    expect(s.rest).toBe('Google says more.');
  });

  it('returns the whole text when there is one sentence', () => {
    expect(splitFirstSentence('Live in pilots')).toEqual({ first: 'Live in pilots', rest: '' });
  });
});
