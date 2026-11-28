/**
 * Heading links that copy their address. A heading whose text is wrapped in a link to itself
 * (`<h3 id="x"><a href="#x">…</a></h3>`, as rehype-autolink-headings writes it in the built page), or to the section
 * it labels (a protocol section heading: `<section id="a-tldr" aria-labelledby="a-tldr-h">` with
 * `<h2 id="a-tldr-h"><a href="#a-tldr">`), keeps its jump, and a click on it also copies the page address with that
 * fragment and says so in #copy-link-live.
 * Nothing is inserted into the page: no button, no extra tab stop, and no heading changes size after load.
 * Headings inside a `[data-no-copy-link]` container (rails, card grids, islands) only jump.
 * Base.astro runs initCopyLinks on every page load.
 */

/** How long a heading link shows its copied state. */
export const COPIED_MS = 1600;

/** The live region is rendered statically in Base.astro (a region created at announcement time is often not read out); this is the fallback. */
function liveRegion(): HTMLElement {
  let live = document.getElementById('copy-link-live');
  if (!live) {
    live = document.createElement('div');
    live.id = 'copy-link-live';
    live.className = 'sr-only';
    live.setAttribute('aria-live', 'polite');
    document.body.append(live);
  }
  return live;
}

let announceTimer = 0;
function announce(text: string): void {
  const live = liveRegion();
  // Cleared first, so the same message twice in a row is read out again.
  live.textContent = '';
  window.clearTimeout(announceTimer);
  announceTimer = window.setTimeout(() => {
    live.textContent = text;
  }, 60);
}

async function copy(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

/**
 * The heading a link names when it is that heading's own anchor: the link is the heading's only element child, its
 * href is the heading's id or the id of the element the heading labels (aria-labelledby), and the heading sits in
 * <main> outside any `[data-no-copy-link]` container.
 */
export function headingOfAnchor(a: Element | null): HTMLElement | null {
  if (a?.tagName !== 'A') return null;
  const h = a.parentElement;
  if (!h || !/^H[2-4]$/.test(h.tagName) || !h.id) return null;
  if (h.firstElementChild !== a || h.childElementCount !== 1) return null;
  const href = a.getAttribute('href') ?? '';
  const labelled = h.closest(`[aria-labelledby="${CSS.escape(h.id)}"]`);
  if (href !== `#${h.id}` && !(labelled?.id && href === `#${labelled.id}`)) return null;
  if (!h.closest('main') || h.closest('[data-no-copy-link]')) return null;
  return h;
}

const timers = new WeakMap<HTMLElement, number>();
let bound = false;

export function initCopyLinks(): void {
  liveRegion();
  if (bound) return;
  bound = true;
  document.addEventListener('click', (e) => {
    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const a = (e.target as Element | null)?.closest?.('a');
    const h = headingOfAnchor(a ?? null);
    if (!a || !h) return;
    // The jump itself goes ahead (the router or the browser moves to the heading and updates the address).
    const url = `${location.origin}${location.pathname}${a.getAttribute('href')}`;
    void copy(url).then((ok) => {
      window.clearTimeout(timers.get(a));
      // The heading carries the state too, so a protocol section heading can confirm it in its coordinates row.
      a.setAttribute('data-copied', '');
      h.setAttribute('data-copied', '');
      timers.set(
        a,
        window.setTimeout(() => {
          a.removeAttribute('data-copied');
          h.removeAttribute('data-copied');
        }, COPIED_MS),
      );
      announce(ok ? 'Link to this section copied.' : 'Link to this section is in the address bar.');
    });
  });
}
