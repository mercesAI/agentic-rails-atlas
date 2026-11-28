/**
 * Nav behavior: the menu sheet under 1100 px, disclosure dropdowns, the search button, and the
 * hairline that appears on the sticky header once the page scrolls. Re-run on every page load.
 */

const SCROLLED_AT = 4;

function setMenuLabel(btn: HTMLElement, open: boolean): void {
  const label = btn.querySelector<HTMLElement>('[data-menu-label]');
  if (label) label.textContent = open ? 'Close' : 'Menu';
}

function setExpanded(btn: HTMLElement, open: boolean): void {
  btn.setAttribute('aria-expanded', String(open));
  const id = btn.getAttribute('aria-controls');
  const panel = id ? document.getElementById(id) : null;
  if (panel && btn.hasAttribute('data-disclosure')) panel.hidden = !open;
  if (panel && btn.hasAttribute('data-menu-toggle')) {
    panel.classList.toggle('is-open', open);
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

function paintScrolled(): void {
  const header = document.querySelector<HTMLElement>('[data-nav]');
  if (header) header.toggleAttribute('data-scrolled', window.scrollY > SCROLLED_AT);
}

let globalBound = false;
let frame = 0;

export function initNav(): void {
  document.documentElement.classList.remove('menu-open');
  paintScrolled();
  const root = document.querySelector<HTMLElement>('[data-nav]');
  if (!root || root.dataset.bound) return;
  root.dataset.bound = 'true';

  root.querySelectorAll<HTMLElement>('[data-disclosure]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const open = btn.getAttribute('aria-expanded') !== 'true';
      closeDisclosures(btn);
      setExpanded(btn, open);
    });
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

  document.addEventListener('click', (e) => {
    const t = e.target as Element | null;
    const opener = t?.closest?.('[data-open-palette]');
    if (opener) {
      const m = document.querySelector<HTMLElement>('[data-menu-toggle][aria-expanded="true"]');
      if (m) setExpanded(m, false);
      const mode = opener.getAttribute('data-open-palette') || 'search';
      document.dispatchEvent(new CustomEvent('atlas:open-palette', { detail: mode }));
      return;
    }
    if (!t?.closest?.('.site-nav__group')) closeDisclosures();
  });

  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    const open = document.querySelector<HTMLElement>('[data-disclosure][aria-expanded="true"]');
    if (open) {
      closeDisclosures();
      open.focus();
      return;
    }
    const m = document.querySelector<HTMLElement>('[data-menu-toggle][aria-expanded="true"]');
    if (m) {
      setExpanded(m, false);
      m.focus();
    }
  });

  // A client-side navigation swaps the header; never carry the scroll lock into the next page.
  document.addEventListener('astro:before-swap', () => document.documentElement.classList.remove('menu-open'));
}
