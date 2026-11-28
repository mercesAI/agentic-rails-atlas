import { describe, expect, it } from 'vitest';
import { fragmentId } from '../../../src/lib/url-fragment';

describe('fragmentId', () => {
  it('drops the hash and decodes percent escapes', () => {
    expect(fragmentId('#src-12')).toBe('src-12');
    expect(fragmentId('#caf%C3%A9')).toBe('café');
    expect(fragmentId('m-ev-1')).toBe('m-ev-1');
    expect(fragmentId('')).toBe('');
  });

  it('gives a malformed fragment back as written instead of throwing', () => {
    expect(fragmentId('#50%')).toBe('50%');
    expect(fragmentId('#%E0%A4%A')).toBe('%E0%A4%A');
  });
});
