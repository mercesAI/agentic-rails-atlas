/**
 * Glossary tooltips for `<button class="term" data-term="id">` (inserted at build
 * time by lib/glossary/rehype-glossary.ts). Hover (after a short rest, so a pointer passing over
 * a paragraph does not flash every term) or focus (at once) shows the plain definition; click pins
 * it with a link to /glossary/#id. The tooltip sits under the term, or above it when it would not
 * fit under it, and the pointer can move onto it without it closing; Escape closes it. Definitions
 * load once from the content-hashed /data/glossary.<hash>.json that Base.astro names in the
 * tooltip element's data-src (same origin, cached by the service worker).
 */
import { splitBackticks } from '../backticks';
import type { TooltipTerm } from '../glossary/lookup';

/** Pointer rest on a term before its tooltip shows (focus shows it at once). */
export const HOVER_INTENT_MS = 250;
/** Grace after the pointer leaves the term or the tooltip, so it can cross the gap between them. */
export const LEAVE_GRACE_MS = 140;
/** Gap between the term and the tooltip, and the margin kept from the window edges (px). */
const GAP = 8;
const EDGE = 16;
/** Widest tooltip; narrower on a phone (the window less its margins). */
const MAX_WIDTH = 352;

/** Definitions by file: a page swap into another build names another file. A failed load is forgotten, so the next hover tries again. */
let terms: { src: string; map: Promise<Map<string, TooltipTerm>> } | null = null;

function loadTerms(): Promise<Map<string, TooltipTerm>> {
  const src = document.getElementById('term-tooltip')?.dataset.src;
  if (!src) return Promise.resolve(new Map());
  if (terms?.src !== src) {
    const entry: { src: string; map: Promise<Map<string, TooltipTerm>> } = { src, map: Promise.resolve(new Map()) };
    entry.map = fetch(src)
      .then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.json() as Promise<TooltipTerm[]>;
      })
      .then((list) => new Map(list.map((t) => [t.id, t])))
      .catch(() => {
        if (terms === entry) terms = null;
        return new Map<string, TooltipTerm>();
      });
    terms = entry;
  }
  return terms.map;
}

let current: HTMLElement | null = null;
let pinned = false;
let bound = false;
let showTimer = 0;
let hideTimer = 0;
/** Counts show requests, so a slow definition load never shows a tooltip the reader has moved away from. */
let request = 0;

function tooltip(): HTMLElement | null {
  return document.getElementById('term-tooltip');
}

function hide(): void {
  window.clearTimeout(showTimer);
  window.clearTimeout(hideTimer);
  request += 1;
  const tip = tooltip();
  if (tip) {
    tip.hidden = true;
    tip.setAttribute('role', 'tooltip');
  }
  current?.removeAttribute('aria-describedby');
  current = null;
  pinned = false;
}

/** Where the tooltip goes for a term box: under it, or above it when under it would leave the window and above fits. */
export function placeTooltip(
  term: { top: number; bottom: number; left: number },
  tip: { width: number; height: number },
  view: { width: number; height: number },
): { left: number; top: number; side: 'below' | 'above' } {
  const left = Math.max(EDGE, Math.min(term.left, view.width - tip.width - EDGE));
  const below = term.bottom + GAP;
  const above = term.top - GAP - tip.height;
  const side = below + tip.height > view.height - EDGE && above >= EDGE ? 'above' : 'below';
  return { left, top: side === 'above' ? above : below, side };
}

function position(tip: HTMLElement, anchor: HTMLElement): void {
  const width = Math.min(MAX_WIDTH, window.innerWidth - EDGE * 2);
  tip.style.width = `${width}px`;
  // A multi-line term: anchor to the line the pointer or the focus is on (its first box).
  const r = anchor.getClientRects()[0] ?? anchor.getBoundingClientRect();
  const place = placeTooltip(r, { width, height: tip.offsetHeight }, { width: window.innerWidth, height: window.innerHeight });
  tip.style.left = `${place.left + window.scrollX}px`;
  tip.style.top = `${place.top + window.scrollY}px`;
  tip.dataset.side = place.side;
}

/**
 * Renders the plain definition as text, turning `code` spans into <code> instead of showing the backticks, the same
 * way the glossary page does (a definition with an odd number of backticks stays plain text).
 */
function fillPlain(el: HTMLElement, text: string): void {
  for (const part of splitBackticks(text)) {
    if (part.code) {
      const code = document.createElement('code');
      code.textContent = part.text;
      el.append(code);
    } else {
      el.append(part.text);
    }
  }
}

async function show(anchor: HTMLElement, pin: boolean): Promise<void> {
  const tip = tooltip();
  const id = anchor.dataset.term;
  if (!tip || !id) return;
  window.clearTimeout(hideTimer);
  const ticket = ++request;
  const term = (await loadTerms()).get(id);
  if (ticket !== request) return;
  if (current && current !== anchor) current.removeAttribute('aria-describedby');
  current = anchor;
  pinned = pin;
  // Only the anchor the tooltip currently shows is described by it.
  anchor.setAttribute('aria-describedby', 'term-tooltip');
  tip.replaceChildren();
  const title = document.createElement('p');
  title.className = 'term-tooltip__term';
  title.textContent = term?.term ?? anchor.textContent ?? id;
  const body = document.createElement('p');
  fillPlain(body, term?.plain ?? 'Definition not available offline yet.');
  tip.append(title, body);
  if (pin) {
    const link = document.createElement('a');
    link.href = `/glossary/#${id}`;
    link.textContent = 'Open in glossary';
    tip.append(link);
    tip.setAttribute('role', 'dialog');
    tip.setAttribute('aria-label', `Definition: ${title.textContent}`);
  } else {
    const hint = document.createElement('p');
    hint.className = 'term-tooltip__hint';
    hint.textContent = 'Select the term to pin this and open the glossary entry.';
    tip.append(hint);
    tip.setAttribute('role', 'tooltip');
    tip.removeAttribute('aria-label');
  }
  // Measured while shown but not yet placed, so the flip knows its height.
  tip.style.left = '-9999px';
  tip.hidden = false;
  position(tip, anchor);
  if (pin) tip.querySelector('a')?.focus();
}

/** Hides an unpinned tooltip after the grace period, unless the pointer comes back to the term or onto the tooltip. */
function leaveSoon(): void {
  window.clearTimeout(showTimer);
  if (pinned) return;
  window.clearTimeout(hideTimer);
  hideTimer = window.setTimeout(() => {
    if (!pinned) hide();
  }, LEAVE_GRACE_MS);
}

export function initGlossaryTooltips(): void {
  hide();
  if (bound) return;
  bound = true;

  const termFrom = (e: Event) => (e.target as Element | null)?.closest?.<HTMLElement>('button.term[data-term]') ?? null;
  const inTip = (e: Event) => Boolean(tooltip()?.contains(e.target as Node));

  document.addEventListener('mouseover', (e) => {
    const t = termFrom(e);
    if (t && !pinned) {
      window.clearTimeout(hideTimer);
      if (t === current) return;
      window.clearTimeout(showTimer);
      showTimer = window.setTimeout(() => void show(t, false), HOVER_INTENT_MS);
    } else if (inTip(e)) window.clearTimeout(hideTimer);
  });
  document.addEventListener('mouseout', (e) => {
    const t = termFrom(e);
    const to = (e as MouseEvent).relatedTarget as Node | null;
    // Leaving the term for the tooltip (or the tooltip for the term) keeps it open.
    if (to && (tooltip()?.contains(to) || (t && t.contains(to)))) return;
    if ((t || inTip(e)) && !pinned) leaveSoon();
  });
  document.addEventListener('focusin', (e) => {
    const t = termFrom(e);
    if (t && !pinned) {
      window.clearTimeout(showTimer);
      void show(t, false);
    } else if (!pinned && current && !inTip(e)) hide();
  });
  document.addEventListener('click', (e) => {
    const t = termFrom(e);
    if (t) {
      e.preventDefault();
      window.clearTimeout(showTimer);
      if (pinned && current === t) hide();
      else void show(t, true);
      return;
    }
    if (pinned && !inTip(e)) hide();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && current) {
      const anchor = current;
      hide();
      anchor.focus();
    }
  });
  // A resize moves the term under a shown tooltip: place it again (the tooltip scrolls with the page on its own).
  const follow = () => {
    const tip = tooltip();
    if (!tip || tip.hidden || !current) return;
    if (!current.isConnected) return hide();
    position(tip, current);
  };
  window.addEventListener('resize', follow, { passive: true });
}
