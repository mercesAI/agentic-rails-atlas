/**
 * What's new in the browser (the page imports this module; the underscore keeps it out of the routes):
 * - the lane chips (toggle buttons) show only the events of the pressed lanes, hide days left empty and keep the
 *   day counts, the "Show older" count and the status line in step;
 * - a link or an address that points into the folded older days opens them first;
 * - printing opens them too, since a closed disclosure does not print, and closes them again afterwards;
 * - on phones, where the chips keep one row that scrolls sideways, the chip that takes keyboard focus scrolls whole
 *   into view, clear of the row's edge fades.
 * Without the script every event shows and the chips stay hidden (CSS).
 */
import { revealFocusedChip } from '../../components/hub/lib/chip-row';
import { dayCount, filterStatus } from '../../components/hub/lib/whats-new';

const ROOT = '[data-wn]';

function setup(root: HTMLElement): void {
  const chips = [...root.querySelectorAll<HTMLButtonElement>('button[data-wn-lane]')];
  const items = [...root.querySelectorAll<HTMLElement>('li[data-lane]')];
  const groups = [...root.querySelectorAll<HTMLElement>('[data-wn-group]')];
  const older = root.querySelector<HTMLDetailsElement>('details[data-wn-older]');
  const olderCount = root.querySelector<HTMLElement>('[data-wn-older-count]');
  const status = root.querySelector<HTMLElement>('[data-wn-status]');
  const reset = root.querySelector<HTMLButtonElement>('[data-wn-reset]');
  const selected = new Set<string>();

  const visible = (scope: ParentNode) => [...scope.querySelectorAll<HTMLElement>('li[data-lane]')].filter((el) => !el.hidden).length;
  // The status counts the window's events; events dated after the build (data-later) are filtered too.
  const inWindow = items.filter((el) => el.dataset.later === undefined).length;
  const apply = () => {
    const filtered = selected.size > 0;
    let shown = 0;
    for (const el of items) {
      const on = !filtered || selected.has(el.dataset.lane ?? '');
      el.hidden = !on;
      if (on && el.dataset.later === undefined) shown += 1;
    }
    for (const g of groups) {
      const total = g.querySelectorAll('li[data-lane]').length;
      const n = visible(g);
      g.hidden = n === 0;
      const line = g.querySelector<HTMLElement>('[data-wn-count]');
      if (line) line.textContent = dayCount(n, total, filtered);
    }
    if (older) {
      const n = visible(older);
      older.hidden = n === 0;
      if (olderCount) olderCount.textContent = `(${n})`;
    }
    for (const c of chips) c.setAttribute('aria-pressed', String(selected.has(c.dataset.wnLane ?? '')));
    if (status) status.textContent = filtered ? filterStatus(shown, inWindow, selected.size) : '';
    if (reset) reset.hidden = !filtered;
  };

  const row = root.querySelector<HTMLElement>('.tl-chips__list');
  if (row) row.addEventListener('focusin', (e) => revealFocusedChip(row, e.target));
  for (const chip of chips) {
    chip.addEventListener('click', () => {
      const lane = chip.dataset.wnLane ?? '';
      if (selected.has(lane)) selected.delete(lane);
      else selected.add(lane);
      apply();
    });
  }
  reset?.addEventListener('click', () => {
    selected.clear();
    apply();
    chips[0]?.focus();
  });
  apply();
}

/**
 * When the address points into the older days, opens them without their height transition and brings the target
 * into view. The browser may have opened the disclosure for the fragment already, mid-transition, and scrolled to
 * where the target was while the list was still collapsed, so the target is scrolled to again either way.
 */
function revealTarget(): void {
  const older = document.querySelector<HTMLDetailsElement>(`${ROOT} details[data-wn-older]`);
  if (!older || location.hash.length < 2) return;
  let id: string;
  try {
    id = decodeURIComponent(location.hash.slice(1));
  } catch {
    return;
  }
  const target = document.getElementById(id);
  if (!target || !older.contains(target)) return;
  older.setAttribute('data-instant', '');
  older.open = true;
  requestAnimationFrame(() => {
    target.scrollIntoView({ block: 'start' });
    requestAnimationFrame(() => older.removeAttribute('data-instant'));
  });
}

let opened: HTMLDetailsElement[] = [];
let installed = false;

/** Runs on every page load (astro:page-load); acts only on the what's new page. */
export function initWhatsNew(): void {
  if (!installed) {
    installed = true;
    window.addEventListener('hashchange', revealTarget);
    window.addEventListener('beforeprint', () => {
      opened = [...document.querySelectorAll<HTMLDetailsElement>(`${ROOT} details[data-wn-older]:not([open])`)];
      for (const d of opened) d.open = true;
    });
    window.addEventListener('afterprint', () => {
      for (const d of opened) d.open = false;
      opened = [];
    });
  }
  const root = document.querySelector<HTMLElement>(ROOT);
  if (!root || root.dataset.wnReady !== undefined) return;
  root.dataset.wnReady = '';
  setup(root);
  revealTarget();
}
