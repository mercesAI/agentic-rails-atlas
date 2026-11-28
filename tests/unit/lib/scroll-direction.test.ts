import { describe, expect, it } from 'vitest';
import { DOWN_HIDE, UP_SHOW, nextRun } from '../../../src/lib/client/scroll-direction';

describe('scroll direction runs', () => {
  it('grows while the direction holds', () => {
    expect(nextRun(-30, -30)).toBe(-60);
    expect(nextRun(10, 5)).toBe(15);
  });

  it('restarts when the direction turns', () => {
    expect(nextRun(-200, 8)).toBe(8);
    expect(nextRun(400, -20)).toBe(-20);
    expect(nextRun(0, -5)).toBe(-5);
  });

  it('shows after a longer run up than it takes to hide again going down', () => {
    let run = 0;
    for (const d of [-20, -20]) run = nextRun(run, d);
    expect(run > -UP_SHOW).toBe(true);
    run = nextRun(run, -20);
    expect(run <= -UP_SHOW).toBe(true);
    run = nextRun(run, DOWN_HIDE);
    expect(run >= DOWN_HIDE).toBe(true);
  });
});
