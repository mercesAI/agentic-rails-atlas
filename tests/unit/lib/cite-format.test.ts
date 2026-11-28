import { describe, expect, it } from 'vitest';
import { citeLabel } from '@/lib/cite-format';

describe('citeLabel', () => {
  it('collapses runs of three or more into a hyphen range', () => {
    expect(citeLabel([16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30])).toBe('16-30');
    expect(citeLabel([11, 34, 35, 36, 38, 39, 40, 41])).toBe('11, 34-36, 38-41');
  });

  it('keeps pairs and singles as numbers, sorted and unique', () => {
    expect(citeLabel([5, 3, 4, 4])).toBe('3-5');
    expect(citeLabel([12, 11])).toBe('11, 12');
    expect(citeLabel([7])).toBe('7');
    expect(citeLabel([])).toBe('');
  });

  it('shows at most three parts and counts the numbers left out', () => {
    expect(citeLabel([10, 13, 20, 21, 22, 23, 24, 25, 26, 30, 33, 35])).toBe('10, 13, 20-26, +3');
    expect(citeLabel([1, 3, 5, 7, 9], 2)).toBe('1, 3, +3');
  });

  it('never uses a dash character other than the hyphen', () => {
    expect(citeLabel([1, 2, 3, 9])).not.toMatch(/[–—]/);
  });
});
