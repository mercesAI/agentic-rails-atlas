/**
 * The /glossary/ filter (the page is static HTML). A search or a protocol filter hides the terms that do not match;
 * a search also lists the matches by rank in one list (rankFrom: the exact term first) instead of by letter, and
 * puts every term back in its letter group when it is cleared. The sticky letter bar disables the letters that
 * have no visible term while a filter is set, and marks the letter in view.
 */
import { rankFrom } from './glossary';

interface Entry {
  li: HTMLElement;
  home: HTMLElement;
  letter: string;
  term: string;
  aliases: string[];
  hay: string;
  protocols: string[];
}

function bind(): void {
  const q = document.getElementById('gl-q') as HTMLInputElement | null;
  const p = document.getElementById('gl-p') as HTMLSelectElement | null;
  const count = document.getElementById('gl-count');
  const empty = document.getElementById('gl-empty');
  const results = document.getElementById('gl-results');
  const reset = document.getElementById('gl-reset');
  if (!q || !p || !count || !results || q.dataset.bound) return;
  q.dataset.bound = '1';
  const entries: Entry[] = [...document.querySelectorAll<HTMLElement>('.cc-gl-term')].map((li) => ({
    li,
    home: li.parentElement as HTMLElement,
    letter: li.closest<HTMLElement>('.gl-group')?.dataset.letter ?? '',
    term: (li.querySelector('h3')?.textContent ?? '').trim(),
    aliases: (li.dataset.aliases ?? '').split('|').filter(Boolean),
    hay: li.dataset.search ?? '',
    protocols: (li.dataset.protocols ?? '').split(' ').filter(Boolean),
  }));
  const groups = [...document.querySelectorAll<HTMLElement>('.gl-group')];
  const letters = [...document.querySelectorAll<HTMLAnchorElement>('.cc-letters a[data-letter]')];
  const total = entries.length;
  let ranked = false;
  /** The matches of the current search in rank order. */
  let hitsInOrder: Entry[] = [];

  const apply = () => {
    const query = q.value.trim();
    const proto = p.value;
    const hits = entries
      .map((e, i) => ({ e, i, rank: proto && !e.protocols.includes(proto) ? 0 : rankFrom(e.term, e.aliases, e.hay, query) }))
      .filter((h) => h.rank > 0);
    const shown = new Set(hits.map((h) => h.e));
    for (const e of entries) e.li.hidden = !shown.has(e);
    if (query) {
      // Best matches first; equal ranks keep the alphabetical order.
      hits.sort((a, b) => b.rank - a.rank || a.i - b.i);
      results.replaceChildren(...hits.map((h) => h.e.li));
      hitsInOrder = hits.map((h) => h.e);
      ranked = true;
    } else if (ranked) {
      for (const e of entries) e.home.append(e.li);
      results.replaceChildren();
      hitsInOrder = [];
      ranked = false;
    }
    results.hidden = !query;
    for (const g of groups) g.hidden = Boolean(query) || !g.querySelector('.cc-gl-term:not([hidden])');
    const visibleLetters = new Set(hits.map((h) => h.e.letter));
    const filtering = Boolean(query || proto);
    for (const a of letters) {
      const off = filtering && !visibleLetters.has(a.dataset.letter ?? '');
      if (off) a.setAttribute('aria-disabled', 'true');
      else a.removeAttribute('aria-disabled');
      a.tabIndex = off ? -1 : 0;
    }
    count.textContent = filtering ? `Showing ${hits.length} of ${total} terms${query ? ', best matches first' : ''}.` : `Showing ${total} of ${total} terms.`;
    if (empty) empty.hidden = hits.length > 0;
    if (reset) (reset as HTMLButtonElement).disabled = !filtering;
  };
  q.addEventListener('input', apply);
  p.addEventListener('change', apply);
  reset?.addEventListener('click', () => {
    q.value = '';
    p.value = '';
    apply();
    q.focus();
  });
  document.getElementById('gl-empty-reset')?.addEventListener('click', () => reset?.click());

  // Letters: a disabled letter does nothing; while a search lists matches by rank, a letter goes to its first match.
  for (const a of letters) {
    a.addEventListener('click', (e) => {
      if (a.getAttribute('aria-disabled') === 'true') {
        e.preventDefault();
        return;
      }
      if (!ranked) return;
      const first = hitsInOrder.find((e) => e.letter === a.dataset.letter)?.li;
      if (!first) return;
      e.preventDefault();
      first.scrollIntoView({ block: 'start' });
    });
  }

  // The letter in view: the last letter group whose top has passed under the sticky bar.
  const bar = document.querySelector<HTMLElement>('.cc-letters-bar');
  if (bar) {
    let raf = 0;
    const mark = () => {
      raf = 0;
      const line = bar.getBoundingClientRect().bottom + 24;
      const passed = ranked ? [] : groups.filter((g) => !g.hidden && g.getBoundingClientRect().top < line);
      const letter = passed.at(-1)?.dataset.letter ?? null;
      for (const a of letters) {
        if (a.dataset.letter === letter) a.setAttribute('aria-current', 'location');
        else a.removeAttribute('aria-current');
      }
    };
    const schedule = () => {
      if (!raf) raf = requestAnimationFrame(mark);
    };
    window.addEventListener('scroll', schedule, { passive: true });
    document.addEventListener('astro:before-swap', () => window.removeEventListener('scroll', schedule), { once: true });
    q.addEventListener('input', schedule);
    p.addEventListener('change', schedule);
    schedule();
  }
}

export function initGlossaryFilter(): void {
  bind();
}
