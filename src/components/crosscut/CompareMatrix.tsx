/**
 * Compare matrix controls: filters by dimension group, protocol and text, a
 * details switch, and a line that says which protocol columns are out of view. The matrix itself is static HTML
 * (MatrixTable, rendered on the server into the frame `frameId`); this island filters it in place, so the page
 * carries every cell once and none in the island's props.
 */
import { useCallback, useEffect, useId, useMemo, useRef, useState, type MouseEvent } from 'react';
import { normalize } from './lib/compare';
import type { ProtocolInfo } from './lib/protocols';
import { joinNames, SearchField, ToggleChip } from './parts';
import { toggleInSet } from '../../lib/set-toggle';

export interface CompareMatrixProps {
  protocols: ProtocolInfo[];
  /** Dimension groups in display order, with how many dimensions each holds. */
  groups: { id: string; label: string; count: number }[];
  /** Number of dimensions in the matrix. */
  total: number;
  /** Id of the scroll frame that holds the server-rendered table. */
  frameId: string;
  /** Slugs of the protocols without cells (their columns read "in progress"). */
  inProgress: string[];
}

interface ViewState {
  /** False until the frame has been measured: the server markup holds a general hint and the pager, so the line under
   * the toolbar keeps its height when the island hydrates (on phones the matrix never fits its frame). */
  measured: boolean;
  fits: boolean;
  atStart: boolean;
  atEnd: boolean;
  right: string[];
  left: string[];
  inView: number;
}

const START: ViewState = { measured: false, fits: false, atStart: true, atEnd: false, right: [], left: [], inView: 0 };
const sameView = (a: ViewState, b: ViewState) =>
  a.measured === b.measured &&
  a.fits === b.fits &&
  a.atStart === b.atStart &&
  a.atEnd === b.atEnd &&
  a.inView === b.inView &&
  a.right.join() === b.right.join() &&
  a.left.join() === b.left.join();

/** Rows of the static table, read once: each dimension row with its label and its cells' text per protocol. */
interface RowIndex {
  row: HTMLTableRowElement;
  group: string;
  label: string;
  text: Map<string, string>;
}

const reduceMotion = () => typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

export default function CompareMatrix({ protocols, groups, total, frameId, inProgress }: CompareMatrixProps) {
  const uid = useId();
  const [groupSel, setGroupSel] = useState<Set<string>>(new Set());
  const [protoSel, setProtoSel] = useState<Set<string>>(new Set(protocols.map((p) => p.slug)));
  const [query, setQuery] = useState('');
  const [showDetail, setShowDetail] = useState(true);
  /** Phones: the chip rows fold behind a Filters button. */
  const [open, setOpen] = useState(false);
  const [shown, setShown] = useState(total);
  const [view, setView] = useState<ViewState>(START);
  const rows = useRef<RowIndex[] | null>(null);
  const groupRows = useRef<HTMLTableRowElement[]>([]);

  const frame = () => (typeof document === 'undefined' ? null : document.getElementById(frameId));

  // Read the static table once.
  const index = useCallback((): RowIndex[] => {
    if (rows.current) return rows.current;
    const table = frame()?.querySelector('table');
    if (!table) return [];
    groupRows.current = [...table.querySelectorAll<HTMLTableRowElement>('tbody tr.cc-group')];
    rows.current = [...table.querySelectorAll<HTMLTableRowElement>('tbody tr[data-dim]')].map((row) => {
      const text = new Map<string, string>();
      for (const td of row.querySelectorAll<HTMLElement>('td[data-slug]')) {
        const value = td.querySelector('.cc-cell__value')?.textContent ?? '';
        const detail = td.querySelector('.cc-cell__detail')?.textContent ?? '';
        text.set(td.dataset.slug ?? '', normalize(`${value} ${detail}`));
      }
      return { row, group: row.dataset.group ?? '', label: normalize(row.querySelector('th')?.textContent ?? ''), text };
    });
    return rows.current;
  }, [frameId]);

  // Apply the filters to the static table.
  useEffect(() => {
    const table = frame()?.querySelector<HTMLTableElement>('table');
    if (!table) return;
    const q = normalize(query);
    let count = 0;
    const visibleGroups = new Set<string>();
    for (const r of index()) {
      let ok = groupSel.size === 0 || groupSel.has(r.group);
      if (ok && q) ok = r.label.includes(q) || [...protoSel].some((s) => r.text.get(s)?.includes(q));
      r.row.hidden = !ok;
      if (ok) {
        count += 1;
        visibleGroups.add(r.group);
      }
    }
    for (const g of groupRows.current) {
      g.hidden = !visibleGroups.has(g.dataset.group ?? '');
      // A group row spans the visible columns only: a wider span would add empty columns to the table.
      const th = g.querySelector('th');
      if (th) th.colSpan = protoSel.size + 1;
    }
    for (const cell of table.querySelectorAll<HTMLElement>('[data-slug]')) cell.hidden = !protoSel.has(cell.dataset.slug ?? '');
    table.style.setProperty('--cc-cols', String(protoSel.size));
    table.dataset.details = showDetail ? 'on' : 'off';
    setShown(count);
  }, [groupSel, protoSel, query, showDetail, index]);

  // Which protocol columns are out of view, whether the table fits its frame, and the edge fades.
  useEffect(() => {
    const el = frame();
    const table = el?.querySelector('table');
    if (!el || !table) return;
    const wrap = el.parentElement;
    let raf = 0;
    const measure = () => {
      raf = 0;
      const fr = el.getBoundingClientRect();
      const stub = table.querySelector('thead th');
      const left = fr.left + el.clientLeft + (stub?.getBoundingClientRect().width ?? 0);
      const right = fr.left + el.clientLeft + el.clientWidth;
      const next: ViewState = { ...START, measured: true, right: [], left: [] };
      next.fits = table.getBoundingClientRect().width <= el.clientWidth + 1;
      next.atStart = el.scrollLeft <= 1;
      next.atEnd = el.scrollLeft + el.clientWidth >= el.scrollWidth - 1;
      // A column counts as in view only when it shows whole: the hint names every one that is cut.
      for (const th of table.querySelectorAll<HTMLElement>('thead th[data-slug]:not([hidden])')) {
        const r = th.getBoundingClientRect();
        const seen = Math.min(r.right, right) - Math.max(r.left, left);
        if (seen >= r.width - 1) next.inView += 1;
        else (r.left + r.width / 2 > (left + right) / 2 ? next.right : next.left).push(th.dataset.name ?? '');
      }
      if (wrap) {
        wrap.toggleAttribute('data-fits', next.fits);
        wrap.toggleAttribute('data-at-start', next.atStart);
        wrap.toggleAttribute('data-at-end', next.atEnd);
      }
      // The frame is a tab stop (to scroll it from the keyboard) only while it scrolls one way or the other; the
      // server markup keeps it one for readers without scripting. Focus inside keeps it until it leaves.
      const scrolls = el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1;
      if (scrolls) el.setAttribute('tabindex', '0');
      else if (!el.contains(document.activeElement)) el.removeAttribute('tabindex');
      // The sticky header row's height, for the frame's scroll-padding (crosscut.css).
      const head = table.querySelector('thead');
      if (head) el.style.setProperty('--cc-mx-head', `${Math.ceil(head.getBoundingClientRect().height)}px`);
      setView((prev) => (sameView(prev, next) ? prev : next));
    };
    const schedule = () => {
      if (!raf) raf = requestAnimationFrame(measure);
    };
    // The browser scrolls a focused element only when it is wholly out of view, so a marker half under the sticky
    // header row or dimension column would stay there: bring it fully into the frame's padded view (crosscut.css).
    const onFocus = (e: FocusEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && t !== el && el.contains(t)) t.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    };
    schedule();
    el.addEventListener('scroll', schedule, { passive: true });
    el.addEventListener('focusin', onFocus);
    const ro = new ResizeObserver(schedule);
    ro.observe(el);
    ro.observe(table);
    return () => {
      el.removeEventListener('scroll', schedule);
      el.removeEventListener('focusin', onFocus);
      ro.disconnect();
      if (raf) cancelAnimationFrame(raf);
    };
  }, [frameId, protoSel, showDetail]);

  /** Moves the matrix sideways by about one protocol column. */
  const page = (dir: 1 | -1) => {
    const el = frame();
    const col = el?.querySelector<HTMLElement>('thead th[data-slug]:not([hidden])');
    if (!el || !col) return;
    el.scrollBy({ left: dir * col.getBoundingClientRect().width, behavior: reduceMotion() ? 'auto' : 'smooth' });
  };

  const filtered = groupSel.size > 0 || protoSel.size < protocols.length || query.trim() !== '';
  const chipFilters = groupSel.size + (protocols.length - protoSel.size);
  const active = chipFilters + (query.trim() ? 1 : 0);
  const reset = () => {
    setGroupSel(new Set());
    setProtoSel(new Set(protocols.map((p) => p.slug)));
    setQuery('');
  };
  // The empty state's button goes away with the filters, so a keyboard press on it moves focus to the search field
  // (a pointer press leaves focus alone: no keyboard pops up on a phone).
  const resetFromEmpty = (e: MouseEvent<HTMLButtonElement>) => {
    reset();
    if (e.detail === 0) document.getElementById(`${uid}-q`)?.focus();
  };
  const progress = useMemo(() => new Set(inProgress), [inProgress]);
  const hint = !view.measured
    ? 'Scroll sideways for more protocols.'
    : view.fits || (view.right.length === 0 && view.left.length === 0)
      ? ''
      : view.right.length > 4
        ? `Scroll sideways for ${view.right.length} more protocols.`
        : view.right.length > 0
          ? `Scroll sideways for ${joinNames(view.right)}.`
          : `Scroll back for ${joinNames(view.left)}.`;

  return (
    <div className="cc-mx__controls">
      <div className="cc-toolbar" role="group" aria-label="Compare matrix filters" data-open={open ? '' : undefined}>
        <div className="cc-toolbar__row cc-toolbar__row--dock">
          <SearchField
            id={`${uid}-q`}
            label={
              <>
                Search<span className="sr-only"> cells</span>
              </>
            }
            value={query}
            onChange={setQuery}
            placeholder="Search cells: SD-JWT, refunds, USDC"
          />
          <div className="cc-toolbar__end">
            <button type="button" className="btn btn--sm cc-filters-btn" aria-expanded={open} aria-controls={`${uid}-chips`} onClick={() => setOpen(!open)}>
              Filters{chipFilters > 0 ? ` (${chipFilters})` : ''}
            </button>
            <ToggleChip pressed={showDetail} onToggle={() => setShowDetail(!showDetail)}>
              Details
            </ToggleChip>
            {/* aria-disabled, not disabled: the button keeps focus after it resets everything (a disabled button drops it). */}
            <button type="button" className="btn btn--ghost btn--sm cc-reset" onClick={() => filtered && reset()} aria-disabled={!filtered}>
              Reset<span className="cc-reset__more"> filters</span>
              {active > 0 ? ` (${active})` : ''}
            </button>
          </div>
        </div>
        <div className="cc-toolbar__chips" id={`${uid}-chips`}>
          <div className="cc-chips" role="group" aria-labelledby={`${uid}-gl`}>
            <span className="cc-chips__label" id={`${uid}-gl`}>
              Groups
            </span>
            <div className="cc-chips__list">
              {groups.map((g) => (
                <ToggleChip key={g.id} pressed={groupSel.has(g.id)} onToggle={() => setGroupSel(toggleInSet(groupSel, g.id))} count={g.count}>
                  {g.label}
                </ToggleChip>
              ))}
            </div>
          </div>
          <div className="cc-chips" role="group" aria-labelledby={`${uid}-pl`}>
            <span className="cc-chips__label" id={`${uid}-pl`}>
              Protocols
            </span>
            <div className="cc-chips__list">
              {protocols.map((p) => (
                <ToggleChip key={p.slug} family={p.family} pressed={protoSel.has(p.slug)} onToggle={() => setProtoSel(toggleInSet(protoSel, p.slug))}>
                  {p.short}
                  {progress.has(p.slug) && <span className="sr-only"> (in progress)</span>}
                </ToggleChip>
              ))}
            </div>
          </div>
        </div>
      </div>
      <div className="cc-mx__status">
        <p className="cc-count" aria-live="polite">
          Showing {shown} of {total} dimensions for {protoSel.size} of {protocols.length} protocols.
        </p>
        {hint && (
          <p className="cc-mx__hint" data-pending={view.measured ? undefined : ''}>
            {hint}
          </p>
        )}
        {hint && (
          <span className="cc-mx__pager">
            <button type="button" className="btn btn--sm cc-mx__page" onClick={() => !view.atStart && page(-1)} aria-disabled={view.atStart} aria-label="Earlier columns">
              <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" focusable="false"><path d="M10 3.5 5.5 8l4.5 4.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" /></svg>
            </button>
            <button type="button" className="btn btn--sm cc-mx__page" onClick={() => !view.atEnd && page(1)} aria-disabled={view.atEnd} aria-label="Later columns">
              <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" focusable="false"><path d="m6 3.5 4.5 4.5L6 12.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" /></svg>
            </button>
          </span>
        )}
      </div>
      {shown === 0 && (
        <div className="card cc-empty" role="status">
          <p>No dimension matches these filters. Clear the search text or reset the filters.</p>
          <p>
            <button type="button" className="btn btn--sm" onClick={resetFromEmpty}>
              Reset filters
            </button>
          </p>
        </div>
      )}
    </div>
  );
}
