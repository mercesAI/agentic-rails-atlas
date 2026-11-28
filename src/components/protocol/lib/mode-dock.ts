/**
 * The docked link at the end of section B (SectionB.astro): it sticks to the bottom of the screen while the
 * explanation is in view, so the reading-mode switch is one click away anywhere in a long section B. It is not a
 * second switch (the page keeps one radiogroup): it leads to the reading bar and puts the keyboard focus on the
 * selected mode, where the arrow keys change it. While the bar itself is on screen the dock steps aside.
 *
 * It never sits over the text being read: the stylesheet shows it only while the reader scrolls back up (`data-up`,
 * lib/client/scroll-direction.ts), once it rests at its own place at the end of the section (`data-rest`, from the
 * `[data-mode-dock-end]` mark after it) or while it has the keyboard focus. While the keyboard focus moves through
 * the explanation (`data-focus-in`) it stays hidden, so it never covers the focused link.
 * Safe to call on every astro:page-load; returns a cleanup function.
 */
import { watchScrollDirection } from '../../../lib/client/scroll-direction';

export function initModeDock(doc: Document = document): () => void {
  const dock = doc.querySelector<HTMLElement>('[data-mode-dock]');
  const bar = doc.getElementById('reading-bar');
  if (!dock || !bar) return () => {};
  const cleanups: (() => void)[] = [];
  if (typeof IntersectionObserver !== 'undefined') {
    // The fixed header covers the top of the screen: the bar counts as shown only below it.
    const rootStyle = getComputedStyle(doc.documentElement);
    const header = (parseFloat(rootStyle.getPropertyValue('--header-h')) || 4) * (parseFloat(rootStyle.fontSize) || 16);
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) dock.toggleAttribute('data-bar-shown', e.isIntersecting);
      },
      { rootMargin: `-${Math.round(header)}px 0px 0px 0px` },
    );
    io.observe(bar);
    cleanups.push(() => io.disconnect());
    const end = doc.querySelector('[data-mode-dock-end]');
    if (end) {
      const rest = new IntersectionObserver((entries) => {
        for (const e of entries) dock.toggleAttribute('data-rest', e.isIntersecting);
      });
      rest.observe(end);
      cleanups.push(() => rest.disconnect());
    }
  }
  cleanups.push(watchScrollDirection((up) => dock.toggleAttribute('data-up', up)));
  // Keyboard focus only: a link clicked with the mouse does not keep the dock away once the reader scrolls back up.
  const body = dock.parentElement?.querySelector<HTMLElement>('.protocol-body');
  const onFocusIn = (e: FocusEvent) => {
    const t = e.target as Element | null;
    dock.toggleAttribute('data-focus-in', Boolean(body && t && body.contains(t) && t.matches(':focus-visible')));
  };
  const onFocusOut = (e: FocusEvent) => {
    const next = e.relatedTarget as Node | null;
    if (!next || !body?.contains(next)) dock.removeAttribute('data-focus-in');
  };
  doc.addEventListener('focusin', onFocusIn);
  body?.addEventListener('focusout', onFocusOut);
  cleanups.push(() => {
    doc.removeEventListener('focusin', onFocusIn);
    body?.removeEventListener('focusout', onFocusOut);
    dock.removeAttribute('data-focus-in');
  });
  let focusTimer = 0;
  const onClick = (e: MouseEvent) => {
    if (!(e.target as Element | null)?.closest?.('a')) return;
    // After the page script's jump: the selected mode takes the focus without another scroll.
    window.clearTimeout(focusTimer);
    focusTimer = window.setTimeout(() => {
      bar.querySelector<HTMLElement>('[role="radio"][aria-checked="true"]')?.focus({ preventScroll: true });
    }, 80);
  };
  dock.addEventListener('click', onClick);
  cleanups.push(() => {
    dock.removeEventListener('click', onClick);
    window.clearTimeout(focusTimer);
  });
  return () => cleanups.forEach((fn) => fn());
}
