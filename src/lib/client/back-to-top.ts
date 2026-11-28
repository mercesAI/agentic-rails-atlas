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
 * cleared after 12 px downward. Protocol pages from 1024 px do without it: their sticky contents list has a Top link.
 */

let observer: IntersectionObserver | null = null;
let scrollBound = false;
/** Upward scroll that shows the button, and downward scroll that hides it again (px). */
const UP_SHOW = 48;
const DOWN_HIDE = 12;

function bindScrollDirection(): void {
  if (scrollBound) return;
  scrollBound = true;
  let lastY = window.scrollY;
  let run = 0;
  let frame = 0;
  window.addEventListener(
    'scroll',
    () => {
      if (frame) return;
      frame = window.requestAnimationFrame(() => {
        frame = 0;
        const y = window.scrollY;
        const d = y - lastY;
        lastY = y;
        if (!d) return;
        // A change of direction starts a new run.
        run = Math.sign(d) === Math.sign(run) ? run + d : d;
        const btn = document.querySelector<HTMLElement>('[data-back-to-top]');
        if (!btn) return;
        if (run <= -UP_SHOW) btn.setAttribute('data-up', '');
        else if (run >= DOWN_HIDE) btn.removeAttribute('data-up');
      });
    },
    { passive: true },
  );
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
