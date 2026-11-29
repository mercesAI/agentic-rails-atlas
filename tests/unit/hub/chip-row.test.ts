import { describe, expect, it, vi } from 'vitest';
import { needsReveal, revealFocusedChip } from '../../../src/components/hub/lib/chip-row';

/** A row stub: `inside` lists the elements it contains. */
const row = (scrollWidth: number, clientWidth: number, inside: unknown[]) => ({ scrollWidth, clientWidth, contains: (o: unknown) => inside.includes(o) });
const chip = (focusVisible: boolean) => ({ matches: (s: string) => s === ':focus-visible' && focusVisible, scrollIntoView: vi.fn() });

describe('chip rows that scroll sideways', () => {
  it('scrolls a chip with keyboard focus into view, nearest on both axes', () => {
    const c = chip(true);
    revealFocusedChip(row(1375, 390, [c]), c);
    expect(c.scrollIntoView).toHaveBeenCalledWith({ block: 'nearest', inline: 'nearest' });
  });

  it('leaves a row alone when it fits, when focus came from a tap, or when the target is outside it', () => {
    const c = chip(true);
    expect(needsReveal(row(390, 390, [c]), c)).toBe(false);
    expect(needsReveal(row(1375, 390, [c]), chip(false))).toBe(false);
    expect(needsReveal(row(1375, 390, []), c)).toBe(false);
    expect(needsReveal(row(1375, 390, [c]), null)).toBe(false);
    const tapped = chip(false);
    revealFocusedChip(row(1375, 390, [tapped]), tapped);
    expect(tapped.scrollIntoView).not.toHaveBeenCalled();
  });
});
