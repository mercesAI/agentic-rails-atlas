/**
 * Table scroll regions (`.table-wrap[role="region"]`, from lib/rehype-table-wrap.ts and the table components) are a
 * tab stop only while their table is wider than the box, so keyboard users can scroll it then, and a table that fits
 * costs no extra Tab press. The server renders every region as a tab stop (for readers without scripting); a
 * ResizeObserver keeps the choice right as the window, the reading mode or an opening disclosure changes the width.
 * Runs on every page load (lib/client/copy-link.ts calls it with the other heading and table enhancements).
 */
let observer: ResizeObserver | null = null;

/** True when a region's content is wider than its box (a hidden region, 0 by 0, never is). */
export function overflows(box: { scrollWidth: number; clientWidth: number }): boolean {
  return box.scrollWidth > box.clientWidth + 1;
}

function update(wrap: HTMLElement): void {
  if (overflows(wrap)) wrap.setAttribute('tabindex', '0');
  else if (wrap.getAttribute('tabindex') === '0' && !wrap.contains(document.activeElement)) wrap.removeAttribute('tabindex');
}

export function initTableRegions(root: ParentNode = document): void {
  observer?.disconnect();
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
