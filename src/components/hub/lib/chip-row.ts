/**
 * Chip rows that scroll sideways: the lane chips of what's new and the timeline's filter rows, which keep one line on
 * phones (timeline.css). The browser scrolls a focused element into view only when no part of it shows, so Tab could
 * leave a chip half under the row's edge fade, or just past the edge with its focus ring off screen. This keeps the chip
 * that has keyboard focus whole inside the clear band that the row's scroll-padding-inline sets.
 */

/** The parts of an element this module reads, so the logic runs against a stub in the unit tests. */
export interface RowLike {
  scrollWidth: number;
  clientWidth: number;
  contains(other: unknown): boolean;
}
export interface ChipLike {
  matches(selector: string): boolean;
  scrollIntoView(arg: ScrollIntoViewOptions): void;
}

/** True when the row is wider than its box and the target is a chip inside it that has keyboard focus. */
export function needsReveal(row: RowLike, target: unknown): target is ChipLike {
  if (!target || target === row || !row.contains(target)) return false;
  if (row.scrollWidth <= row.clientWidth + 1) return false;
  // A tap focuses a chip too: only keyboard focus scrolls the row, so a chip never slides from under a finger.
  return typeof (target as ChipLike).matches === 'function' && (target as ChipLike).matches(':focus-visible');
}

/** Scrolls the row, and the page only if it has to, so the focused chip shows whole. Instant, as all scrolling here. */
export function revealFocusedChip(row: RowLike, target: unknown): void {
  if (needsReveal(row, target)) target.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}
