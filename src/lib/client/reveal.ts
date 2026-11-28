/**
 * One staggered reveal for content below the first screen.
 *
 * Hook: mark an element with `data-reveal`. As it approaches the bottom of the viewport it gets
 * `data-in="scroll"` (set once, never removed) and the stylesheet (styles/ui.css) fades it in with an 8 px rise;
 * elements that arrive together follow each other 40 ms apart. Elements already on screen when the page loads,
 * or that land on screen at once (a jump to an anchor, a fast scroll), get `data-in="load"` and do not move.
 * Nothing is ever hidden at rest: the fade starts only once the element is detected, just below the fold, so
 * content stays visible without this script, to tests that read the page, and in print. Under reduced motion
 * nothing moves.
 */

const STAGGER_MS = 40;
/** At most this many steps of delay, so a long batch never keeps content waiting. */
const MAX_STEPS = 8;
/** Detection starts this far below the fold, so the fade runs while the element comes into view. */
const LOOKAHEAD = 0.2;

let observer: IntersectionObserver | null = null;

function onEnter(entries: IntersectionObserverEntry[]): void {
  let step = 0;
  const fold = window.innerHeight;
  for (const e of entries) {
    if (!e.isIntersecting) continue;
    const el = e.target as HTMLElement;
    observer?.unobserve(el);
    // Already well inside the viewport (a jump or a fast scroll): show it as it is, never blink it out.
    if (e.boundingClientRect.top < fold * 0.9) {
      el.setAttribute('data-in', 'load');
      continue;
    }
    el.style.setProperty('--reveal-delay', `${Math.min(step, MAX_STEPS) * STAGGER_MS}ms`);
    el.setAttribute('data-in', 'scroll');
    step += 1;
  }
}

export function initReveal(): void {
  observer?.disconnect();
  observer = null;
  const items = [...document.querySelectorAll<HTMLElement>('[data-reveal]:not([data-in])')];
  if (items.length === 0) return;
  const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (calm || !('IntersectionObserver' in window)) {
    items.forEach((el) => el.setAttribute('data-in', 'load'));
    return;
  }
  // Whatever is on screen, or within the lookahead band, already stays as it is.
  const limit = window.innerHeight * (1 + LOOKAHEAD);
  const later = items.filter((el) => {
    if (el.getBoundingClientRect().top < limit) {
      el.setAttribute('data-in', 'load');
      return false;
    }
    return true;
  });
  document.documentElement.classList.add('reveal-ready');
  if (later.length === 0) return;
  const io = new IntersectionObserver(onEnter, { rootMargin: `0px 0px ${LOOKAHEAD * 100}% 0px`, threshold: 0 });
  observer = io;
  later.forEach((el) => io.observe(el));
}
