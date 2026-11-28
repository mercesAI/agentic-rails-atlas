/**
 * The theme switch (components/site/ThemeSwitch.astro): system, light or dark, a radiogroup with roving tabindex
 * (WAI-ARIA APG). A click or an arrow, Home or End key picks a theme: it is stored in atlas:theme, set as data-theme
 * on <html> (removed for system, so the color-scheme media query decides) and announced to the page as an
 * `atlas:theme` event; the page cross-fades into it where the browser can (never under reduced motion). The pre-paint
 * script in Base.astro applies the stored theme before the first frame, so this module only syncs the switch's
 * states and the browser bar color. Listeners are delegated from the document, so they survive page swaps; call
 * initThemeSwitch on every page load.
 */
import { THEMES, readTheme, saveTheme, type ThemePref } from '../theme';
import { nextRadioValue } from './roving-radio';

export const THEME_LABELS: Record<ThemePref, string> = { system: 'System theme', light: 'Light theme', dark: 'Dark theme' };

const GROUP = '[data-theme-switch]';

/**
 * The browser bar color: each theme-color meta (one per color scheme, from Base.astro) shows its own scheme's color
 * under the system theme, and the chosen theme's color when the reader picks light or dark.
 */
function paintThemeColor(theme: ThemePref): void {
  const metas = [...document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"][data-scheme]')];
  for (const m of metas) {
    if (!m.hasAttribute('data-color')) m.setAttribute('data-color', m.content);
  }
  const colorOf = (scheme: string) => metas.find((m) => m.dataset.scheme === scheme)?.getAttribute('data-color') ?? '';
  for (const m of metas) {
    const color = theme === 'system' ? colorOf(m.dataset.scheme ?? '') : colorOf(theme);
    if (color) m.content = color;
  }
}

/** Marks the chosen theme in every switch on the page: aria-checked, and the one tab stop of the group. */
function sync(theme: ThemePref): void {
  for (const group of document.querySelectorAll<HTMLElement>(GROUP)) {
    for (const btn of group.querySelectorAll<HTMLButtonElement>('[data-value]')) {
      const on = btn.dataset.value === theme;
      btn.setAttribute('aria-checked', String(on));
      btn.tabIndex = on ? 0 : -1;
    }
  }
}

function choose(next: ThemePref): void {
  const apply = () => {
    saveTheme(next);
    sync(next);
    paintThemeColor(next);
    document.dispatchEvent(new CustomEvent('atlas:theme', { detail: next }));
  };
  const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (!calm && next !== readTheme() && typeof document.startViewTransition === 'function') document.startViewTransition(apply);
  else apply();
}

let bound = false;

export function initThemeSwitch(): void {
  const theme = readTheme();
  sync(theme);
  paintThemeColor(theme);
  if (bound) return;
  bound = true;
  document.addEventListener('click', (e) => {
    const btn = (e.target as Element | null)?.closest?.<HTMLButtonElement>(`${GROUP} [data-value]`);
    const value = btn?.dataset.value;
    if (value && (THEMES as readonly string[]).includes(value)) choose(value as ThemePref);
  });
  document.addEventListener('keydown', (e) => {
    const group = (e.target as Element | null)?.closest?.<HTMLElement>(GROUP);
    if (!group) return;
    const next = nextRadioValue(THEMES, readTheme(), e.key);
    if (!next) return;
    e.preventDefault();
    choose(next);
    group.querySelector<HTMLButtonElement>(`[data-value="${next}"]`)?.focus();
  });
  // Another tab or a script changed the theme: the switch follows.
  document.addEventListener('atlas:theme', (e) => sync((e as CustomEvent<ThemePref>).detail));
}
