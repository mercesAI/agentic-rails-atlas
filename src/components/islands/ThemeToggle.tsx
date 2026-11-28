import { useEffect, useState, type KeyboardEvent } from 'react';
import { THEMES, readTheme, saveTheme, type ThemePref } from '../../lib/theme';
import { nextRadioValue } from '../../lib/client/roving-radio';

const LABELS: Record<ThemePref, string> = { system: 'System theme', light: 'Light theme', dark: 'Dark theme' };

function Glyph({ theme }: { theme: ThemePref }) {
  const common = { width: 16, height: 16, viewBox: '0 0 16 16', 'aria-hidden': true, focusable: false } as const;
  if (theme === 'light')
    return (
      <svg {...common}>
        <circle cx="8" cy="8" r="3" fill="none" stroke="currentColor" strokeWidth="1.4" />
        <path d="M8 1.5v1.6M8 12.9v1.6M1.5 8h1.6M12.9 8h1.6M3.4 3.4l1.1 1.1M11.5 11.5l1.1 1.1M3.4 12.6l1.1-1.1M11.5 4.5l1.1-1.1" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
      </svg>
    );
  if (theme === 'dark')
    return (
      <svg {...common}>
        <path d="M12.8 10.2A5.5 5.5 0 0 1 5.8 3.2a5.5 5.5 0 1 0 7 7Z" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" />
      </svg>
    );
  return (
    <svg {...common}>
      <circle cx="8" cy="8" r="5.5" fill="none" stroke="currentColor" strokeWidth="1.4" />
      <path d="M8 2.5a5.5 5.5 0 0 1 0 11Z" fill="currentColor" />
    </svg>
  );
}

/**
 * The browser bar color: each theme-color meta (one per color scheme, from Base.astro) shows its own scheme's color
 * under the system theme, and the chosen theme's color when the reader picks light or dark.
 */
function paintThemeColor(theme: ThemePref): void {
  const metas = [...document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"][data-scheme]')];
  const colorOf = (scheme: string) => metas.find((m) => m.dataset.scheme === scheme)?.getAttribute('data-color') ?? '';
  for (const m of metas) {
    if (!m.hasAttribute('data-color')) m.setAttribute('data-color', m.content);
  }
  for (const m of metas) {
    const color = theme === 'system' ? colorOf(m.dataset.scheme ?? '') : colorOf(theme);
    if (color) m.content = color;
  }
}

/** System, light, dark. Sets data-theme on <html> (removed for system) and stores atlas:theme. */
export default function ThemeToggle() {
  const [theme, setTheme] = useState<ThemePref>('system');

  useEffect(() => {
    const stored = readTheme();
    setTheme(stored);
    paintThemeColor(stored);
    const onChange = (e: Event) => setTheme((e as CustomEvent<ThemePref>).detail);
    document.addEventListener('atlas:theme', onChange);
    return () => document.removeEventListener('atlas:theme', onChange);
  }, []);

  const choose = (next: ThemePref) => {
    const apply = () => {
      saveTheme(next);
      setTheme(next);
      paintThemeColor(next);
      document.dispatchEvent(new CustomEvent('atlas:theme', { detail: next }));
    };
    // Cross-fade the page into the new theme where the browser can; an instant switch otherwise and under reduced motion.
    const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!calm && next !== theme && typeof document.startViewTransition === 'function') document.startViewTransition(apply);
    else apply();
  };

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const next = nextRadioValue(THEMES, theme, e.key);
    if (!next) return;
    e.preventDefault();
    choose(next);
    const el = e.currentTarget.querySelector<HTMLButtonElement>(`[data-value="${next}"]`);
    el?.focus();
  };

  return (
    // Roving tabindex: the radios inside are the focus targets; arrow keys move the selection.
    // eslint-disable-next-line jsx-a11y/interactive-supports-focus
    <div className="segmented segmented--icons segmented--quiet theme-switch" role="radiogroup" aria-label="Theme" onKeyDown={onKeyDown}>
      {THEMES.map((t) => (
        <button
          key={t}
          type="button"
          role="radio"
          aria-checked={theme === t}
          tabIndex={theme === t ? 0 : -1}
          data-value={t}
          title={LABELS[t]}
          className="segmented__btn"
          onClick={() => choose(t)}
        >
          <Glyph theme={t} />
          <span className="sr-only">{LABELS[t]}</span>
        </button>
      ))}
    </div>
  );
}
