/**
 * "Skip the matrix" and the other in-page skip links on the tool pages (a.cc-skip): they show on keyboard focus
 * and move focus past a large region. The client router handles same-page hash links itself and leaves focus
 * where it was, so the link moves focus to its target (which gets tabindex -1 when it is not focusable).
 */
import { fragmentId } from '../../../lib/url-fragment';

export function initSkipLinks(root: ParentNode = document): void {
  for (const link of root.querySelectorAll<HTMLAnchorElement>('a.cc-skip')) {
    if (link.dataset.bound) continue;
    link.dataset.bound = '1';
    link.addEventListener('click', (e) => {
      const id = fragmentId(link.hash);
      const target = id ? document.getElementById(id) : null;
      if (!target) return;
      e.preventDefault();
      if (!target.matches('a[href], button, input, select, textarea, summary, [tabindex]')) target.tabIndex = -1;
      target.focus();
    });
  }
}
