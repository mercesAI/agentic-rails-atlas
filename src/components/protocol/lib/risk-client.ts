/**
 * Browser side of protocol sections H to L.
 * - The implementer checklist (section I) keeps its ticks in this browser only, under atlas:checklist:<protocol>;
 *   nothing leaves the browser. A count and a Clear button stand under the list.
 * - A long identifier that scrolls sideways in its own box ([data-scroll-x], RiskText.astro) takes a tab stop only
 *   while it overflows, so a keyboard can scroll it on a phone and a wide screen has no empty stop.
 * No schema or zod import: this module ships to the browser.
 */
import { getJSON, removeItem, setJSON } from '../../../lib/storage';

export const checklistKey = (protocol: string): string => `atlas:checklist:${protocol}`;

/** "3 of 8 checked". */
export function checklistCount(done: number, total: number): string {
  return `${done} of ${total} checked`;
}

/** Keeps only the keys that still name an item of the list (an item whose text changed starts unchecked). */
export function keepKnown(stored: unknown, known: readonly string[]): string[] {
  if (!Array.isArray(stored)) return [];
  const set = new Set(known);
  return [...new Set(stored.filter((k): k is string => typeof k === 'string' && set.has(k)))];
}

let cleanupChecklists: (() => void) | null = null;

export function initChecklists(root: ParentNode = document): void {
  cleanupChecklists?.();
  cleanupChecklists = null;
  const lists = [...root.querySelectorAll<HTMLElement>('[data-checklist]')];
  if (lists.length === 0) return;
  const controller = new AbortController();
  for (const list of lists) {
    const protocol = list.dataset.checklist ?? '';
    const boxes = [...list.querySelectorAll<HTMLInputElement>('input[type="checkbox"][data-check]')];
    const count = list.querySelector<HTMLElement>('[data-checklist-count]');
    const clear = list.querySelector<HTMLButtonElement>('[data-checklist-clear]');
    const key = checklistKey(protocol);
    const keys = boxes.map((b) => b.dataset.check ?? '');
    const paint = () => {
      const done = boxes.filter((b) => b.checked).length;
      if (count) count.textContent = checklistCount(done, boxes.length);
      if (clear) clear.disabled = done === 0;
      for (const b of boxes) b.closest('li')?.toggleAttribute('data-done', b.checked);
    };
    const save = () => {
      const done = boxes.filter((b) => b.checked).map((b) => b.dataset.check ?? '');
      if (done.length) setJSON(key, done);
      else removeItem(key);
    };
    const stored = new Set(keepKnown(getJSON<unknown>(key, []), keys));
    for (const b of boxes) b.checked = stored.has(b.dataset.check ?? '');
    paint();
    list.addEventListener(
      'change',
      (e) => {
        if (!(e.target instanceof HTMLInputElement) || !e.target.matches('[data-check]')) return;
        save();
        paint();
      },
      { signal: controller.signal },
    );
    clear?.addEventListener(
      'click',
      () => {
        for (const b of boxes) b.checked = false;
        save();
        paint();
        boxes[0]?.focus();
      },
      { signal: controller.signal },
    );
  }
  cleanupChecklists = () => controller.abort();
}

let cleanupTokens: (() => void) | null = null;

export function initScrollTokens(root: ParentNode = document): void {
  cleanupTokens?.();
  cleanupTokens = null;
  const tokens = [...root.querySelectorAll<HTMLElement>('[data-scroll-x]')];
  if (tokens.length === 0) return;
  const update = () => {
    for (const el of tokens) {
      if (el.scrollWidth > el.clientWidth + 1) el.tabIndex = 0;
      else el.removeAttribute('tabindex');
    }
  };
  update();
  if (!('ResizeObserver' in window)) return;
  const ro = new ResizeObserver(update);
  tokens.forEach((el) => ro.observe(el));
  cleanupTokens = () => ro.disconnect();
}
