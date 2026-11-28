import { describe, expect, it } from 'vitest';
import { HOVER_INTENT_MS, placeTooltip } from '../../../src/lib/client/glossary-tooltip';

const view = { width: 1440, height: 900 };
const tip = { width: 352, height: 180 };

describe('glossary tooltip placement', () => {
  it('goes under the term when it fits there', () => {
    expect(placeTooltip({ top: 200, bottom: 224, left: 400 }, tip, view)).toEqual({ left: 400, top: 232, side: 'below' });
  });

  it('flips above a term near the bottom of the window', () => {
    // Under the term at y 822 it would end at 1010, past a 900 px window.
    expect(placeTooltip({ top: 800, bottom: 822, left: 400 }, tip, view)).toEqual({ left: 400, top: 800 - 8 - 180, side: 'above' });
  });

  it('stays under the term when neither side fits whole, and keeps 16 px from the window edges', () => {
    expect(placeTooltip({ top: 100, bottom: 120, left: 400 }, { width: 352, height: 860 }, view).side).toBe('below');
    expect(placeTooltip({ top: 200, bottom: 224, left: 1300 }, tip, view).left).toBe(1440 - 352 - 16);
    expect(placeTooltip({ top: 200, bottom: 224, left: 4 }, tip, view).left).toBe(16);
  });

  it('waits a moment on hover', () => {
    expect(HOVER_INTENT_MS).toBe(250);
  });
});
