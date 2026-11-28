/**
 * Client script for protocol pages (loaded by layouts/Protocol.astro).
 * - Section in view: aria-current on the contents links (rail and sheet), the sliding marker, the
 *   section bar under 1024 px, and the right rail (subsections and sources of that section).
 * - Read progress: a section counts as read once its end has stayed on screen for a moment while
 *   the reader is not jumping; stored as an array of section ids in atlas:read:<slug>; fires `atlas:read`.
 * - Jumps: a far in-page jump is instant (a smooth scroll across a long page is a blur and lets
 *   islands above the target grow during it); after a jump or a deep link the target is kept in
 *   place while content above it settles, until the reader scrolls.
 * - "Flag an issue": appends a prefilled note to atlas:notes and fires `atlas:notes`.
 * - BibTeX copy buttons ([data-copy-target]).
 * - STE mode opens the side-by-side comparison in section D and disables the links to the hidden section B.
 * Safe to call on every astro:page-load; returns a cleanup function.
 */
import { getJSON, setJSON } from '../../../lib/storage';
import { scrollOffsetFor } from '../../../lib/shortcuts';
import { NOTES_EVENT, NOTES_KEY, appendFlag, flagTemplate, normalizeStore, readKey as readKeyFor } from './notes';

/** How long a section end must stay on screen before the section counts as read. */
const DWELL_MS = 1500;
/** Keep a jump target in place for this long while content above it settles. */
const SETTLE_MS = 2500;

function announce(text: string): void {
  const live = document.getElementById('proto-live');
  if (live) live.textContent = text;
}

function headingText(h: HTMLElement): string {
  return Array.from(h.childNodes)
    .filter((n) => !(n instanceof HTMLElement && n.classList.contains('copy-link')))
    .map((n) => n.textContent ?? '')
    .join('')
    .trim();
}

export function initProtocolReader(): () => void {
  const root = document.querySelector<HTMLElement>('[data-protocol-page]');
  if (!root) return () => {};
  const html = document.documentElement;
  const slug = root.dataset.protocolPage ?? '';
  const readKey = readKeyFor(slug);
  const sections = Array.from(root.querySelectorAll<HTMLElement>('[data-section]'));
  const sectionsEl = root.querySelector<HTMLElement>('.proto__sections');
  const total = sections.length;
  const linksFor = new Map<string, HTMLAnchorElement[]>();
  for (const a of root.querySelectorAll<HTMLAnchorElement>('[data-toc-link], [data-sheet-link]')) {
    const id = a.dataset.tocLink ?? a.dataset.sheetLink ?? '';
    linksFor.set(id, [...(linksFor.get(id) ?? []), a]);
  }
  const railLinks = new Map(
    Array.from(root.querySelectorAll<HTMLAnchorElement>('[data-toc-link]')).map((a) => [a.dataset.tocLink ?? '', a]),
  );
  const sourceLists = new Map(
    Array.from(root.querySelectorAll<HTMLElement>('[data-section-sources]')).map((el) => [el.dataset.sectionSources ?? '', el]),
  );
  const toc = root.querySelector<HTMLElement>('[data-toc]');
  const groups = toc?.querySelector<HTMLElement>('[data-toc-groups]') ?? null;
  const marker = toc?.querySelector<HTMLElement>('[data-toc-marker]') ?? null;
  const fill = root.querySelector<HTMLElement>('[data-toc-fill]');
  const count = root.querySelector<HTMLElement>('[data-toc-count]');
  const bar = {
    letter: root.querySelector<HTMLElement>('[data-bar-letter]'),
    title: root.querySelector<HTMLElement>('[data-bar-title]'),
    count: root.querySelector<HTMLElement>('[data-bar-count]'),
    fill: root.querySelector<HTMLElement>('[data-bar-fill]'),
  };
  const rail = {
    name: root.querySelector<HTMLElement>('[data-rail-name]'),
    list: root.querySelector<HTMLOListElement>('[data-rail-headings]'),
    empty: root.querySelector<HTMLElement>('[data-rail-empty]'),
  };
  const sheet = root.querySelector<HTMLDialogElement>('#toc-sheet');
  const sheetOpen = root.querySelector<HTMLButtonElement>('[data-sheet-open]');
  const cleanups: (() => void)[] = [];

  const stored = getJSON<unknown>(readKey, []);
  const read = new Set<string>(Array.isArray(stored) ? stored.filter((x): x is string => typeof x === 'string') : []);

  const paintRead = () => {
    for (const [id, links] of linksFor) {
      const isRead = read.has(id);
      for (const a of links) {
        a.toggleAttribute('data-read', isRead);
        const label = a.querySelector<HTMLElement>('[data-read-label]');
        if (label) label.textContent = isRead ? ' (read)' : '';
      }
    }
    const n = sections.filter((s) => read.has(s.id)).length;
    if (fill) fill.style.width = `${total ? (n / total) * 100 : 0}%`;
    if (count) count.textContent = `${n} of ${total} sections read`;
    if (bar.count) bar.count.textContent = `${n} of ${total} read`;
  };
  paintRead();

  const markRead = (id: string) => {
    if (read.has(id)) return;
    read.add(id);
    setJSON(readKey, [...read]);
    paintRead();
    document.dispatchEvent(new CustomEvent('atlas:read', { detail: { slug, section: id } }));
  };

  // ---------------------------------------------------------------- the rail follows the section in view
  let railHeadings: { h: HTMLElement; a: HTMLAnchorElement }[] = [];
  const buildRail = (section: HTMLElement) => {
    if (!rail.list) return;
    const title = section.querySelector<HTMLElement>('.psec__h');
    if (rail.name && title) rail.name.textContent = headingText(title);
    rail.list.replaceChildren();
    railHeadings = [];
    for (const h of section.querySelectorAll<HTMLElement>('h3[id]')) {
      if (h.getBoundingClientRect().height === 0) continue; // hidden by the reading mode
      const li = document.createElement('li');
      const a = document.createElement('a');
      a.href = `#${h.id}`;
      a.textContent = headingText(h);
      li.append(a);
      rail.list.append(li);
      railHeadings.push({ h, a });
    }
    if (rail.empty) rail.empty.hidden = railHeadings.length > 0;
  };

  const moveMarker = (a: HTMLElement | undefined) => {
    if (!marker || !groups || !a) return;
    const g = groups.getBoundingClientRect();
    const r = a.getBoundingClientRect();
    if (r.height === 0) return;
    marker.style.setProperty('--toc-y', `${r.top - g.top}px`);
    marker.style.setProperty('--toc-h', `${r.height}px`);
    marker.dataset.ready = 'true';
    // Keep the current row in view inside the contents list only; the page itself never moves.
    if (toc && toc.scrollHeight > toc.clientHeight) {
      const t = toc.getBoundingClientRect();
      if (r.top < t.top + 40 || r.bottom > t.bottom - 40) {
        toc.scrollTo({ top: toc.scrollTop + (r.top - t.top) - toc.clientHeight / 2, behavior: 'smooth' });
      }
    }
  };

  let current = '';
  const setCurrent = (id: string) => {
    if (!id || id === current) return;
    current = id;
    root.dataset.currentSection = id;
    for (const [sid, links] of linksFor) {
      for (const a of links) {
        if (sid === id) a.setAttribute('aria-current', 'location');
        else a.removeAttribute('aria-current');
      }
    }
    for (const [sid, el] of sourceLists) el.hidden = sid !== id;
    const section = sections.find((s) => s.id === id);
    if (section) {
      const h = section.querySelector<HTMLElement>('.psec__h');
      if (bar.letter) bar.letter.textContent = id.charAt(0).toUpperCase();
      if (bar.title && h) bar.title.textContent = headingText(h).replace(/^[A-Z]\.\s*/, '');
      buildRail(section);
    }
    moveMarker(railLinks.get(id));
  };

  // ---------------------------------------------------------------- evaluate on scroll
  const seen = new Map<string, number>();
  let jumping = false;
  let frame = 0;
  let dwellTimer = 0;
  const evaluate = () => {
    frame = 0;
    const vh = window.innerHeight || html.clientHeight;
    const probe = vh * 0.3;
    const now = performance.now();
    // The sticky header (and the section bar on small screens) covers the top of the viewport.
    const covered = (parseFloat(getComputedStyle(html).scrollPaddingTop) || 0) + 24;
    // Visual order, not DOM order: STE mode moves section D above C with CSS order, so the
    // section in view is the visible one whose top is closest to the probe from above.
    let active = '';
    let activeTop = -Infinity;
    let first = '';
    let firstTop = Infinity;
    for (const s of sections) {
      const r = s.getBoundingClientRect();
      if (r.height === 0) continue; // hidden by the reading mode
      if (r.top <= probe && r.top > activeTop) {
        activeTop = r.top;
        active = s.id;
      }
      if (r.top < firstTop) {
        firstTop = r.top;
        first = s.id;
      }
      const endVisible = r.top < vh && r.bottom <= vh * 0.95 && r.bottom > covered;
      if (endVisible && !jumping) {
        const t = seen.get(s.id) ?? now;
        seen.set(s.id, t);
        if (now - t >= DWELL_MS) markRead(s.id);
      } else seen.delete(s.id);
    }
    setCurrent(active || first);
    // Subsection in view, for the rail.
    let sub: HTMLAnchorElement | undefined;
    for (const { h, a } of railHeadings) if (h.getBoundingClientRect().top <= probe) sub = a;
    for (const { a } of railHeadings) {
      if (a === sub) a.setAttribute('aria-current', 'location');
      else a.removeAttribute('aria-current');
    }
    // Reading progress line in the section bar.
    if (bar.fill) {
      const max = html.scrollHeight - vh;
      bar.fill.style.transform = `scaleX(${max > 0 ? Math.min(1, window.scrollY / max) : 0})`;
    }
    // A pause re-runs the check, so a section that stays in view gets its read mark.
    window.clearTimeout(dwellTimer);
    if (seen.size) dwellTimer = window.setTimeout(schedule, DWELL_MS + 100);
  };
  const schedule = () => {
    if (!frame) frame = window.requestAnimationFrame(evaluate);
  };
  window.addEventListener('scroll', schedule, { passive: true });
  window.addEventListener('resize', schedule);
  cleanups.push(() => {
    window.removeEventListener('scroll', schedule);
    window.removeEventListener('resize', schedule);
    if (frame) window.cancelAnimationFrame(frame);
    window.clearTimeout(dwellTimer);
  });
  evaluate();

  // ---------------------------------------------------------------- jumps and deep links
  let settleCancel: (() => void) | null = null;
  /**
   * Keeps `target` at the top while content above it changes height (islands hydrating, lazy
   * drawings, fonts); scrolling stays instant meanwhile, so no smooth re-scroll lands short.
   * Any reader input ends it.
   */
  const settle = (target: HTMLElement, ms = SETTLE_MS) => {
    settleCancel?.();
    if (typeof ResizeObserver === 'undefined') return;
    const watched = [root, sectionsEl].filter((el): el is HTMLElement => Boolean(el));
    const heights = new Map(watched.map((el) => [el, el.getBoundingClientRect().height]));
    const realign = () => {
      const off = scrollOffsetFor(target);
      if (Math.abs(target.getBoundingClientRect().top - off) > 8) target.scrollIntoView({ block: 'start', behavior: 'instant' });
    };
    const ro = new ResizeObserver(() => {
      let changed = false;
      for (const el of watched) {
        const h = el.getBoundingClientRect().height;
        if (h !== heights.get(el)) {
          heights.set(el, h);
          changed = true;
        }
      }
      if (changed) realign();
    });
    for (const el of watched) ro.observe(el);
    html.style.scrollBehavior = 'auto';
    const inputs = new AbortController();
    const timer = window.setTimeout(() => {
      realign();
      cancel();
    }, ms);
    const cancel = () => {
      ro.disconnect();
      inputs.abort();
      window.clearTimeout(timer);
      html.style.removeProperty('scroll-behavior');
      if (settleCancel === cancel) settleCancel = null;
    };
    for (const type of ['wheel', 'touchstart', 'keydown', 'pointerdown']) {
      window.addEventListener(type, cancel, { passive: true, signal: inputs.signal });
    }
    settleCancel = cancel;
  };
  cleanups.push(() => settleCancel?.());

  let jumpTimer = 0;
  const endJump = () => {
    jumping = false;
    seen.clear();
    schedule();
  };
  const onScrollEnd = () => {
    if (jumping) {
      window.clearTimeout(jumpTimer);
      jumpTimer = window.setTimeout(endJump, 80);
    }
  };
  window.addEventListener('scrollend', onScrollEnd);
  cleanups.push(() => {
    window.removeEventListener('scrollend', onScrollEnd);
    window.clearTimeout(jumpTimer);
  });

  const onLinkClick = (e: MouseEvent) => {
    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const a = (e.target as Element | null)?.closest?.<HTMLAnchorElement>('a[href^="#"]');
    if (!a || a.hasAttribute('data-cite')) return;
    if (a.getAttribute('aria-disabled') === 'true') {
      e.preventDefault();
      return;
    }
    const id = decodeURIComponent(a.hash.slice(1));
    const target = id ? document.getElementById(id) : null;
    if (!target || !root.contains(target)) return;
    if (sheet?.open && sheet.contains(a)) sheet.close();
    // Runs before the router scrolls to the fragment: a far target is reached at once.
    const far = Math.abs(target.getBoundingClientRect().top) > window.innerHeight * 2;
    if (far) {
      html.style.scrollBehavior = 'auto';
      window.requestAnimationFrame(() => window.requestAnimationFrame(() => html.style.removeProperty('scroll-behavior')));
    }
    jumping = true;
    seen.clear();
    window.clearTimeout(jumpTimer);
    jumpTimer = window.setTimeout(endJump, far ? 400 : 1400);
    window.setTimeout(() => {
      settle(target);
      // Contents links move the keyboard focus to the section heading as well.
      if (a.matches('[data-toc-link], [data-sheet-link]')) {
        const h = target.matches('[data-section]') ? target.querySelector<HTMLElement>('.psec__h') : null;
        if (h) {
          h.setAttribute('tabindex', '-1');
          h.focus({ preventScroll: true });
        }
      }
    }, far ? 30 : 0);
  };
  document.addEventListener('click', onLinkClick, true);
  cleanups.push(() => document.removeEventListener('click', onLinkClick, true));

  if (location.hash) {
    const target = document.getElementById(decodeURIComponent(location.hash.slice(1)));
    if (target && root.contains(target)) settle(target, 3500);
  }

  // ---------------------------------------------------------------- section sheet (small screens)
  const onSheetOpen = () => {
    if (!sheet || sheet.open) return;
    sheet.showModal();
    const cur = sheet.querySelector<HTMLElement>('[aria-current]');
    cur?.scrollIntoView({ block: 'center' });
    (cur ?? sheet.querySelector<HTMLElement>('a'))?.focus({ preventScroll: true });
  };
  const onSheetClick = (e: MouseEvent) => {
    const t = e.target as Element | null;
    if (t === sheet || t?.closest?.('[data-sheet-close]')) sheet?.close();
  };
  sheetOpen?.addEventListener('click', onSheetOpen);
  sheet?.addEventListener('click', onSheetClick);
  cleanups.push(() => {
    sheetOpen?.removeEventListener('click', onSheetOpen);
    sheet?.removeEventListener('click', onSheetClick);
    if (sheet?.open) sheet.close();
  });

  const reset = root.querySelector<HTMLButtonElement>('[data-toc-reset]');
  const onReset = () => {
    read.clear();
    seen.clear();
    setJSON(readKey, []);
    paintRead();
    document.dispatchEvent(new CustomEvent('atlas:read', { detail: { slug } }));
    announce('Read marks cleared.');
  };
  reset?.addEventListener('click', onReset);
  cleanups.push(() => reset?.removeEventListener('click', onReset));

  const onClick = async (e: MouseEvent) => {
    const target = e.target as HTMLElement | null;
    const flag = target?.closest<HTMLElement>('[data-flag-issue]');
    if (flag) {
      const now = new Date().toISOString();
      const text = flagTemplate({
        slug,
        name: flag.dataset.name ?? slug,
        url: `${location.pathname}${current ? `#${current}` : ''}`,
        section: current ? current.charAt(0).toUpperCase() : undefined,
        date: now.slice(0, 10),
      });
      const next = appendFlag(normalizeStore(getJSON<unknown>(NOTES_KEY, {})), slug, text, now);
      setJSON(NOTES_KEY, next);
      root.dataset.notesFocus = `${slug}/flags`; // picked up by the NotesPanel island if it hydrates later
      document.dispatchEvent(new CustomEvent(NOTES_EVENT, { detail: { key: `${slug}/flags` } }));
      announce('A prefilled note was added under Flagged issues in Notes.');
      document.getElementById('t-notes')?.scrollIntoView({ block: 'start' });
      return;
    }
    const copyBtn = target?.closest<HTMLElement>('[data-copy-target]');
    if (copyBtn) {
      const src = document.getElementById(copyBtn.dataset.copyTarget ?? '');
      const text = src?.textContent ?? '';
      try {
        await navigator.clipboard.writeText(text);
        announce('BibTeX copied.');
      } catch {
        const details = src?.closest('details');
        if (details) details.open = true;
        announce('Copy is blocked here. The BibTeX is shown so you can select it.');
      }
    }
  };
  root.addEventListener('click', onClick);
  cleanups.push(() => root.removeEventListener('click', onClick));

  const steCompare = root.querySelector<HTMLDetailsElement>('[data-ste-compare]');
  const onMode = () => {
    const ste = html.dataset.readingMode === 'ste';
    if (steCompare && ste) steCompare.open = true;
    // Section B is hidden in STE mode: its contents links say so and leave the tab order.
    for (const a of linksFor.get('b-explanation') ?? []) {
      if (ste) {
        a.setAttribute('aria-disabled', 'true');
        a.setAttribute('tabindex', '-1');
      } else {
        a.removeAttribute('aria-disabled');
        a.removeAttribute('tabindex');
      }
    }
    if (current) {
      const section = sections.find((s) => s.id === current);
      if (section) buildRail(section);
    }
    schedule();
    window.requestAnimationFrame(() => moveMarker(railLinks.get(current)));
  };
  onMode();
  document.addEventListener('atlas:reading-mode', onMode);
  cleanups.push(() => document.removeEventListener('atlas:reading-mode', onMode));

  // The marker follows layout changes of the contents list (fonts, a resize).
  const onResize = () => moveMarker(railLinks.get(current));
  window.addEventListener('resize', onResize);
  document.fonts?.ready.then(onResize).catch(() => undefined);
  cleanups.push(() => window.removeEventListener('resize', onResize));

  return () => cleanups.forEach((fn) => fn());
}
