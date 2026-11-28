/**
 * Back to top: a fixed 44 px button that appears once the reader is more than one and a half screens down.
 *
 * Hook: Base.astro renders `<a data-back-to-top href="#main">` and a 1 px `[data-top-sentinel]` at the very
 * top of the page. An IntersectionObserver whose root reaches 150 % of a screen above the viewport watches
 * the sentinel: once it leaves that margin the button gets `data-shown` (the stylesheet fades it in). A click
 * scrolls to the top (instantly under reduced motion) and moves focus to <main>, so the next Tab starts at the
 * content. Without JavaScript the link stays hidden.
 */

let observer: IntersectionObserver | null = null;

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
  if (btn.dataset.bound) return;
  btn.dataset.bound = 'true';
  btn.addEventListener('click', (e) => {
    e.preventDefault();
    const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    window.scrollTo({ top: 0, behavior: calm ? 'auto' : 'smooth' });
    document.getElementById('main')?.focus({ preventScroll: true });
  });
}
