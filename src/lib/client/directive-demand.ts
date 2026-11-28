/**
 * client:demand, an Astro client directive (registered in astro.config.mjs): the island hydrates on first use instead
 * of at load, so a page that never uses it loads no UI framework for it. The value names the use:
 * - "palette": the first `atlas:open-palette` event (the keyboard shortcuts, lib/client/keys.ts, and the search and
 *   help buttons, lib/client/nav.ts, send it).
 * - "citations": the first click on a citation marker ([data-cite]); a pointer over a marker, or focus on one, starts
 *   loading ahead of the click.
 * The event that started the load is replayed once the island marks that it listens (data-island-ready on an element
 * inside it), so the first press or click does what it says. An island that leaves the page (a client-side
 * navigation) before its first use drops its listeners at the next event.
 */
import type { ClientDirective } from 'astro';

const READY = '[data-island-ready]';
const MARKER = '[data-cite]';

/** Resolves once the island has marked itself ready (its listeners are attached). */
function whenReady(el: HTMLElement): Promise<void> {
  return new Promise((resolve) => {
    if (el.querySelector(READY)) return resolve();
    const mo = new MutationObserver(() => {
      if (!el.querySelector(READY)) return;
      mo.disconnect();
      resolve();
    });
    mo.observe(el, { subtree: true, childList: true, attributes: true, attributeFilter: ['data-island-ready'] });
  });
}

const demand: ClientDirective = (load, opts, el) => {
  let started: Promise<void> | null = null;
  const start = () =>
    (started ??= (async () => {
      const hydrate = await load();
      await hydrate();
      await whenReady(el);
    })());

  if (opts.value === 'palette') {
    const onOpen = (e: Event) => {
      document.removeEventListener('atlas:open-palette', onOpen);
      if (!el.isConnected || el.querySelector(READY)) return;
      const detail = (e as CustomEvent<unknown>).detail;
      void start().then(
        () => document.dispatchEvent(new CustomEvent('atlas:open-palette', { detail })),
        () => {
          // The code could not load (offline without a cached copy): the next request tries again.
          started = null;
          document.addEventListener('atlas:open-palette', onOpen);
        },
      );
    };
    document.addEventListener('atlas:open-palette', onOpen);
    return;
  }

  if (opts.value === 'citations') {
    const stop = () => {
      document.removeEventListener('click', onClick, true);
      document.removeEventListener('pointerover', warm);
      document.removeEventListener('focusin', warm);
    };
    // Capture phase, as the drawer's own listener: before the client router takes the marker's link to the list.
    const onClick = (e: MouseEvent) => {
      if (!el.isConnected || el.querySelector(READY)) return stop();
      if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const marker = (e.target as Element | null)?.closest?.<HTMLElement>(MARKER);
      if (!marker) return;
      e.preventDefault();
      stop();
      // Replayed once the drawer listens; if its code cannot load, the replayed click follows the marker's link to the
      // page's source list instead, as it would without scripting.
      const replay = () => marker.click();
      void start().then(replay, replay);
    };
    const warm = (e: Event) => {
      if (!el.isConnected) return stop();
      if ((e.target as Element | null)?.closest?.(MARKER)) void start().catch(() => undefined);
    };
    document.addEventListener('click', onClick, true);
    document.addEventListener('pointerover', warm, { passive: true });
    document.addEventListener('focusin', warm);
    return;
  }

  // Any other value: hydrate at once, as client:load would.
  void start();
};

export default demand;
