/**
 * Scroll direction for page chrome that shows only while the reader scrolls back up, so it never sits over the text
 * being read: the back-to-top button (back-to-top.ts) and the reading-mode dock at the end of section B
 * (components/protocol/lib/mode-dock.ts). `onChange(true)` runs after UP_SHOW px of upward scrolling and
 * `onChange(false)` after DOWN_HIDE px downward; a change of direction starts a new run. The window's scroll position
 * is read once per frame from a passive listener. Returns a function that removes the listener.
 */

/** Upward scroll that shows the chrome, and downward scroll that hides it again (px). */
export const UP_SHOW = 48;
export const DOWN_HIDE = 12;

/** The next run length after a scroll of `d` px: it grows while the direction holds and restarts when it turns. */
export function nextRun(run: number, d: number): number {
  return Math.sign(d) === Math.sign(run) ? run + d : d;
}

export function watchScrollDirection(onChange: (up: boolean) => void): () => void {
  let lastY = window.scrollY;
  let run = 0;
  let frame = 0;
  const onScroll = () => {
    if (frame) return;
    frame = window.requestAnimationFrame(() => {
      frame = 0;
      const y = window.scrollY;
      const d = y - lastY;
      lastY = y;
      if (!d) return;
      run = nextRun(run, d);
      if (run <= -UP_SHOW) onChange(true);
      else if (run >= DOWN_HIDE) onChange(false);
    });
  };
  window.addEventListener('scroll', onScroll, { passive: true });
  return () => {
    window.removeEventListener('scroll', onScroll);
    if (frame) window.cancelAnimationFrame(frame);
  };
}
