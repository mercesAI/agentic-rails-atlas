/**
 * One staggered reveal for content below the first screen.
 *
 * Hook: mark an element with `data-reveal`. When it first scrolls into view it gets `data-in="scroll"` (set
 * once, never removed) and the stylesheet (styles/ui.css) fades it in with an 8 px rise; elements that enter
 * together follow each other 40 ms apart. Elements already on screen when the page loads get `data-in="load"`
 * and do not move. Content is never hidden without this script: the hidden start state applies only under
 * `html.reveal-ready`, which this script sets after it has marked what is on screen. Under reduced motion,
 * and in print, nothing is hidden and nothing moves.
 */

const STAGGER_MS = 40;
/** At most this many steps of delay, so a long batch never keeps content waiting. */
const MAX_STEPS = 8;

let observer: IntersectionObserver | null = null;

function onEnter(entries: IntersectionObserverEntry[]): void {
  let step = 0;
  for (const e of entries) {
    if (!e.isIntersecting) continue;
    const el = e.target as HTMLElement;
    el.style.setProperty('--reveal-delay', `${Math.min(step, MAX_STEPS) * STAGGER_MS}ms`);
    el.setAttribute('data-in', 'scroll');
    observer?.unobserve(el);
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
  // Whatever is on screen (or above it) already stays as it is.
  const fold = window.innerHeight;
  const later = items.filter((el) => {
    if (el.getBoundingClientRect().top < fold) {
      el.setAttribute('data-in', 'load');
      return false;
    }
    return true;
  });
  document.documentElement.classList.add('reveal-ready');
  if (later.length === 0) return;
  const io = new IntersectionObserver(onEnter, { rootMargin: '0px 0px -8% 0px', threshold: 0.01 });
  observer = io;
  later.forEach((el) => io.observe(el));
}
