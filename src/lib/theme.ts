/**
 * Theme preference: light or dark. Light unless the reader picked dark; the system setting is not read.
 * The choice is stored in `atlas:theme` and set as data-theme on <html>.
 */
import { getItem, setItem } from './storage';

export const THEMES = ['light', 'dark'] as const;
export type ThemePref = (typeof THEMES)[number];
export const THEME_KEY = 'atlas:theme';

export function isThemePref(v: unknown): v is ThemePref {
  return typeof v === 'string' && (THEMES as readonly string[]).includes(v);
}

export function readTheme(): ThemePref {
  return getItem(THEME_KEY) === 'dark' ? 'dark' : 'light';
}

export function applyTheme(pref: ThemePref, root: HTMLElement = document.documentElement): void {
  root.dataset.theme = pref;
}

export function saveTheme(pref: ThemePref): void {
  setItem(THEME_KEY, pref);
  applyTheme(pref);
}
