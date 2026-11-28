/**
 * Kind filters of the section M timeline (Timeline.astro): one row of toggle chips (button[aria-pressed]) with counts
 * from the build. Picking a kind shows only its events; the year and month headings then say how many of theirs are
 * shown, and blocks left empty step aside. "All" shows everything again, and so does following a link to an event
 * that the filter hides. The polite status line says what is shown. The chips are not shown without scripting (CSS,
 * from the root's js class, so they hold their place from the first paint), and
 * print always shows every event (protocol-lists.css hides filtered events on screens only).
 * Safe to call on every astro:page-load; returns a cleanup function.
 */
import { fragmentId } from '../../../lib/url-fragment';

const OUT = 'data-tl-out';

const events = (n: number) => `${n} ${n === 1 ? 'event' : 'events'}`;

export function initTimelineFilter(doc: Document = document): () => void {
  const root = doc.querySelector<HTMLElement>('[data-timeline]');
  const bar = root?.querySelector<HTMLElement>('[data-tl-filters]');
  if (!root || !bar) return () => {};
  const view = doc.defaultView ?? window;
  const chips = Array.from(bar.querySelectorAll<HTMLButtonElement>('[data-tl-kind]'));
  const items = Array.from(root.querySelectorAll<HTMLElement>('.timeline__item'));
  const blocks = Array.from(root.querySelectorAll<HTMLElement>('[data-tl-block]'));
  const status = root.querySelector<HTMLElement>('[data-tl-status]');
  let current = '';

  const apply = (kind: string, announce = true) => {
    current = kind;
    for (const chip of chips) chip.setAttribute('aria-pressed', String((chip.dataset.tlKind ?? '') === kind));
    for (const li of items) li.toggleAttribute(OUT, kind !== '' && li.dataset.kind !== kind);
    for (const block of blocks) {
      const inBlock = Array.from(block.querySelectorAll<HTMLElement>('.timeline__item'));
      const shown = inBlock.filter((li) => !li.hasAttribute(OUT)).length;
      block.toggleAttribute(OUT, shown === 0);
      const counter = block.querySelector<HTMLElement>(':scope > :is(h3, h4) [data-tl-count]');
      if (counter) {
        const total = Number(counter.dataset.tlCount) || inBlock.length;
        counter.textContent = kind ? `${shown} of ${events(total)}` : events(total);
      }
    }
    if (status && announce) {
      const shown = items.filter((li) => !li.hasAttribute(OUT)).length;
      const label = chips.find((c) => (c.dataset.tlKind ?? '') === kind)?.firstChild?.textContent?.trim() ?? '';
      status.textContent = kind ? `Showing ${shown} of ${events(items.length)}: ${label}.` : `Showing all ${events(items.length)}.`;
    }
  };

  const onChip = (e: MouseEvent) => {
    const chip = (e.target as Element | null)?.closest<HTMLButtonElement>('[data-tl-kind]');
    if (!chip || !bar.contains(chip)) return;
    const kind = chip.dataset.tlKind ?? '';
    // A second press on the shown kind goes back to all events.
    apply(kind === current ? '' : kind);
  };
  bar.addEventListener('click', onChip);

  // A link to an event the filter hides (the "Latest" link, a deep link) shows every event first.
  const reveal = (hash: string) => {
    if (!current || !hash.startsWith('#m-ev-')) return;
    const target = doc.getElementById(fragmentId(hash));
    if (target?.hasAttribute(OUT)) apply('');
  };
  const onLink = (e: MouseEvent) => {
    const a = (e.target as Element | null)?.closest?.<HTMLAnchorElement>('a[href^="#m-ev-"]');
    if (a) reveal(a.hash);
  };
  const onHash = () => reveal(view.location.hash);
  view.addEventListener('click', onLink, true);
  view.addEventListener('hashchange', onHash);

  return () => {
    bar.removeEventListener('click', onChip);
    view.removeEventListener('click', onLink, true);
    view.removeEventListener('hashchange', onHash);
    apply('', false);
  };
}
