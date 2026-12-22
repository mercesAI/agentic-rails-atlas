/**
 * The theme button (components/site/ThemeSwitch.astro): one icon button that switches between light and dark.
 * A click stores the choice in atlas:theme, sets it as data-theme on <html> and announces it to the page as an
 * `atlas:theme` event. The pre-paint script in Base.astro applies the stored theme before the first frame, so this
 * module only syncs the button's name and icon and the browser bar color. Listeners are delegated from the
 * document, so they survive page swaps; call initThemeSwitch on every page load.
 */
import { readTheme, saveTheme, type ThemePref } from '../theme';

/** The button names the theme it switches to. */
export const THEME_ACTION: Record<ThemePref, { label: string; title: string }> = {
  light: { label: 'Theme: switch to dark mode', title: 'Dark mode' },
  dark: { label: 'Theme: switch to light mode', title: 'Light mode' },
};

const BUTTON = '[data-theme-switch]';

/** The browser bar takes the page ground of the theme in use (Base.astro puts both on the meta). */
function paintThemeColor(theme: ThemePref): void {
  const meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
  const color = meta?.dataset[theme];
  if (meta && color) meta.content = color;
  document.querySelector<HTMLMetaElement>('meta[name="color-scheme"]')?.setAttribute('content', theme);
}

/** Names every theme button on the page for the theme it switches to. */
function sync(theme: ThemePref): void {
  for (const btn of document.querySelectorAll<HTMLButtonElement>(BUTTON)) {
    btn.setAttribute('aria-label', THEME_ACTION[theme].label);
    btn.title = THEME_ACTION[theme].title;
  }
}

function choose(next: ThemePref): void {
  saveTheme(next);
  sync(next);
  paintThemeColor(next);
  document.dispatchEvent(new CustomEvent('atlas:theme', { detail: next }));
}

let bound = false;

export function initThemeSwitch(): void {
  const theme = readTheme();
  sync(theme);
  paintThemeColor(theme);
  if (bound) return;
  bound = true;
  document.addEventListener('click', (e) => {
    const btn = (e.target as Element | null)?.closest?.<HTMLButtonElement>(BUTTON);
    if (btn) choose(readTheme() === 'dark' ? 'light' : 'dark');
  });
  // Another tab or a script changed the theme: the button follows.
  document.addEventListener('atlas:theme', (e) => sync((e as CustomEvent<ThemePref>).detail));
}
