import { describe, expect, it } from 'vitest';
import { citeLabel, numberRuns, parseNumberRuns } from '@/lib/cite-format';

describe('numberRuns and parseNumberRuns', () => {
  it('writes runs of two or more as a range and reads them back', () => {
    expect(numberRuns([9, 1, 2, 3, 5, 8, 3])).toBe('1-3 5 8-9');
    expect(parseNumberRuns('1-3 5 8-9')).toEqual([1, 2, 3, 5, 8, 9]);
  });

  it('round-trips any list as its sorted unique numbers', () => {
    const list = [40, 2, 7, 6, 5, 41, 100, 1];
    expect(parseNumberRuns(numberRuns(list))).toEqual([...new Set(list)].sort((a, b) => a - b));
  });

  it('handles empty and malformed input', () => {
    expect(numberRuns([])).toBe('');
    expect(parseNumberRuns('')).toEqual([]);
    expect(parseNumberRuns('  4 x 6-a 7-8 ')).toEqual([4, 7, 8]);
  });
});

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
