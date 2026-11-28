/**
 * The docked link at the end of section B (SectionB.astro): it sticks to the bottom of the screen while the
 * explanation is in view, so the reading-mode switch is one click away anywhere in a long section B. It is not a
 * second switch (the page keeps one radiogroup): it leads to the reading bar and puts the keyboard focus on the
 * selected mode, where the arrow keys change it. While the bar itself is on screen the dock steps aside.
 * Safe to call on every astro:page-load; returns a cleanup function.
 */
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
  }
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
