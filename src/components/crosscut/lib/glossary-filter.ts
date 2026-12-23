/**
 * The /glossary/ filter (the page is static HTML). A search or a protocol filter hides the terms that do not match;
 * a search also lists the matches by rank in one list (rankFrom: the exact term first) instead of by letter, and
 * puts every term back in its letter group when it is cleared. The sticky letter bar disables the letters that
 * have no visible term while a filter is set, and marks the letter in view.
 */
import { fragmentId } from '../../../lib/url-fragment';
import { rankFrom, searchText } from './glossary';

interface Entry {
  li: HTMLElement;
  home: HTMLElement;
  letter: string;
  term: string;
  aliases: string[];
  hay: string;
  protocols: string[];
}

/** The plain definition as it reads on the page, without the source numbers after it. */
function definitionOf(li: HTMLElement): string {
  const parts = [...(li.querySelector('.cc-gl-plain')?.childNodes ?? [])].filter((n) => !(n instanceof Element && n.classList.contains('cite')));
  return parts.map((n) => n.textContent).join('').trim();
}

function bind(): void {
  const q = document.getElementById('gl-q') as HTMLInputElement | null;
  const p = document.getElementById('gl-p') as HTMLSelectElement | null;
  const count = document.getElementById('gl-count');
  const empty = document.getElementById('gl-empty');
  const results = document.getElementById('gl-results');
  const resultsHead = document.getElementById('gl-results-h');
  const reset = document.getElementById('gl-reset');
  if (!q || !p || !count || !results || q.dataset.bound) return;
  q.dataset.bound = '1';
  const entries: Entry[] = [...document.querySelectorAll<HTMLElement>('.cc-gl-term')].map((li) => {
    const term = (li.querySelector('h3')?.textContent ?? '').trim();
    const aliases = (li.dataset.aliases ?? '').split('|').filter(Boolean);
    return {
      li,
      home: li.parentElement as HTMLElement,
      letter: li.closest<HTMLElement>('.gl-group')?.dataset.letter ?? '',
      term,
      aliases,
      hay: searchText({ term, aliases, plain: definitionOf(li) }),
      protocols: (li.dataset.protocols ?? '').split(' ').filter(Boolean),
    };
  });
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
    // The ranked list has its own (visually hidden) h2, so the term h3s keep a level-2 heading above them.
    results.hidden = !query;
    if (resultsHead) resultsHead.hidden = !query;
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

  // The letter in view: the last letter group whose top has reached the line where a jump to a letter lands (the
  // root's scroll-padding plus the heading's scroll-margin), so the letter just chosen is the one marked.
  const bar = document.querySelector<HTMLElement>('.cc-letters-bar');
  if (bar) {
    let raf = 0;
    let landing = 0;
    // The bar sticks under the header only where it fits: at most an eighth of the screen's height (one row of
    // letters on wide screens, two on most phones). Taller, it stays at the top of the list. Jump targets and focused
    // controls clear a sticky bar by its height (crosscut.css --gl-bar). Measured when the bar changes size (a new
    // width), never on a height change alone, so a phone's toolbars showing and hiding do not flip it mid-scroll.
    const measure = () => {
      const fits = bar.offsetHeight <= window.innerHeight / 8;
      bar.toggleAttribute('data-static', !fits);
      bar.parentElement?.style.setProperty('--gl-bar', `${fits ? bar.offsetHeight : 0}px`);
      const head = groups[0]?.querySelector<HTMLElement>('.cc-gl-letter');
      const pad = parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop) || 0;
      landing = pad + (head ? parseFloat(getComputedStyle(head).scrollMarginTop) || 0 : 0);
    };
    const mark = () => {
      raf = 0;
      const line = Math.max(bar.getBoundingClientRect().bottom, landing) + 8;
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
    measure();
    // A fresh load with an address into the list: the browser jumped there before the bar was measured, with the CSS
    // guess of its height (a sticky bar of one row, two on phones). Where the guess was wrong (more rows, or a bar that
    // does not stick), the target moves to where a jump lands now: clear of a sticky bar, or right under the header.
    const id = fragmentId(location.hash);
    const target = id ? document.getElementById(id) : null;
    if (target && bar.parentElement?.contains(target) && bar.compareDocumentPosition(target) & Node.DOCUMENT_POSITION_FOLLOWING) {
      const top = target.getBoundingClientRect().top;
      const pad = parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop) || 0;
      const want = pad + (parseFloat(getComputedStyle(target).scrollMarginTop) || 0);
      if (Math.abs(top - want) > 2 && top > -target.offsetHeight && top < window.innerHeight / 2) target.scrollIntoView({ block: 'start' });
    }
    const resized = new ResizeObserver(() => {
      measure();
      schedule();
    });
    resized.observe(bar);
    window.addEventListener('scroll', schedule, { passive: true });
    document.addEventListener(
      'astro:before-swap',
      () => {
        window.removeEventListener('scroll', schedule);
        resized.disconnect();
      },
      { once: true },
    );
    q.addEventListener('input', schedule);
    p.addEventListener('change', schedule);
    schedule();
  }
}

export function initGlossaryFilter(): void {
  bind();
}
