/**
 * Long words in the /methodology/ logs that have no place to break (a hex address) sit in sideways-scrolling spans
 * (logs.ts). Like a table region (lib/table-regions.ts), such a span is a tab stop only while its word is wider than
 * the column, so a keyboard can scroll it then and a word that fits costs no Tab press. The server renders every
 * span as a tab stop (for readers without scripting); a ResizeObserver keeps the choice right as a log opens or the
 * window changes width.
 */
import { overflows } from '../../../lib/table-regions';

let observer: ResizeObserver | null = null;

function update(word: HTMLElement): void {
  if (overflows(word)) word.setAttribute('tabindex', '0');
  else if (document.activeElement !== word) word.removeAttribute('tabindex');
}

export function initScrollWords(root: ParentNode = document): void {
  observer?.disconnect();
  const words = Array.from(root.querySelectorAll<HTMLElement>('.cc-scrollword'));
  if (!words.length || typeof ResizeObserver === 'undefined') return;
  observer = new ResizeObserver((entries) => {
    for (const e of entries) update(e.target as HTMLElement);
  });
  for (const word of words) {
    update(word);
    observer.observe(word);
  }
}
