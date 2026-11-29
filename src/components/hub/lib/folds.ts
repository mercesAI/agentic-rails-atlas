/**
 * Folded detail on hub pages (the notes of orbit cards, a scenario's step table): a link to anything inside a closed
 * disclosure opens it first, without the open transition, then lands the target below the header; printing opens
 * every fold and closes the ones it opened afterwards. Browser-only; a page calls initFolds with the selector of its
 * folds on each page load. The selectors add up, so pages reached through the router keep each other's folds working.
 */
const selectors = new Set<string>();
let opened: HTMLDetailsElement[] = [];
let bound = false;

const folds = () => [...selectors].join(', ');

function targetOf(hash: string): HTMLElement | null {
  if (!hash || hash === '#') return null;
  try {
    return document.getElementById(decodeURIComponent(hash.slice(1)));
  } catch {
    return null;
  }
}

/**
 * Opens the fold that holds the hash target, if any, and lands the target; true when the target is in a fold. The
 * browser may have opened the fold itself for the address, still growing from zero and without scrolling to the
 * target, so the fold is set to its full height and the target landed either way.
 */
function reveal(hash: string): boolean {
  const target = targetOf(hash);
  const fold = selectors.size > 0 ? target?.parentElement?.closest<HTMLDetailsElement>(folds()) : null;
  if (!target || !fold) return false;
  fold.setAttribute('data-instant', '');
  fold.open = true;
  requestAnimationFrame(() => {
    target.scrollIntoView({ block: 'start' });
    fold.removeAttribute('data-instant');
  });
  return true;
}

function onPrint(): void {
  if (selectors.size === 0) return;
  opened = [...document.querySelectorAll<HTMLDetailsElement>(folds())].filter((d) => !d.open);
  for (const d of opened) {
    d.setAttribute('data-instant', '');
    d.open = true;
  }
}

function afterPrint(): void {
  for (const d of opened) {
    d.open = false;
    d.removeAttribute('data-instant');
  }
  opened = [];
}

export function initFolds(sel: string): void {
  selectors.add(sel);
  reveal(location.hash);
  if (bound) return;
  bound = true;
  window.addEventListener('hashchange', () => reveal(location.hash));
  window.addEventListener('beforeprint', onPrint);
  window.addEventListener('afterprint', afterPrint);
}
