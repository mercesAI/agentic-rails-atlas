/**
 * Back to top: a fixed 44 px button that appears once the reader is more than one and a half screens down.
 *
 * Hook: Base.astro renders `<a data-back-to-top href="#main">` and a 1 px `[data-top-sentinel]` at the very
 * top of the page. An IntersectionObserver whose root reaches 150 % of a screen above the viewport watches
 * the sentinel: once it leaves that margin the button gets `data-shown` (the stylesheet fades it in). A click
 * scrolls to the top (instantly under reduced motion) and moves focus to <main>, so the next Tab starts at the
 * content. Without JavaScript the link stays hidden.
 *
 * At rest the button would sit over the text being read (or, on wide screens, over the right edge of wide blocks), so
 * the stylesheet shows it only while the reader scrolls back up: `data-up` is set after 48 px of upward scrolling and
 * cleared after 12 px downward (scroll-direction.ts). Protocol pages from 1024 px do without it: their sticky contents
 * list has a Top link. It never sits over the element that has keyboard focus: a Tab that scrolls the page up to the
 * next stop near the bottom corner, or lands there while the button shows, leaves it hidden.
 */
import { watchScrollDirection } from './scroll-direction';

let observer: IntersectionObserver | null = null;
let scrollBound = false;

/** Room around the button: hidden, it sits 8 px below its shown place (site.css), and the focus ring draws outside. */
const COVER_MARGIN = 8;

/** True when two boxes overlap once `b` is grown by `margin` on every side. */
export function overlaps(
  a: { left: number; top: number; right: number; bottom: number },
  b: { left: number; top: number; right: number; bottom: number },
  margin = 0,
): boolean {
  return a.right > b.left - margin && a.left < b.right + margin && a.bottom > b.top - margin && a.top < b.bottom + margin;
}

/** True when the button, shown, would cover the element that has keyboard focus. */
function coversFocus(btn: HTMLElement): boolean {
  const a = document.activeElement;
  if (!(a instanceof HTMLElement) || a === btn || a === document.body || !a.matches(':focus-visible')) return false;
  return overlaps(a.getBoundingClientRect(), btn.getBoundingClientRect(), COVER_MARGIN);
}

const button = () => document.querySelector<HTMLElement>('[data-back-to-top]');

function bindScrollDirection(): void {
  if (scrollBound) return;
  scrollBound = true;
  // Bound once for the life of the document: the button is looked up on each change (the router swaps the page).
  watchScrollDirection((up) => {
    const btn = button();
    btn?.toggleAttribute('data-up', up && !coversFocus(btn));
  });
  // Focus that lands under the button while it shows hides it (two frames: after the browser scrolls the stop in).
  document.addEventListener('focusin', () => {
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        const btn = button();
        if (btn?.hasAttribute('data-up') && coversFocus(btn)) btn.removeAttribute('data-up');
      }),
    );
  });
}

export function initBackToTop(): void {
  const btn = document.querySelector<HTMLAnchorElement>('[data-back-to-top]');
  const sentinel = document.querySelector<HTMLElement>('[data-top-sentinel]');
  observer?.disconnect();
  observer = null;
  if (!btn || !sentinel || !('IntersectionObserver' in window)) return;
  observer = new IntersectionObserver(([entry]) => {
    if (entry) btn.toggleAttribute('data-shown', !entry.isIntersecting);
  }, { rootMargin: '150% 0px 0px 0px' });
  observer.observe(sentinel);
  bindScrollDirection();
  if (btn.dataset.bound) return;
  btn.dataset.bound = 'true';
  btn.addEventListener('click', (e) => {
    e.preventDefault();
    const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    window.scrollTo({ top: 0, behavior: calm ? 'auto' : 'smooth' });
    document.getElementById('main')?.focus({ preventScroll: true });
  });
}
