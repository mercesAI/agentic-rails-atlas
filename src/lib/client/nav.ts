/**
 * Nav behavior: the menu sheet under 1100 px, the Protocols and More menus of the one-row header, the
 * search buttons, and the hairline that appears on the sticky header once the page scrolls. Re-run on
 * every page load.
 *
 * A menu trigger toggles data-open on its group ([data-nav-group]); the stylesheet shows the open menu
 * and fades it in and out. A menu closes on Escape (focus returns to its trigger), on a click outside it,
 * once focus moves to an element outside it, and when a navigation starts. ArrowDown on a trigger opens
 * its menu and moves to the first item; ArrowUp and ArrowDown then move between items, Home and End to
 * the ends. The sheet closes the same ways, and when the window grows past the sheet layout.
 */

const SCROLLED_AT = 4;
/** Must match the sheet breakpoint in styles/site.css. */
const SHEET_QUERY = '(max-width: 1099.98px)';

function setMenuLabel(btn: HTMLElement, open: boolean): void {
  const label = btn.querySelector<HTMLElement>('[data-menu-label]');
  if (label) label.textContent = open ? 'Close' : 'Menu';
}

function groupOf(btn: Element): HTMLElement | null {
  return btn.closest<HTMLElement>('[data-nav-group]');
}

const motionTimers = new WeakMap<HTMLElement, number>();

/**
 * Menus and the sheet animate only while data-motion is set: a change of layout (a window resized across the
 * sheet breakpoint) then switches them at once instead of fading a closed menu across the page.
 */
function withMotion(el: HTMLElement | null): void {
  if (!el) return;
  el.setAttribute('data-motion', '');
  window.clearTimeout(motionTimers.get(el));
  motionTimers.set(el, window.setTimeout(() => el.removeAttribute('data-motion'), 400));
}

function setExpanded(btn: HTMLElement, open: boolean): void {
  btn.setAttribute('aria-expanded', String(open));
  if (btn.hasAttribute('data-disclosure')) {
    const group = groupOf(btn);
    withMotion(group);
    group?.toggleAttribute('data-open', open);
  }
  if (btn.hasAttribute('data-menu-toggle')) {
    const id = btn.getAttribute('aria-controls');
    const panel = id ? document.getElementById(id) : null;
    withMotion(panel);
    panel?.classList.toggle('is-open', open);
    setMenuLabel(btn, open);
    // The sheet covers the page; the page behind it does not scroll while it is open.
    document.documentElement.classList.toggle('menu-open', open);
  }
}

function closeDisclosures(except?: Element): void {
  document.querySelectorAll<HTMLElement>('[data-disclosure][aria-expanded="true"]').forEach((b) => {
    if (b !== except) setExpanded(b, false);
  });
}

function openSheetButton(): HTMLElement | null {
  return document.querySelector<HTMLElement>('[data-menu-toggle][aria-expanded="true"]');
}

/** The links of a group's menu, in reading order. */
function menuItems(group: Element | null): HTMLElement[] {
  if (!group) return [];
  return [...group.querySelectorAll<HTMLElement>('.site-nav__dropdown a[href]')].filter((a) => a.getClientRects().length > 0);
}

function paintScrolled(): void {
  const header = document.querySelector<HTMLElement>('[data-nav]');
  if (header) header.toggleAttribute('data-scrolled', window.scrollY > SCROLLED_AT);
}

let globalBound = false;
let frame = 0;

export function initNav(): void {
  // Base.astro sets this class before paint; set it here too, so the scripted menu states never depend on that order.
  document.documentElement.classList.add('js');
  document.documentElement.classList.remove('menu-open');
  paintScrolled();
  const root = document.querySelector<HTMLElement>('[data-nav]');
  if (!root || root.dataset.bound) return;
  root.dataset.bound = 'true';

  root.querySelectorAll<HTMLElement>('[data-disclosure]').forEach((btn) => {
    btn.setAttribute('aria-expanded', 'false');
    btn.addEventListener('click', () => {
      const open = btn.getAttribute('aria-expanded') !== 'true';
      closeDisclosures(btn);
      setExpanded(btn, open);
    });
    btn.addEventListener('keydown', (e) => {
      if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
      e.preventDefault();
      if (btn.getAttribute('aria-expanded') !== 'true') {
        closeDisclosures(btn);
        setExpanded(btn, true);
      }
      const items = menuItems(groupOf(btn));
      (e.key === 'ArrowDown' ? items[0] : items[items.length - 1])?.focus();
    });
  });

  // Arrow keys inside an open menu of the one-row header (the sheet lists its links without menus).
  root.querySelectorAll<HTMLElement>('[data-nav-group]').forEach((group) => {
    group.addEventListener('keydown', (e) => {
      // The trigger's own handler has already moved focus into the menu.
      if (e.defaultPrevented || !['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key) || window.matchMedia(SHEET_QUERY).matches) return;
      const items = menuItems(group);
      const i = items.indexOf(document.activeElement as HTMLElement);
      if (i < 0) return;
      e.preventDefault();
      const last = items.length - 1;
      const next = e.key === 'Home' ? 0 : e.key === 'End' ? last : e.key === 'ArrowDown' ? (i === last ? 0 : i + 1) : i === 0 ? last : i - 1;
      items[next]?.focus();
    });
  });

  // Focus that moves to an element outside an open menu (or out of the header while the sheet is open) closes it.
  // A focus change to nothing (a click on empty space, another window) is left to the outside-click handler.
  root.addEventListener('focusout', (e) => {
    const next = e.relatedTarget as Node | null;
    if (!next) return;
    const group = (e.target as Element).closest('[data-nav-group]');
    if (group?.hasAttribute('data-open') && !group.contains(next)) {
      const trigger = group.querySelector<HTMLElement>('[data-disclosure]');
      if (trigger) setExpanded(trigger, false);
    }
    const sheet = openSheetButton();
    if (sheet && !root.contains(next)) setExpanded(sheet, false);
  });

  const menu = root.querySelector<HTMLElement>('[data-menu-toggle]');
  menu?.addEventListener('click', () => setExpanded(menu, menu.getAttribute('aria-expanded') !== 'true'));

  if (globalBound) return;
  globalBound = true;

  window.addEventListener(
    'scroll',
    () => {
      if (!frame)
        frame = window.requestAnimationFrame(() => {
          frame = 0;
          paintScrolled();
        });
    },
    { passive: true },
  );

  // The sheet belongs to the narrow layout: a window that grows past it closes the sheet and frees the page.
  window.matchMedia(SHEET_QUERY).addEventListener('change', (e) => {
    const sheet = openSheetButton();
    if (!e.matches && sheet) setExpanded(sheet, false);
  });

  document.addEventListener('click', (e) => {
    const t = e.target as Element | null;
    const opener = t?.closest?.('[data-open-palette]');
    if (opener) {
      const m = openSheetButton();
      if (m) setExpanded(m, false);
      closeDisclosures();
      const mode = opener.getAttribute('data-open-palette') || 'search';
      document.dispatchEvent(new CustomEvent('atlas:open-palette', { detail: mode }));
      return;
    }
    if (!t?.closest?.('[data-nav-group]')) closeDisclosures();
  });

  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    const open = document.querySelector<HTMLElement>('[data-disclosure][aria-expanded="true"]');
    if (open) {
      closeDisclosures();
      open.focus();
      return;
    }
    const m = openSheetButton();
    if (m) {
      setExpanded(m, false);
      m.focus();
    }
  });

  // A navigation closes every menu at once, so the old page never fades out with a menu open.
  document.addEventListener('astro:before-preparation', () => {
    closeDisclosures();
    const m = openSheetButton();
    if (m) setExpanded(m, false);
  });
  // A client-side navigation swaps the header; never carry the scroll lock into the next page.
  document.addEventListener('astro:before-swap', () => document.documentElement.classList.remove('menu-open'));
}
