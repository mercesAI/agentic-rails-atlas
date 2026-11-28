/**
 * Folded detail on hub pages (the notes of orbit cards, empty seats): a link to anything inside a closed
 * disclosure opens it first, without the open transition, then lands the target below the header; printing opens
 * every fold and closes the ones it opened afterwards. Browser-only; the page calls initFolds on each page load.
 */
let selector = '';
let opened: HTMLDetailsElement[] = [];
let bound = false;

function targetOf(hash: string): HTMLElement | null {
  if (!hash || hash === '#') return null;
  try {
    return document.getElementById(decodeURIComponent(hash.slice(1)));
  } catch {
    return null;
  }
}

/** Opens the closed fold that holds the hash target, if any; true when it did. */
function reveal(hash: string): boolean {
  const target = targetOf(hash);
  const fold = target?.parentElement?.closest<HTMLDetailsElement>(selector);
  if (!target || !fold || fold.open) return false;
  fold.setAttribute('data-instant', '');
  fold.open = true;
  requestAnimationFrame(() => {
    target.scrollIntoView({ block: 'start' });
    fold.removeAttribute('data-instant');
  });
  return true;
}

function onPrint(): void {
  opened = [...document.querySelectorAll<HTMLDetailsElement>(selector)].filter((d) => !d.open);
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
  selector = sel;
  reveal(location.hash);
  if (bound) return;
  bound = true;
  window.addEventListener('hashchange', () => reveal(location.hash));
  window.addEventListener('beforeprint', onPrint);
  window.addEventListener('afterprint', afterPrint);
}
