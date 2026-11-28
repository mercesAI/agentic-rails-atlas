/**
 * Folded parts of the protocol page (the older changes in A, the persona details in E, the papers after the first
 * few of a group in G and each paper's details): a fold never hides a link target or a printed page.
 * - A link to an id inside a closed <details> (a deep link such as #pub-..., a click on an in-page link, a hash
 *   change) opens that disclosure and every closed one around it before the browser scrolls. When the target itself
 *   holds a fold marked data-open-on-target (a paper's details), that one opens too.
 * - Printing opens every closed disclosure marked data-print-open and closes them again afterwards (protocol-lists.css
 *   and protocol-reading.css also show their content in print where the browser can style it).
 * Safe to call on every astro:page-load; returns a cleanup function.
 */

/**
 * Opens a disclosure at once: without its height transition (data-instant, ui.css), so the page has its full height
 * in the frame that jumps to the target and nothing below the landing moves a frame later.
 */
function openNow(d: HTMLDetailsElement): void {
  d.setAttribute('data-instant', '');
  d.open = true;
  const view = d.ownerDocument.defaultView ?? window;
  view.requestAnimationFrame(() => view.requestAnimationFrame(() => d.removeAttribute('data-instant')));
}

/** Opens every closed <details> around `target` (and its own data-open-on-target fold); true when one opened. */
export function revealTarget(target: Element): boolean {
  let opened = false;
  for (let d = target.closest('details'); d; d = d.parentElement?.closest('details') ?? null) {
    // A target in the summary of a closed disclosure is on screen already; only the ones around it must open.
    const inSummary = target.closest('summary')?.parentElement === d;
    if (!d.open && !inSummary) {
      openNow(d);
      opened = true;
    }
  }
  const own = target.querySelector<HTMLDetailsElement>(':scope > details[data-open-on-target]');
  if (own && !own.open) {
    openNow(own);
    opened = true;
  }
  return opened;
}

function targetOf(hash: string, doc: Document): HTMLElement | null {
  if (!hash || hash === '#') return null;
  try {
    return doc.getElementById(decodeURIComponent(hash.slice(1)));
  } catch {
    return null;
  }
}

export function initFolds(doc: Document = document): () => void {
  const view = doc.defaultView ?? window;
  const cleanups: (() => void)[] = [];

  // A deep link: open the folds around the target, then put it where the jump would have.
  const fromHash = () => {
    const t = targetOf(view.location.hash, doc);
    if (t && revealTarget(t)) t.scrollIntoView({ block: 'start', behavior: 'instant' });
  };
  fromHash();
  view.addEventListener('hashchange', fromHash);
  cleanups.push(() => view.removeEventListener('hashchange', fromHash));

  // An in-page link: open first, so the page script measures, and the browser scrolls to, a target that is shown.
  // A capture listener on the window runs before the page script's capture listener on the document.
  const onClick = (e: MouseEvent) => {
    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const a = (e.target as Element | null)?.closest?.<HTMLAnchorElement>('a[href^="#"]');
    if (!a) return;
    const t = targetOf(a.hash, doc);
    if (t) revealTarget(t);
  };
  view.addEventListener('click', onClick, true);
  cleanups.push(() => view.removeEventListener('click', onClick, true));

  // Print: every fold opens for the printout and closes again after it.
  const openedForPrint: HTMLDetailsElement[] = [];
  const beforePrint = () => {
    for (const d of doc.querySelectorAll<HTMLDetailsElement>('details[data-print-open]:not([open])')) {
      d.open = true;
      openedForPrint.push(d);
    }
  };
  const afterPrint = () => {
    for (const d of openedForPrint.splice(0)) d.open = false;
  };
  view.addEventListener('beforeprint', beforePrint);
  view.addEventListener('afterprint', afterPrint);
  cleanups.push(() => {
    view.removeEventListener('beforeprint', beforePrint);
    view.removeEventListener('afterprint', afterPrint);
    afterPrint();
  });

  return () => cleanups.forEach((fn) => fn());
}
