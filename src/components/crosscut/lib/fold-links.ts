/**
 * Folded parts of the tool pages (the closed logs on /methodology/, the dimension groups of "Pick two" and the radar
 * values table on /compare/): a link to something inside a fold opens it, a link to a heading opens the fold that
 * heading names (data-opens), "Expand all" opens every log, and printing shows every fold open (closed logs and any
 * fold marked data-print-open), then closes again the ones the reader had closed.
 */
import { fragmentId } from '../../../lib/url-fragment';

/**
 * Opens a fold without its height transition (data-instant, ui.css), so a jump lands where the page will stay. A
 * fold the browser has just opened for the address is still growing from zero: it is set to its full height too.
 */
function openNow(d: HTMLDetailsElement): void {
  d.setAttribute('data-instant', '');
  d.open = true;
  requestAnimationFrame(() => requestAnimationFrame(() => d.removeAttribute('data-instant')));
}

/** Opens the folds the fragment points into; returns the target when it sits in a fold or names one. */
function openFor(hash: string): HTMLElement | null {
  // A malformed fragment (#50%) comes back as typed (lib/url-fragment.ts), names no element, and the page keeps working.
  const id = fragmentId(hash);
  if (!id) return null;
  const target = document.getElementById(id);
  if (!target) return null;
  const opens = target.dataset.opens ? document.getElementById(target.dataset.opens) : null;
  if (opens instanceof HTMLDetailsElement) openNow(opens);
  const folds: HTMLDetailsElement[] = [];
  for (let d = target.closest('details'); d; d = d.parentElement?.closest('details') ?? null) folds.push(d);
  for (const d of folds) openNow(d);
  return opens instanceof HTMLDetailsElement || folds.length > 0 ? target : null;
}

/**
 * An address that points into a fold or at a heading that names one (a fresh load, a page reached through the
 * router, a hash change): open the fold, then put the target where the jump lands with the fold open. The browser
 * may have opened the fold itself without scrolling (a hash change to a row in a closed group), so the target is
 * brought into place either way; where the browser did land it, this lands it in the same place.
 */
function openFromAddress(): void {
  const target = openFor(location.hash);
  if (!target) return;
  target.scrollIntoView({ block: 'start', behavior: 'instant' });
  // A hash change scrolls after its event, to where the target was while its fold was closed: land it once more.
  requestAnimationFrame(() => target.scrollIntoView({ block: 'start', behavior: 'instant' }));
}

const PRINT_FOLDS = 'details.cc-log:not([open]), details[data-print-open]:not([open])';
let printing: HTMLDetailsElement[] = [];
let bound = false;

export function initFoldLinks(): void {
  openFromAddress();
  if (bound) return;
  bound = true;
  window.addEventListener('hashchange', openFromAddress);
  document.addEventListener('click', (e) => {
    const link = (e.target as Element | null)?.closest<HTMLAnchorElement>('a[href^="#"]');
    if (link) openFor(link.hash);
    const all = (e.target as Element | null)?.closest<HTMLButtonElement>('[data-expand]');
    if (all) {
      const scope = document.getElementById(all.dataset.expand ?? '') ?? document;
      const closed = [...scope.querySelectorAll<HTMLDetailsElement>('details.cc-log:not([open])')];
      const open = closed.length > 0;
      for (const d of scope.querySelectorAll<HTMLDetailsElement>('details.cc-log')) d.open = open;
      all.textContent = open ? 'Close all' : 'Expand all';
      all.setAttribute('aria-pressed', String(open));
    }
  });
  window.addEventListener('beforeprint', () => {
    printing = [...document.querySelectorAll<HTMLDetailsElement>(PRINT_FOLDS)];
    for (const d of printing) d.open = true;
  });
  window.addEventListener('afterprint', () => {
    for (const d of printing) d.open = false;
    printing = [];
  });
}
