import { describe, expect, it } from 'vitest';
import { codeIsWide, longestLine, MEASURE_CHARS } from '../../../src/components/protocol/lib/code-width';

describe('code card width', () => {
  it('measures the longest line of all snippets, a tab as two characters', () => {
    expect(longestLine([{ code: 'a\nbbb' }, { code: '\tcc' }])).toBe(4);
    expect(longestLine([])).toBe(0);
  });

  it('takes the wide column only when a line would not fit the reading measure', () => {
    expect(codeIsWide([{ code: 'x'.repeat(MEASURE_CHARS) }])).toBe(false);
    expect(codeIsWide([{ code: `short\n${'x'.repeat(MEASURE_CHARS + 1)}` }])).toBe(true);
  });
});
