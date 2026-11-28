/**
 * Controls map: the 14 controls by protocol. The grid itself is static HTML (ControlsGrid,
 * passed in as children), tinted by support level with a mark and the word in every cell. This island adds the
 * filters (highlight a support level, show or hide protocols) and the detail panel: beside the grid from 1200 px,
 * a sheet at the bottom of the screen below that, shown only while a cell is selected. The panel gives the cell's
 * note and sources (from the template beside the cell), what the control is, and where an independent controls
 * layer fits. The sheet covers the lower half of the grid, so opening it moves focus to its heading, and focus that
 * leaves it for the page closes it (Escape and Close return focus to the cell): a focused cell is never under it.
 */
import { useEffect, useId, useMemo, useRef, useState, type FocusEvent as ReactFocusEvent, type ReactNode } from 'react';
import { SUPPORT_HELP, SUPPORT_ORDER, SUPPORT_TEXT, type Support } from './lib/controls';
import type { ProtocolInfo } from './lib/protocols';
import { noteTemplateId } from './ControlsGrid';
import { Brk, SupportMark, ToggleChip } from './parts';
import { toggleInSet } from '../../lib/set-toggle';

export interface ControlsMapProps {
  controls: { id: string; label: string; description: string }[];
  protocols: ProtocolInfo[];
  /** Per control: the independent-layer note (from controls-map.json, or derived from the cells). */
  layerNotes: Record<string, { note: string; derived: boolean }>;
  /** Number of cells at each support level. */
  totals: Record<Support, number>;
  /** Slugs of the protocols without cells. */
  inProgress: string[];
  children?: ReactNode;
}

/** Below this width the panel is a sheet over the bottom of the screen (crosscut.css). */
const SHEET = '(max-width: 1199.98px)';
const isSheet = () => typeof window !== 'undefined' && window.matchMedia(SHEET).matches;

export default function ControlsMap({ controls, protocols, layerNotes, totals, inProgress, children }: ControlsMapProps) {
  const uid = useId();
  const root = useRef<HTMLDivElement>(null);
  const noteRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLElement>(null);
  const headRef = useRef<HTMLHeadingElement>(null);
  /** Set by a cell press: once the sheet shows that cell's note, focus moves to its heading. */
  const focusSheet = useRef(false);
  /** The cell a pointer went down on: a press on a cell decides itself whether it closes or switches the sheet. */
  const pointerCell = useRef<string | null>(null);
  const [supports, setSupports] = useState<Set<Support>>(new Set());
  const [protoSel, setProtoSel] = useState<Set<string>>(new Set(protocols.map((p) => p.slug)));
  const [selected, setSelected] = useState<string | null>(null);
  /** The selected cell's support level, read from the grid when it is selected. */
  const [selSupport, setSelSupport] = useState<Support | undefined>(undefined);
  const [open, setOpen] = useState(false);
  const [sheet, setSheet] = useState(false);
  const progress = useMemo(() => new Set(inProgress), [inProgress]);

  const [selSlug, selControl] = selected ? (selected.split('::') as [string, string]) : [null, null];
  const selProtocol = protocols.find((p) => p.slug === selSlug);
  const selCtrl = controls.find((c) => c.id === selControl);

  // The grid is static: one listener for its cell buttons.
  useEffect(() => {
    const el = root.current;
    if (!el) return;
    const onPointerDown = (e: PointerEvent) => {
      pointerCell.current = (e.target as Element | null)?.closest<HTMLButtonElement>('.cc-ctrl-btn')?.dataset.cell ?? null;
    };
    const onClick = (e: MouseEvent) => {
      const btn = (e.target as Element | null)?.closest<HTMLButtonElement>('.cc-ctrl-btn');
      pointerCell.current = null;
      if (!btn || !el.contains(btn) || !btn.dataset.cell) return;
      const key = btn.dataset.cell;
      setSelSupport(btn.closest<HTMLElement>('td')?.dataset.support as Support | undefined);
      setSheet(isSheet());
      focusSheet.current = true;
      setSelected((cur) => (cur === key ? null : key));
    };
    // The browser scrolls a focused cell only when it is wholly out of view, so one half under the sticky control
    // column would stay there: bring it fully into the frame's padded view (crosscut.css).
    const onFocus = (e: FocusEvent) => {
      const btn = (e.target as Element | null)?.closest<HTMLButtonElement>('.cc-ctrl-btn');
      if (btn && el.contains(btn)) btn.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    };
    el.addEventListener('pointerdown', onPointerDown);
    el.addEventListener('click', onClick);
    el.addEventListener('focusin', onFocus);
    return () => {
      el.removeEventListener('pointerdown', onPointerDown);
      el.removeEventListener('click', onClick);
      el.removeEventListener('focusin', onFocus);
    };
  }, []);

  // Filters and selection, applied to the static grid.
  useEffect(() => {
    const el = root.current;
    if (!el) return;
    for (const td of el.querySelectorAll<HTMLElement>('td[data-support]')) td.toggleAttribute('data-dim', supports.size > 0 && !supports.has(td.dataset.support as Support));
    for (const c of el.querySelectorAll<HTMLElement>('table [data-slug]')) c.hidden = !protoSel.has(c.dataset.slug ?? '');
    for (const b of el.querySelectorAll<HTMLElement>('.cc-ctrl-btn')) {
      const on = b.dataset.cell === selected;
      b.setAttribute('aria-pressed', String(on));
      b.closest('td')?.toggleAttribute('data-selected', on);
    }
    el.querySelector('table')?.style.setProperty('--cc-cols', String(protoSel.size));
  }, [supports, protoSel, selected]);

  // The selected cell's note, copied from its template.
  useEffect(() => {
    const box = noteRef.current;
    if (!box || !selSlug || !selControl) return;
    const tpl = document.getElementById(noteTemplateId(selSlug, selControl)) as HTMLTemplateElement | null;
    box.replaceChildren(tpl ? tpl.content.cloneNode(true) : document.createTextNode(''));
  }, [selSlug, selControl]);

  // Below 1200 px the sheet covers the lower half of the grid: once it holds the cell's note (the effect above), its
  // heading takes focus, and a selected cell that it covers moves up above it, so the reader sees which cell it is.
  useEffect(() => {
    if (!focusSheet.current) return;
    focusSheet.current = false;
    if (!selected || !isSheet()) return;
    headRef.current?.focus({ preventScroll: true });
    const cell = root.current?.querySelector<HTMLElement>(`.cc-ctrl-btn[data-cell="${selected}"]`);
    const top = panelRef.current?.getBoundingClientRect().top;
    if (!cell || top === undefined) return;
    const hidden = cell.getBoundingClientRect().bottom + 12 - top;
    if (hidden > 0) window.scrollBy({ top: hidden, behavior: 'instant' });
  }, [selected]);

  // Escape closes the panel and returns focus to the cell.
  useEffect(() => {
    if (!selected) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      if (document.querySelector('dialog[open]')) return;
      const btn = root.current?.querySelector<HTMLButtonElement>(`.cc-ctrl-btn[data-cell="${selected}"]`);
      setSelected(null);
      btn?.focus();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [selected]);

  const toggleProto = (s: string) => {
    const next = toggleInSet(protoSel, s);
    setProtoSel(next);
    if (selSlug === s && !next.has(s)) setSelected(null);
  };
  const close = () => {
    const btn = root.current?.querySelector<HTMLButtonElement>(`.cc-ctrl-btn[data-cell="${selected}"]`);
    setSelected(null);
    btn?.focus();
  };
  // The sheet closes when focus leaves it for the rest of the page (Tab past its end, Shift+Tab before its heading),
  // so the next focused cell or link is never under it. Focus that goes into a dialog (the citation drawer) keeps it.
  const onPanelBlur = (e: ReactFocusEvent<HTMLElement>) => {
    if (!selected || !isSheet()) return;
    const to = e.relatedTarget instanceof Element ? e.relatedTarget : null;
    if (!to || panelRef.current?.contains(to) || to.closest('dialog')) return;
    const cell = to.closest<HTMLElement>('.cc-ctrl-btn')?.dataset.cell;
    if (cell && cell === pointerCell.current) return;
    setSelected(null);
  };
  const chipFilters = supports.size + (protocols.length - protoSel.size);
  const ln = selCtrl ? layerNotes[selCtrl.id] : undefined;

  return (
    <div className="cc-ctrl-wrap" ref={root} data-no-copy-link>
      <div className="cc-toolbar cc-ctrl-tools" role="group" aria-label="Controls map filters" data-open={open ? '' : undefined}>
        <div className="cc-toolbar__row cc-toolbar__row--dock">
          <button type="button" className="btn btn--sm cc-filters-btn" aria-expanded={open} aria-controls={`${uid}-chips`} onClick={() => setOpen(!open)}>
            Filters{chipFilters > 0 ? ` (${chipFilters})` : ''}
          </button>
          {/* aria-disabled, not disabled: the button keeps focus after it resets everything (a disabled button drops it). */}
          <button
            type="button"
            className="btn btn--ghost btn--sm cc-reset"
            aria-disabled={chipFilters === 0}
            onClick={() => {
              if (chipFilters === 0) return;
              setSupports(new Set());
              setProtoSel(new Set(protocols.map((p) => p.slug)));
            }}
          >
            Reset
          </button>
        </div>
        <div className="cc-toolbar__chips" id={`${uid}-chips`}>
          <div className="cc-chips" role="group" aria-labelledby={`${uid}-sl`}>
            <span className="cc-chips__label" id={`${uid}-sl`}>
              Highlight
            </span>
            <div className="cc-chips__list">
              {SUPPORT_ORDER.map((s) => (
                <button
                  key={s}
                  type="button"
                  className="toggle-chip cc-chip cc-chip--support"
                  data-support={s}
                  aria-pressed={supports.has(s)}
                  onClick={() => setSupports(toggleInSet(supports, s))}
                >
                  <span className="cc-support__mark" aria-hidden="true" />
                  <span className="cc-chip__text">{SUPPORT_TEXT[s]}</span>
                  <span className="toggle-chip__count">{totals[s]}</span>
                </button>
              ))}
            </div>
          </div>
          <div className="cc-chips" role="group" aria-labelledby={`${uid}-pl`}>
            <span className="cc-chips__label" id={`${uid}-pl`}>
              Protocols
            </span>
            <div className="cc-chips__list">
              {protocols.map((p) => (
                <ToggleChip key={p.slug} family={p.family} pressed={protoSel.has(p.slug)} onToggle={() => toggleProto(p.slug)}>
                  {p.short}
                  {progress.has(p.slug) && <span className="sr-only"> (in progress)</span>}
                </ToggleChip>
              ))}
            </div>
          </div>
        </div>
        <details className="disclosure cc-ctrl-levels">
          <summary>What the support levels mean</summary>
          <ul className="cc-levels">
            {SUPPORT_ORDER.map((s) => (
              <li key={s}>
                <SupportMark support={s} />
                <span>{SUPPORT_HELP[s]}</span>
              </li>
            ))}
          </ul>
        </details>
      </div>
      {children}
      <p className="sr-only" aria-live="polite">
        {selected && selProtocol && selCtrl && selSupport
          ? `${selProtocol.short}, ${selCtrl.label}: ${SUPPORT_TEXT[selSupport]}.${sheet ? '' : ' The note is in the panel after the map.'}`
          : ''}
      </p>
      <aside className="cc-ctrl-panel" ref={panelRef} data-open={selected ? '' : undefined} aria-labelledby={`${uid}-ph`} onBlur={onPanelBlur}>
        {selected && selProtocol && selCtrl && selSupport ? (
          <div className="cc-ctrl-panel__in" key={selected}>
            <div className="cc-ctrl-panel__top">
              <p className="cc-ctrl-panel__who" data-family={selProtocol.family ?? undefined}>
                <span className="cc-mono" data-family={selProtocol.family ?? undefined} aria-hidden="true">
                  {selProtocol.monogram}
                </span>
                {selProtocol.short}
              </p>
              <button type="button" className="btn btn--ghost btn--sm cc-ctrl-panel__close" onClick={close}>
                Close
              </button>
            </div>
            <h3 id={`${uid}-ph`} ref={headRef} tabIndex={-1}>
              {selCtrl.label}
            </h3>
            <p className="cc-ctrl-panel__level">
              <SupportMark support={selSupport} />
            </p>
            <div className="cc-ctrl-panel__note" ref={noteRef} />
            {selCtrl.description && (
              <>
                <h4>The control</h4>
                <p>
                  <Brk text={selCtrl.description} />
                </p>
              </>
            )}
            <h4>Where an independent controls layer fits</h4>
            <p>
              {ln ? (
                <>
                  {ln.derived && <strong>Derived from the cells: </strong>}
                  <Brk text={ln.note} />
                </>
              ) : (
                'No note yet.'
              )}
            </p>
            {selProtocol.hasPage && (
              <p className="cc-ctrl-panel__more">
                <a className="more-link" href={`/p/${selProtocol.slug}/#i-controls`}>
                  Open the {selProtocol.short} controls section
                </a>
              </p>
            )}
          </div>
        ) : (
          <div className="cc-ctrl-panel__in cc-ctrl-panel__idle">
            <h3 id={`${uid}-ph`}>How to read the map</h3>
            <ul className="cc-levels">
              {SUPPORT_ORDER.map((s) => (
                <li key={s}>
                  <SupportMark support={s} />
                  <span>{SUPPORT_HELP[s]}</span>
                </li>
              ))}
            </ul>
            <p className="cc-note">Select a cell to read its note and sources here, with what the control is and where an independent controls layer fits.</p>
          </div>
        )}
      </aside>
    </div>
  );
}
