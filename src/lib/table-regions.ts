/**
 * Table scroll regions (`.table-wrap[role="region"]`, from lib/rehype-table-wrap.ts and the table components) are a
 * tab stop only while their table is wider than the box, so keyboard users can scroll it then, and a table that fits
 * costs no extra Tab press. The server renders every region as a tab stop (for readers without scripting); a
 * ResizeObserver keeps the choice right as the window, the reading mode or an opening disclosure changes the width.
 * A link or control that takes keyboard focus inside a region that scrolls sideways comes whole into its view, clear
 * of a sticky first column (the region's scroll-padding, or its row's sticky first cell): Chrome scrolls a focused
 * element sideways only when less than about 32 px of it shows, so a cell could take focus cut at the edge or under
 * the column. The same reveal covers the tool pages' scrolling frames (`.cc-frame[role="region"]`: the stack map, the
 * control points), which manage their own tab stop.
 * Runs on every page load (Base.astro).
 */
let observer: ResizeObserver | null = null;
let revealing = false;

/** Scrolling regions whose focused content is revealed clear of their edges and sticky first column. */
const REVEAL_REGIONS = '.table-wrap[role="region"], .cc-frame[role="region"]';

/** True when a region's content is wider than its box (a hidden region, 0 by 0, never is). */
export function overflows(box: { scrollWidth: number; clientWidth: number }): boolean {
  return box.scrollWidth > box.clientWidth + 1;
}

/**
 * How far a region must scroll sideways (positive: forward) so a box spanning `left` to `right` shows whole between
 * `start` and `end` of its view. A box wider than the view lines up with its start. 0 when it already shows whole.
 */
export function revealDelta(box: { left: number; right: number }, view: { start: number; end: number }): number {
  if (box.left < view.start) return box.left - view.start;
  if (box.right > view.end) return Math.min(box.right - view.end, box.left - view.start);
  return 0;
}

function revealFocus(e: FocusEvent): void {
  const t = e.target;
  if (!(t instanceof HTMLElement)) return;
  const wrap = t.closest<HTMLElement>(REVEAL_REGIONS);
  if (!wrap || wrap === t || !overflows(wrap)) return;
  // Keyboard focus only: a pointer press must not move the link out from under the pointer before the click lands.
  if (!t.matches(':focus-visible')) return;
  // A sticky cell never moves with the scroll; the browser brings its row back to the start by itself.
  const cell = t.closest<HTMLTableCellElement>('td, th');
  if (cell && getComputedStyle(cell).position === 'sticky') return;
  const style = getComputedStyle(wrap);
  const frame = wrap.getBoundingClientRect();
  let start = frame.left + wrap.clientLeft + (parseFloat(style.scrollPaddingLeft) || 0);
  // The view starts past the row's sticky first cell too, where the region's scroll-padding does not name it.
  const lead = cell?.parentElement instanceof HTMLTableRowElement ? cell.parentElement.cells[0] : undefined;
  if (lead && lead !== cell && getComputedStyle(lead).position === 'sticky') start = Math.max(start, lead.getBoundingClientRect().right);
  const end = frame.left + wrap.clientLeft + wrap.clientWidth - (parseFloat(style.scrollPaddingRight) || 0);
  const box = t.getBoundingClientRect();
  const delta = revealDelta({ left: box.left, right: box.right }, { start, end });
  if (Math.abs(delta) >= 1) wrap.scrollLeft += delta;
}

function update(wrap: HTMLElement): void {
  if (overflows(wrap)) wrap.setAttribute('tabindex', '0');
  else if (wrap.getAttribute('tabindex') === '0' && !wrap.contains(document.activeElement)) wrap.removeAttribute('tabindex');
}

export function initTableRegions(root: ParentNode = document): void {
  observer?.disconnect();
  // Capture phase: the region scrolls before any other focus listener (the glossary tooltip) measures the element.
  if (!revealing && typeof document !== 'undefined') {
    revealing = true;
    document.addEventListener('focusin', revealFocus, true);
  }
  const regions = Array.from(root.querySelectorAll<HTMLElement>('.table-wrap[role="region"]'));
  if (!regions.length) return;
  if (typeof ResizeObserver === 'undefined') return;
  observer = new ResizeObserver((entries) => {
    for (const e of entries) {
      const wrap = (e.target as HTMLElement).closest<HTMLElement>('.table-wrap[role="region"]');
      if (wrap) update(wrap);
    }
  });
  for (const wrap of regions) {
    update(wrap);
    observer.observe(wrap);
    const table = wrap.querySelector('table');
    if (table) observer.observe(table);
  }
}
