/**
 * Folded logs (the closed disclosures on /methodology/): a link to something inside one opens it, a link to a
 * section heading opens the log that heading names (data-opens), "Expand all" opens every log, and printing shows
 * every log open, then closes again the ones the reader had closed.
 */
import { fragmentId } from '../../../lib/url-fragment';

function openFor(hash: string): void {
  // A malformed fragment (#50%) comes back as typed (lib/url-fragment.ts), names no element, and the page keeps working.
  const id = fragmentId(hash);
  if (!id) return;
  const target = document.getElementById(id);
  if (!target) return;
  const opens = target.dataset.opens ? document.getElementById(target.dataset.opens) : null;
  if (opens instanceof HTMLDetailsElement) opens.open = true;
  for (let d = target.closest('details'); d; d = d.parentElement?.closest('details') ?? null) d.open = true;
}

let printing: HTMLDetailsElement[] = [];
let bound = false;

export function initFoldLinks(): void {
  openFor(location.hash);
  if (bound) return;
  bound = true;
  window.addEventListener('hashchange', () => openFor(location.hash));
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
    printing = [...document.querySelectorAll<HTMLDetailsElement>('details.cc-log:not([open])')];
    for (const d of printing) d.open = true;
  });
  window.addEventListener('afterprint', () => {
    for (const d of printing) d.open = false;
    printing = [];
  });
}
