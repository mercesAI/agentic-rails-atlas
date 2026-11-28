/**
 * Client script for protocol pages (loaded by layouts/Protocol.astro).
 * - Section in view: aria-current on the contents links (rail and sheet), the sliding marker, the
 *   section bar under 1024 px, and the right rail (subsections and sources of that section).
 * - Right rail: the source list of the section in view is built here (only that one list is in the
 *   DOM) from the section's source numbers (data-sources on the rail), with the titles from the page's
 *   numbered source list (the citation payload when the page has none). From 1280 px wide blocks may
 *   span the rail's column; the rail steps aside (data-yield) while one passes beside it, so it never
 *   covers one (it waits while the reader is using it: keyboard focus or the pointer in it). A rebuild
 *   that changes the rail's height checks the space beside it again before the frame is painted.
 * - Reading line: a thin family-colored line under the site header shows how far down the page the
 *   reader is (wide screens; the section bar carries the same line under 1024 px).
 * - Read progress: a section counts as read once its end has stayed on screen for a moment while
 *   the reader is not jumping; stored as an array of section ids in atlas:read:<slug>; fires `atlas:read`.
 * - Jumps: a far in-page jump is instant (a smooth scroll across a long page is a blur and lets
 *   islands above the target grow during it); after a jump or a deep link the target is kept in
 *   place while content above it settles, until the reader scrolls.
 * - "Flag an issue": appends a prefilled note to atlas:notes and fires `atlas:notes`.
 * - Copy buttons ([data-copy-target]), with a copied state. The contract, for any button on the page:
 *     <button type="button" data-copy-target="ID" data-copy-what="BibTeX">Copy BibTeX</button>
 *   copies the text of the element with id ID. On success the button carries data-copied for
 *   COPIED_MS (protocol.css then shows "Copied" over its label, at the same size) and #proto-live
 *   announces "BibTeX copied." politely. data-copy-what is optional: without it the announcement
 *   names the visible label after "Copy" ("Copy BibTeX"), or says "Copied to the clipboard."
 *   When the clipboard is blocked, an enclosing <details> opens so the text can be selected, and
 *   the announcement says so.
 * - STE mode opens the side-by-side comparison in section D and disables the links to the hidden section B.
 * Safe to call on every astro:page-load; returns a cleanup function.
 */
import { getJSON, setJSON } from '../../../lib/storage';
import { fragmentId } from '../../../lib/url-fragment';
import { scrollOffsetFor } from '../../../lib/shortcuts';
import { parseNumberRuns } from '../../../lib/cite-format';
import { listedSources, loadCitationPayload } from '../../../lib/citation-data';
import { NOTES_EVENT, NOTES_KEY, appendFlag, flagTemplate, normalizeStore, readKey as readKeyFor } from './notes';
import { WIDE_BLOCKS, WIDE_PATH_ATTR } from './wide-blocks';

/** How long a section end must stay on screen before the section counts as read. */
const DWELL_MS = 1500;
/** Keep a jump target in place for this long while content above it settles. */
const SETTLE_MS = 2500;
/** How long a copy button shows its copied state. */
export const COPIED_MS = 1600;
/** Sources of the section in view shown before "Show all n". */
const RAIL_SHOWN = 6;
/**
 * Blocks that may span the right rail's column (lib/wide-blocks.ts, the same list as protocol.css): the
 * data-wide hook and the generic containers.
 */
export { WIDE_BLOCKS };
/** The rail steps aside this far ahead of a wide block (px above and below its own box). */
const YIELD_AHEAD = { above: 48, below: 160 };
/** The rail comes back once the space beside it has been clear this long. */
const YIELD_RETURN_MS = 180;

/** A numbered source of the page, as the citation payload lists it. */
export interface PageSource {
  n: number;
  title: string;
}

/**
 * The page's numbered sources, for the rail. The one place the rail reads citation data: the numbered list the page
 * renders in its footer (#sources) when it has one, which costs no fetch and works offline, else the page's citation
 * payload (inline, or the content-hashed file the build moved it to; lib/citation-data.ts).
 */
export async function loadPageSources(doc: Document = document): Promise<Map<number, PageSource>> {
  const out = new Map<number, PageSource>();
  for (const [n, s] of listedSources(doc)) out.set(n, { n, title: s.title });
  if (out.size) return out;
  try {
    const payload = (await loadCitationPayload(doc)) as { sources?: unknown } | null;
    if (Array.isArray(payload?.sources)) {
      for (const s of payload.sources as Partial<PageSource>[]) {
        if (typeof s?.n === 'number' && typeof s.title === 'string') out.set(s.n, { n: s.n, title: s.title });
      }
    }
  } catch {
    // An unreadable payload leaves the titles out; the rail still lists the numbers.
  }
  return out;
}

let announceTimer = 0;
function announce(text: string): void {
  const live = document.getElementById('proto-live');
  if (!live) return;
  // Clear first, so the same message twice in a row is announced again.
  live.textContent = '';
  window.clearTimeout(announceTimer);
  announceTimer = window.setTimeout(() => {
    live.textContent = text;
  }, 60);
}

/** True when `el` sits in the hidden part of a closed <details> (anywhere but its summary). */
function inClosedDetails(el: Element): boolean {
  for (let d = el.parentElement?.closest('details'); d; d = d.parentElement?.closest('details')) {
    if (!(d as HTMLDetailsElement).open && !el.closest('summary')?.parentElement?.isSameNode(d)) return true;
  }
  return false;
}

/** True for an element that draws a box of its own (a fill, a border or a shadow). */
function drawsBox(el: HTMLElement): boolean {
  const cs = getComputedStyle(el);
  if (cs.display === 'contents' || cs.display === 'none') return false;
  const fill = cs.backgroundColor !== 'transparent' && !/rgba\([^)]*,\s*0\)$/.test(cs.backgroundColor);
  const border = ['Top', 'Right', 'Bottom', 'Left'].some(
    (side) => parseFloat(cs.getPropertyValue(`border-${side.toLowerCase()}-width`)) > 0 && cs.getPropertyValue(`border-${side.toLowerCase()}-style`) !== 'none',
  );
  return fill || border || cs.backgroundImage !== 'none' || cs.boxShadow !== 'none';
}

/** Parts of a heading that are not its visible title: copy buttons, screen-reader text and counts. */
const HEADING_EXTRAS = '.copy-link, .sr-only, .list-count';

/** A heading's visible title, as the rail and the section bar repeat it (without its count or hidden words). */
export function headingText(h: Element): string {
  let out = '';
  const walk = (n: Node) => {
    if (n.nodeType === 3) out += n.textContent ?? '';
    else if (n.nodeType === 1 && !(n as Element).matches(HEADING_EXTRAS)) n.childNodes.forEach(walk);
  };
  h.childNodes.forEach(walk);
  return out.replace(/\s+/g, ' ').trim();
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
  const toc = root.querySelector<HTMLElement>('[data-toc]');
  const groups = toc?.querySelector<HTMLElement>('[data-toc-groups]') ?? null;
  const marker = toc?.querySelector<HTMLElement>('[data-toc-marker]') ?? null;
  const fill = root.querySelector<HTMLElement>('[data-toc-fill]');
  const count = root.querySelector<HTMLElement>('[data-toc-count]');
  const barEl = root.querySelector<HTMLElement>('[data-proto-bar]');
  const bar = {
    letter: root.querySelector<HTMLElement>('[data-bar-letter]'),
    title: root.querySelector<HTMLElement>('[data-bar-title]'),
    count: root.querySelector<HTMLElement>('[data-bar-count]'),
    fill: root.querySelector<HTMLElement>('[data-bar-fill]'),
  };
  const rail = {
    aside: root.querySelector<HTMLElement>('.proto__right'),
    inner: root.querySelector<HTMLElement>('.proto__right-inner'),
    name: root.querySelector<HTMLElement>('[data-rail-name]'),
    list: root.querySelector<HTMLOListElement>('[data-rail-headings]'),
    empty: root.querySelector<HTMLElement>('[data-rail-empty]'),
  };
  const readLine = root.querySelector<HTMLElement>('[data-readline-fill]');
  const railSources = root.querySelector<HTMLElement>('[data-section-sources-root]');
  const railSourcesBody = railSources?.querySelector<HTMLElement>('[data-sec-sources-body]') ?? null;
  const parseAttr = (value: string | undefined): Record<string, string> => {
    try {
      const v = JSON.parse(value ?? '{}') as unknown;
      return v && typeof v === 'object' ? (v as Record<string, string>) : {};
    } catch {
      return {};
    }
  };
  const sectionNumbers = parseAttr(railSources?.dataset.sources);
  const emptyNotes = parseAttr(railSources?.dataset.notes);
  let pageSources: Promise<Map<number, PageSource>> | null = null;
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

  // The sources of the section in view, built from its numbers and the page's citation payload.
  const make = <K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text?: string): HTMLElementTagNameMap[K] => {
    const el = document.createElement(tag);
    el.className = className;
    if (text !== undefined) el.textContent = text;
    return el;
  };
  const sourceItems = (ns: number[], titles: Map<number, PageSource>, start: number): HTMLOListElement => {
    const ol = make('ol', 'sec-sources__list');
    if (start > 1) ol.start = start;
    for (const n of ns) {
      const li = document.createElement('li');
      const a = document.createElement('a');
      a.href = `#src-${n}`;
      a.append(make('span', 'sec-sources__n', String(n)), ' ', make('span', 'sec-sources__t', titles.get(n)?.title ?? `Source ${n}`));
      li.append(a);
      ol.append(li);
    }
    return ol;
  };
  let sourcesFor = '';
  const buildSources = async (section: HTMLElement) => {
    if (!railSourcesBody || sourcesFor === section.id) return;
    const id = section.id;
    sourcesFor = id;
    const ns = parseNumberRuns(sectionNumbers[id] ?? '');
    const titles = ns.length ? await (pageSources ??= loadPageSources()) : new Map<number, PageSource>();
    if (sourcesFor !== id) return; // the reader moved on to another section meanwhile
    const h = section.querySelector<HTMLElement>('.psec__h');
    const name = make('p', 'sec-sources__name');
    name.append(make('span', 'sec-sources__letter', id.charAt(0).toUpperCase()), ` ${h ? headingText(h).replace(/^[A-Z]\.\s*/, '') : ''} `);
    const count = make('span', 'sec-sources__count', String(ns.length));
    count.append(make('span', 'sr-only', ns.length === 1 ? ' source' : ' sources'));
    name.append(count);
    const parts: Node[] = [name];
    if (!ns.length) parts.push(make('p', 'sec-sources__empty', emptyNotes[id] ?? 'No sources cited in this section.'));
    else {
      parts.push(sourceItems(ns.slice(0, RAIL_SHOWN), titles, 1));
      if (ns.length > RAIL_SHOWN) {
        // The rest is built when the disclosure first opens, so a closed rail stays a few nodes.
        const more = make('details', 'disclosure sec-sources__more');
        const summary = make('summary', '', `Show all ${ns.length}`);
        const fill = () => {
          if (more.childElementCount === 1) more.append(sourceItems(ns.slice(RAIL_SHOWN), titles, RAIL_SHOWN + 1));
        };
        // A click on the summary runs before the disclosure opens, so the list is there in the first frame.
        summary.addEventListener('click', fill);
        more.addEventListener('toggle', () => more.open && fill());
        more.append(summary);
        parts.push(more);
      }
    }
    railSourcesBody.replaceChildren(...parts);
    // The rail has a new height now; check the space beside it before this frame is painted, so a rail that grew over
    // the top of a wide block steps aside at once instead of a frame later (the resize observer's check comes then).
    checkRail(sectionsNearScreen());
  };

  // ---------------------------------------------------------------- the rail steps aside for wide blocks
  /**
   * Marks every wrapper between a section and an outermost wide block with data-wide-path, so protocol.css widens it
   * with the block. The build has marked the wrappers in the HTML already; this covers blocks that islands render
   * later (and the development server, which serves pages unmarked). Only missing marks are written.
   */
  const markWidePaths = () => {
    for (const el of sectionsEl?.querySelectorAll<HTMLElement>(WIDE_BLOCKS) ?? []) {
      if (el.parentElement?.closest(WIDE_BLOCKS)) continue;
      for (let p = el.parentElement; p && p !== sectionsEl && !p.hasAttribute('data-section'); p = p.parentElement) {
        if (!p.hasAttribute(WIDE_PATH_ATTR)) p.setAttribute(WIDE_PATH_ATTR, '');
      }
    }
  };
  markWidePaths();
  /** Wide blocks per section: the outermost wide blocks, and the widened wrappers that draw a box. */
  let wideBySection: Map<HTMLElement, HTMLElement[]> | null = null;
  const collectWide = () => {
    markWidePaths();
    const map = new Map<HTMLElement, HTMLElement[]>();
    const add = (el: HTMLElement) => {
      const s = el.closest<HTMLElement>('[data-section]');
      if (s) map.set(s, [...(map.get(s) ?? []), el]);
    };
    for (const el of sectionsEl?.querySelectorAll<HTMLElement>(WIDE_BLOCKS) ?? []) {
      if (!el.parentElement?.closest(WIDE_BLOCKS)) add(el);
    }
    for (const el of sectionsEl?.querySelectorAll<HTMLElement>(`[${WIDE_PATH_ATTR}]`) ?? []) {
      if (drawsBox(el)) add(el);
    }
    wideBySection = map;
  };
  // Collect again when a wide block comes or goes (an island renders); text and drawings inside one do not count.
  const touchesWide = (n: Node) => n instanceof Element && (n.matches(WIDE_BLOCKS) || n.querySelector(WIDE_BLOCKS) !== null);
  const wideObserver =
    typeof MutationObserver === 'undefined' || !sectionsEl
      ? null
      : new MutationObserver((records) => {
          if (records.some((r) => [...r.addedNodes, ...r.removedNodes].some(touchesWide))) wideBySection = null;
        });
  if (sectionsEl) wideObserver?.observe(sectionsEl, { childList: true, subtree: true });
  cleanups.push(() => wideObserver?.disconnect());

  // '' shown; 'soft' fading out because a wide block is close; 'now' hidden at once because one is beside it.
  let yieldState: '' | 'soft' | 'now' = '';
  let clearSince = 0;
  let returnTimer = 0;
  const setYield = (state: '' | 'soft' | 'now') => {
    if (!rail.aside || state === yieldState) return;
    // Never hide the rail while the reader is using it (keyboard focus or the pointer in it, for example right
    // after opening its full list); it steps aside once they leave it.
    if (state && (rail.inner?.querySelector(':focus-visible') || rail.inner?.matches(':hover'))) return;
    yieldState = state;
    if (state) rail.aside.dataset.yield = state;
    else delete rail.aside.dataset.yield;
  };
  /** The visible sections on screen or within the step-aside distance of it, with their boxes. */
  const sectionsNearScreen = () => {
    const vh = window.innerHeight || html.clientHeight;
    const out: { s: HTMLElement; r: DOMRect }[] = [];
    for (const s of sections) {
      const r = s.getBoundingClientRect();
      if (r.height && r.bottom > -YIELD_AHEAD.above && r.top < vh + YIELD_AHEAD.below) out.push({ s, r });
    }
    return out;
  };
  /** Checks the space beside the rail against the wide blocks of the sections on screen. */
  const checkRail = (onScreen: { s: HTMLElement; r: DOMRect }[]) => {
    if (!rail.aside || !rail.inner || rail.aside.offsetParent === null) return; // no rail under 1280 px
    if (!wideBySection) collectWide();
    const box = rail.inner.getBoundingClientRect();
    const reach = { top: box.top - YIELD_AHEAD.above, bottom: box.bottom + YIELD_AHEAD.below };
    const left = rail.aside.getBoundingClientRect().left;
    let beside = false;
    let close = false;
    for (const { s, r } of onScreen) {
      if (r.bottom < reach.top || r.top > reach.bottom) continue;
      for (const el of wideBySection?.get(s) ?? []) {
        const b = el.getBoundingClientRect();
        if (!b.height || b.right <= left + 1) continue; // hidden by the reading mode, or short of the rail's column
        if (inClosedDetails(el)) continue; // a closed disclosure keeps a box for its hidden content
        if (b.bottom > box.top && b.top < box.bottom) beside = true;
        else if (b.bottom > reach.top && b.top < reach.bottom) close = true;
      }
    }
    window.clearTimeout(returnTimer);
    if (beside || close) {
      clearSince = 0;
      if (beside) setYield('now');
      else if (!yieldState) setYield('soft');
      return;
    }
    if (!yieldState) return;
    // Clear again: come back once it has stayed clear for a moment, so a short gap does not flicker.
    const t = performance.now();
    if (!clearSince) clearSince = t;
    if (t - clearSince >= YIELD_RETURN_MS) {
      clearSince = 0;
      setYield('');
    } else returnTimer = window.setTimeout(() => schedule(), YIELD_RETURN_MS - (t - clearSince) + 16);
  };
  cleanups.push(() => window.clearTimeout(returnTimer));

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
        const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        toc.scrollTo({ top: toc.scrollTop + (r.top - t.top) - toc.clientHeight / 2, behavior: calm ? 'instant' : 'smooth' });
      }
    }
  };

  let current = '';
  let sourcesBuilt: Promise<void> = Promise.resolve();
  /** The page footer (the numbered source list): no section is current while the reader is in it. */
  const footer = root.querySelector<HTMLElement>('.proto__footer');
  const FOOTER = '#footer';
  const setCurrent = (id: string) => {
    if (!id || id === current) return;
    const fromFooter = current === FOOTER;
    current = id;
    if (id === FOOTER) {
      // Past the last section: no contents row, rail or bar title claims a section; the bar names the source list.
      delete root.dataset.currentSection;
      for (const links of linksFor.values()) for (const a of links) a.removeAttribute('aria-current');
      if (marker) delete marker.dataset.ready;
      if (bar.letter) bar.letter.textContent = '';
      const footerHeading = footer?.querySelector<HTMLElement>('h2');
      if (bar.title) bar.title.textContent = (footerHeading && headingText(footerHeading)) || 'Sources';
      rail.aside?.setAttribute('data-at-footer', '');
      return;
    }
    if (fromFooter) rail.aside?.removeAttribute('data-at-footer');
    root.dataset.currentSection = id;
    for (const [sid, links] of linksFor) {
      for (const a of links) {
        if (sid === id) a.setAttribute('aria-current', 'location');
        else a.removeAttribute('aria-current');
      }
    }
    const section = sections.find((s) => s.id === id);
    if (section) {
      const h = section.querySelector<HTMLElement>('.psec__h');
      if (bar.letter) bar.letter.textContent = id.charAt(0).toUpperCase();
      if (bar.title && h) bar.title.textContent = headingText(h).replace(/^[A-Z]\.\s*/, '');
      buildRail(section);
      sourcesBuilt = buildSources(section);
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
    // The header (and the section bar on small screens) covers the top of the viewport: the scroll offset of a section.
    const covered = (sections[0] ? scrollOffsetFor(sections[0]) : parseFloat(getComputedStyle(html).scrollPaddingTop) || 0) + 24;
    // Visual order, not DOM order: STE mode moves section D above C with CSS order, so the
    // section in view is the visible one whose top is closest to the probe from above.
    let active = '';
    let activeTop = -Infinity;
    let first = '';
    let firstTop = Infinity;
    const onScreen: { s: HTMLElement; r: DOMRect }[] = [];
    for (const s of sections) {
      const r = s.getBoundingClientRect();
      if (r.height === 0) continue; // hidden by the reading mode
      if (r.bottom > -YIELD_AHEAD.above && r.top < vh + YIELD_AHEAD.below) onScreen.push({ s, r });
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
    // In the page footer (its top above the probe) no section is current.
    const inFooter = footer ? footer.getBoundingClientRect().top <= probe : false;
    setCurrent(inFooter ? FOOTER : active || first);
    // Under 1024 px the section bar repeats the section title only once the section's own heading has gone under it;
    // while that heading is still on screen below the bar, the bar just says Contents.
    if (barEl && barEl.offsetParent !== null) {
      const cur = sections.find((s) => s.id === current)?.querySelector<HTMLElement>('.psec__h');
      const below = cur ? cur.getBoundingClientRect().top >= barEl.getBoundingClientRect().bottom - 4 : false;
      barEl.toggleAttribute('data-heading-shown', below && !inFooter);
    }
    // Subsection in view, for the rail.
    let sub: HTMLAnchorElement | undefined;
    for (const { h, a } of railHeadings) if (h.getBoundingClientRect().top <= probe) sub = a;
    for (const { a } of railHeadings) {
      if (a === sub) a.setAttribute('aria-current', 'location');
      else a.removeAttribute('aria-current');
    }
    // Reading position: the line under the site header (wide screens) and the one in the section bar. Written after
    // the rail check has read its boxes, so the style change does not force a layout in the middle of the frame.
    const max = html.scrollHeight - vh;
    const progress = `scaleX(${max > 0 ? Math.min(1, Math.max(0, window.scrollY / max)) : 0})`;
    checkRail(onScreen);
    if (bar.fill) bar.fill.style.transform = progress;
    if (readLine) readLine.style.transform = progress;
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
  // The rail is filled for the section in view before it shows (protocol.css keeps it hidden until data-ready), so
  // filling it after load never moves anything on screen; it fades in once its sources are listed.
  void sourcesBuilt.catch(() => undefined).finally(() => rail.inner?.setAttribute('data-ready', ''));

  // ---------------------------------------------------------------- jumps and deep links
  let settleCancel: (() => void) | null = null;
  /**
   * Keeps `target` at the top while content above it changes height (islands hydrating, lazy
   * drawings, fonts); scrolling stays instant meanwhile, so no smooth re-scroll lands short.
   * Any reader input ends it.
   */
  const settle = (target: HTMLElement, ms = SETTLE_MS, alignNow = false) => {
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
    // A deep link: content above the target may have grown between the router's jump and this call (no resize is
    // reported for that), so the target is put back in place at once, unless the reader has moved meanwhile.
    if (alignNow) window.requestAnimationFrame(() => settleCancel === cancel && realign());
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
    const id = fragmentId(a.hash);
    const target = id ? document.getElementById(id) : null;
    if (!target || !root.contains(target)) return;
    if (sheet?.open && sheet.contains(a)) sheet.close();
    // Runs before the router scrolls to the fragment. Scrolling is instant by default (global.css), so a far target
    // is reached at once; a near one (within two screens) glides there, unless the reader asks for reduced motion.
    const far = Math.abs(target.getBoundingClientRect().top) > window.innerHeight * 2;
    if (!far && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      html.style.scrollBehavior = 'smooth';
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
    const target = document.getElementById(fragmentId(location.hash));
    if (target && root.contains(target)) settle(target, 3500, true);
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
      // What was copied, for the announcement: data-copy-what, or the visible label after "Copy" ("Copy BibTeX").
      const label = Array.from(copyBtn.childNodes)
        .filter((n) => !(n instanceof HTMLElement && n.classList.contains('sr-only')))
        .map((n) => n.textContent ?? '')
        .join('')
        .trim();
      const what = copyBtn.dataset.copyWhat?.trim() || (/^copy\s+\S/i.test(label) ? label.replace(/^copy\s+/i, '') : '');
      try {
        if (!src) throw new Error('nothing to copy');
        await navigator.clipboard.writeText(src.textContent ?? '');
        markCopied(copyBtn);
        announce(what ? `${what} copied.` : 'Copied to the clipboard.');
      } catch {
        const details = src?.closest('details');
        if (details) details.open = true;
        announce(`Copy is blocked here.${details ? ` The ${what || 'text'} is shown so you can select it.` : ''}`);
      }
    }
  };
  root.addEventListener('click', onClick);
  cleanups.push(() => root.removeEventListener('click', onClick));

  // Copied state of a copy button: data-copied for COPIED_MS; a second copy restarts it.
  const copiedTimers = new Map<HTMLElement, number>();
  const markCopied = (btn: HTMLElement) => {
    window.clearTimeout(copiedTimers.get(btn));
    btn.setAttribute('data-copied', '');
    copiedTimers.set(
      btn,
      window.setTimeout(() => {
        btn.removeAttribute('data-copied');
        copiedTimers.delete(btn);
      }, COPIED_MS),
    );
  };
  cleanups.push(() => {
    for (const [btn, t] of copiedTimers) {
      window.clearTimeout(t);
      btn.removeAttribute('data-copied');
    }
    copiedTimers.clear();
  });

  // Keyboard focus leaving the rail lets it step aside if a wide block is beside it.
  const onRailFocusOut = () => window.requestAnimationFrame(() => schedule());
  rail.inner?.addEventListener('focusout', onRailFocusOut);
  rail.inner?.addEventListener('pointerleave', onRailFocusOut);
  cleanups.push(() => {
    rail.inner?.removeEventListener('focusout', onRailFocusOut);
    rail.inner?.removeEventListener('pointerleave', onRailFocusOut);
  });
  // The space beside the rail changes without a scroll too: the rail grows (its full list opens), or content
  // grows above or beside it (an island hydrates, a drawing loads). Check again then.
  if (typeof ResizeObserver !== 'undefined') {
    const sizes = new ResizeObserver(() => schedule());
    for (const el of [rail.inner, sectionsEl]) if (el) sizes.observe(el);
    cleanups.push(() => sizes.disconnect());
  }

  const steCompare = root.querySelector<HTMLDetailsElement>('[data-ste-compare]');
  // STE mode shows section D right after A (as on the page). The contents rows move in the DOM as well as on
  // screen, so the keyboard order matches what is shown; outside STE, D goes back after C.
  const placeSteRow = (ste: boolean) => {
    for (const list of root.querySelectorAll<HTMLOListElement>('.toc__list')) {
      const row = (id: string) => list.querySelector(`[data-toc-link="${id}"], [data-sheet-link="${id}"]`)?.closest('li');
      const a = row('a-tldr');
      const c = row('c-diagrams');
      const d = row('d-ste');
      if (!a || !d) continue;
      if (ste && a.nextElementSibling !== d) a.after(d);
      else if (!ste && c && c.nextElementSibling !== d) c.after(d);
    }
  };
  const onMode = () => {
    const ste = html.dataset.readingMode === 'ste';
    if (steCompare && ste) steCompare.open = true;
    placeSteRow(ste);
    // The mode shows other blocks (Spec-deep plates draw a box only in their mode): collect the wide ones again.
    wideBySection = null;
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
      if (section) {
        buildRail(section);
        checkRail(sectionsNearScreen());
      }
    }
    schedule();
    window.requestAnimationFrame(() => moveMarker(railLinks.get(current)));
  };
  onMode();
  document.addEventListener('atlas:reading-mode', onMode);
  cleanups.push(() => document.removeEventListener('atlas:reading-mode', onMode));

  // The contents list fades at its foot while rows wait below (protocol.css, data-more), so a list taller than the
  // screen shows that it scrolls.
  const markTocMore = () => {
    if (toc) toc.toggleAttribute('data-more', toc.scrollHeight - toc.scrollTop - toc.clientHeight > 4);
  };
  toc?.addEventListener('scroll', markTocMore, { passive: true });
  markTocMore();
  cleanups.push(() => toc?.removeEventListener('scroll', markTocMore));

  // The marker follows layout changes of the contents list (fonts, a resize).
  const onResize = () => {
    moveMarker(railLinks.get(current));
    markTocMore();
  };
  window.addEventListener('resize', onResize);
  document.fonts?.ready.then(onResize).catch(() => undefined);
  cleanups.push(() => window.removeEventListener('resize', onResize));

  return () => cleanups.forEach((fn) => fn());
}
