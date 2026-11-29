/**
 * The scenario page's rail (from 1100 px, beside the body): its contents list marks the section being read, the last
 * one whose heading has passed a line a third of the way down the screen. The page imports this module (the
 * underscore keeps it out of the routes); without it the list is a plain list of links.
 */
import { fragmentId } from '../../lib/url-fragment';

/** Index of the last target whose top is above `line`, or -1. Targets are in document order. */
export function currentIndex(tops: number[], line: number): number {
  let at = -1;
  tops.forEach((top, i) => {
    if (top <= line) at = i;
  });
  return at;
}

export function initScenarioRail(): void {
  const rail = document.querySelector<HTMLElement>('[data-scn-rail]');
  if (!rail || rail.dataset.bound !== undefined) return;
  rail.dataset.bound = '';
  const links = [...rail.querySelectorAll<HTMLAnchorElement>('.scn-rail__toc a[href^="#"]')];
  const pairs = links
    .map((a) => ({ a, target: document.getElementById(fragmentId(a.hash)) }))
    .filter((p): p is { a: HTMLAnchorElement; target: HTMLElement } => p.target !== null);
  let raf = 0;
  const mark = () => {
    raf = 0;
    // The rail is not shown below 1100 px: nothing to mark.
    if (rail.offsetParent === null) return;
    const at = currentIndex(
      pairs.map((p) => p.target.getBoundingClientRect().top),
      window.innerHeight / 3,
    );
    pairs.forEach((p, i) => {
      if (i === at) p.a.setAttribute('aria-current', 'location');
      else p.a.removeAttribute('aria-current');
    });
  };
  const schedule = () => {
    if (!raf) raf = requestAnimationFrame(mark);
  };
  const stop = new AbortController();
  window.addEventListener('scroll', schedule, { passive: true, signal: stop.signal });
  window.addEventListener('resize', schedule, { passive: true, signal: stop.signal });
  document.addEventListener('astro:before-swap', () => stop.abort(), { once: true });
  schedule();
}
