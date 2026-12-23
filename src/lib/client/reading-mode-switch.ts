/**
 * The reading-mode switch (components/protocol/ReadingModeSwitch.astro): a radio group with roving tabindex. A choice
 * sets data-reading-mode on <html>, stores atlas:reading-mode and is announced as an `atlas:reading-mode` event, which
 * also keeps this switch in step when another script or another tab changes the mode. Listeners are delegated from the
 * document, so they survive page swaps; call initReadingModeSwitch on every page load.
 */
import type { ReadingMode } from '../schemas';
import { READING_MODES, isReadingMode, readReadingMode, saveReadingMode, syncFromStorageEvent } from '../reading-mode';
import { nextRadioValue } from './roving-radio';

const GROUP = '.mode-switch';

/** Marks the chosen mode; only its button is a tab stop. */
function sync(mode: ReadingMode): void {
  for (const radio of document.querySelectorAll<HTMLButtonElement>(`${GROUP} [role="radio"]`)) {
    const chosen = radio.dataset.value === mode;
    radio.setAttribute('aria-checked', String(chosen));
    radio.tabIndex = chosen ? 0 : -1;
  }
}

function choose(next: ReadingMode): void {
  const apply = () => saveReadingMode(next);
  // A short cross-fade where the browser can (the text below the switch changes); instant under reduced motion.
  const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (!calm && next !== readReadingMode() && typeof document.startViewTransition === 'function') document.startViewTransition(apply);
  else apply();
}

/** The button of the switch that an event comes from, with its mode. */
function hit(event: Event): { radio: HTMLButtonElement; mode: ReadingMode } | null {
  const radio = (event.target as Element | null)?.closest?.<HTMLButtonElement>(`${GROUP} [role="radio"]`);
  const mode = radio?.dataset.value;
  return radio && isReadingMode(mode) ? { radio, mode } : null;
}

let bound = false;

export function initReadingModeSwitch(): void {
  sync(readReadingMode());
  if (bound) return;
  bound = true;
  document.addEventListener('click', (event) => {
    const at = hit(event);
    if (at) choose(at.mode);
  });
  // The arrow keys move the selection and the focus with it.
  document.addEventListener('keydown', (event) => {
    const at = hit(event);
    const next = at && nextRadioValue(READING_MODES, at.mode, event.key);
    if (!next) return;
    event.preventDefault();
    choose(next);
    at.radio.closest(GROUP)?.querySelector<HTMLButtonElement>(`[data-value="${next}"]`)?.focus();
  });
  document.addEventListener('atlas:reading-mode', (event) => sync((event as CustomEvent<ReadingMode>).detail));
  window.addEventListener('storage', (event) => {
    const mode = syncFromStorageEvent(event);
    if (mode) sync(mode);
  });
}
