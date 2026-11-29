import { describe, expect, it } from 'vitest';
import { overlaps } from '../../../src/lib/client/back-to-top';

describe('back to top over the focused element', () => {
  // The 44 px button in the bottom right corner of a 390 by 844 phone screen.
  const button = { left: 330, top: 780, right: 374, bottom: 824 };

  it('counts a focused cell under the button as covered', () => {
    expect(overlaps({ left: 332, top: 786, right: 373, bottom: 822 }, button, 8)).toBe(true);
  });

  it('counts a stop within the margin as covered: the hidden button sits 8 px lower and the ring draws outside', () => {
    expect(overlaps({ left: 280, top: 800, right: 326, bottom: 830 }, button, 8)).toBe(true);
    expect(overlaps({ left: 280, top: 800, right: 326, bottom: 830 }, button)).toBe(false);
  });

  it('leaves stops away from the corner alone', () => {
    expect(overlaps({ left: 16, top: 786, right: 200, bottom: 822 }, button, 8)).toBe(false);
    expect(overlaps({ left: 332, top: 500, right: 373, bottom: 536 }, button, 8)).toBe(false);
  });
});
