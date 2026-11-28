/**
 * Focus after a client-side navigation. The ClientRouter swaps the page but leaves focus on the body, so a keyboard
 * or screen-reader user would start again at the top of the document. After each router navigation (never on the
 * first load) focus moves to the element the URL fragment names, or else to <main>, without scrolling: the router
 * has already placed the page. A container focused this way shows no ring (it is a starting point, not a control).
 */
import { fragmentId } from '../url-fragment';

const FOCUSABLE = 'a[href], button, input, select, textarea, summary, [tabindex]';

export function focusAfterNavigation(): void {
  const id = fragmentId(location.hash);
  const target = id ? document.getElementById(id) : null;
  const el = target ?? document.getElementById('main');
  if (!el) return;
  if (el !== document.getElementById('main') && !el.matches(FOCUSABLE)) {
    el.setAttribute('tabindex', '-1');
    el.setAttribute('data-route-focus', '');
  }
  el.focus({ preventScroll: true });
}
