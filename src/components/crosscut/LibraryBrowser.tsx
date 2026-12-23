/**
 * Library: every resource and publication with filters (kind, protocol, type, theme, year,
 * badge), search and client-side exports of the current selection as BibTeX, RIS or CSV. Grey literature is marked.
 *
 * The first page of entries is static HTML (LibraryList, rendered on the server and passed in as children), so the
 * island's props hold only the filter options. The whole list (`dataUrl`, a content-hashed JSON file that the service
 * worker keeps with the page) loads on the first filter, search, "Show more" or export; from then on the island renders the
 * matching entries itself. If the list cannot load, the first page stays and the count line says so.
 */
import { useId, useMemo, useRef, useState, type MouseEvent, type ReactNode } from 'react';
import { downloadText } from '../../lib/client/download';
import {
  BADGE_LABELS,
  EMPTY_FILTER,
  LIBRARY_PAGE as PAGE,
  filterLibrary,
  toBibTeX,
  toCSV,
  toRIS,
  TYPE_LABELS,
  type Facets,
  type LibraryFilter,
  type LibraryItem,
} from './lib/library';
import LibraryList, { type LibraryListProps } from './LibraryList';
import { SearchField } from './parts';

export interface LibraryBrowserProps {
  /** Number of entries in the whole library, and of each kind. */
  total: number;
  kinds: { resource: number; publication: number };
  /** Filter options over the whole library, computed at build time. */
  facets: Facets;
  /** The whole list as JSON (LibraryItem[]), a content-hashed file of this build. */
  dataUrl: string;
  protocols: LibraryListProps['protocols'];
  accessed: string;
  /** The first page of entries, rendered on the server. */
  children?: ReactNode;
}

const isEmptyFilter = (f: LibraryFilter): boolean => Object.values(f).every((v) => v === '');
type FacetKey = Exclude<keyof LibraryFilter, 'query' | 'kind'>;

export default function LibraryBrowser({ total, kinds, facets, dataUrl, protocols, accessed, children }: LibraryBrowserProps) {
  const uid = useId();
  const [all, setAll] = useState<LibraryItem[] | null>(null);
  const [failed, setFailed] = useState(false);
  const pending = useRef<Promise<LibraryItem[] | null> | null>(null);
  const [f, setF] = useState<LibraryFilter>(EMPTY_FILTER);
  const [limit, setLimit] = useState(PAGE);
  const [status, setStatus] = useState('');
  const [open, setOpen] = useState(false);

  /** The whole list, fetched once; null when it cannot load. */
  const loadAll = (): Promise<LibraryItem[] | null> => {
    if (all) return Promise.resolve(all);
    pending.current ??= fetch(dataUrl)
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json() as Promise<LibraryItem[]>;
      })
      .then((items) => {
        setAll(items);
        setFailed(false);
        return items;
      })
      .catch(() => {
        pending.current = null;
        setFailed(true);
        return null;
      });
    return pending.current;
  };

  const matched = useMemo(() => (all ? filterLibrary(all, f) : null), [all, f]);
  const filtered = !isEmptyFilter(f);
  const wanted = filtered || limit > PAGE;
  // The static first page shows until the whole list is here and something beyond it is asked for.
  const takeover = Boolean(all) && wanted;
  const busy = wanted && !all && !failed;
  const count = matched ? matched.length : filtered ? null : total;

  const set = (k: keyof LibraryFilter) => (v: string) => {
    setF((cur) => ({ ...cur, [k]: v }));
    setLimit(PAGE);
    void loadAll();
  };
  const reset = () => {
    setF(EMPTY_FILTER);
    setLimit(PAGE);
  };
  const focusSearch = () => document.getElementById(`${uid}-q`)?.focus();
  // "Clear all" and the empty state's button go away with the filters, so a keyboard press on them moves focus to the
  // search field (a pointer press leaves focus alone: no keyboard pops up on a phone).
  const resetAndRefocus = (e: MouseEvent<HTMLButtonElement>) => {
    reset();
    if (e.detail === 0) focusSearch();
  };
  /** Removes one active filter; a keyboard press moves focus to the next chip, or to the search field after the last. */
  const removeFilter = (k: keyof LibraryFilter, e: MouseEvent<HTMLButtonElement>) => {
    const chip = e.currentTarget;
    const row = chip.parentElement;
    const chips = row ? [...row.querySelectorAll<HTMLButtonElement>('.cc-active-chip')] : [];
    const i = chips.indexOf(chip);
    const nextIndex = i + 1 < chips.length ? i : i - 1;
    set(k)('');
    if (e.detail !== 0) return;
    // After the render the chips shift left: the one that took this chip's place, else the one before, else search.
    requestAnimationFrame(() => {
      const left = row?.isConnected ? [...row.querySelectorAll<HTMLButtonElement>('.cc-active-chip')] : [];
      const target = nextIndex >= 0 ? left[nextIndex] : undefined;
      if (target) target.focus();
      else focusSearch();
    });
  };

  const exportAs = async (kind: 'bib' | 'ris' | 'csv') => {
    const list = await loadAll();
    if (!list) {
      setStatus('The full library could not load, so nothing was exported. Reload the page to try again.');
      return;
    }
    const result = filterLibrary(list, f);
    const stamp = accessed;
    if (kind === 'bib') downloadText(`agentic-rails-library-${stamp}.bib`, toBibTeX(result, accessed), 'application/x-bibtex');
    if (kind === 'ris') downloadText(`agentic-rails-library-${stamp}.ris`, toRIS(result, accessed), 'application/x-research-info-systems');
    if (kind === 'csv') downloadText(`agentic-rails-library-${stamp}.csv`, toCSV(result), 'text/csv');
    setStatus(`Exported ${result.length} entries as ${kind === 'bib' ? 'BibTeX' : kind.toUpperCase()}.`);
  };

  const FACETS: { k: FacetKey; label: string; values: string[]; fmt: (v: string) => string; all: string }[] = [
    { k: 'protocol', label: 'Protocol', values: facets.protocols, fmt: (v) => protocols[v]?.short ?? v, all: 'All protocols' },
    { k: 'type', label: 'Type', values: facets.types, fmt: (v) => TYPE_LABELS[v] ?? v, all: 'All types' },
    { k: 'theme', label: 'Theme', values: facets.themes, fmt: (v) => v.replace(/-/g, ' '), all: 'All themes' },
    { k: 'year', label: 'Year', values: facets.years, fmt: (v) => v, all: 'All years' },
    { k: 'badge', label: 'Badge', values: facets.badges, fmt: (v) => BADGE_LABELS[v] ?? v, all: 'All badges' },
  ];
  const active: { k: keyof LibraryFilter; text: string }[] = [
    ...(f.query.trim() ? [{ k: 'query' as const, text: `Search: ${f.query.trim()}` }] : []),
    ...(f.kind ? [{ k: 'kind' as const, text: f.kind === 'resource' ? 'Resources' : 'Publications' }] : []),
    ...FACETS.filter((x) => f[x.k]).map((x) => ({ k: x.k, text: `${x.label}: ${x.fmt(f[x.k])}` })),
  ];
  const facetCount = FACETS.filter((x) => f[x.k]).length + (f.kind ? 1 : 0);

  return (
    <div className="cc-lib" data-no-copy-link>
      <div className="cc-toolbar cc-lib-tools" role="search" aria-label="Filter the library" data-open={open ? '' : undefined}>
        <div className="cc-toolbar__row">
          <SearchField id={`${uid}-q`} label="Search" value={f.query} onChange={set('query')} placeholder="Search titles, authors, DOIs" />
          <div className="cc-toolbar__end">
            <button type="button" className="btn btn--sm cc-filters-btn" aria-expanded={open} aria-controls={`${uid}-facets`} onClick={() => setOpen(!open)}>
              Filters{facetCount > 0 ? ` (${facetCount})` : ''}
            </button>
            {/* aria-disabled, not disabled: the button keeps focus after it resets everything (a disabled button drops it). */}
            <button type="button" className="btn btn--ghost btn--sm cc-reset" onClick={() => filtered && reset()} aria-disabled={!filtered}>
              Reset
            </button>
          </div>
        </div>
        <div className="cc-toolbar__chips cc-lib-facets" id={`${uid}-facets`}>
          <div className="cc-lib-kinds" role="group" aria-label="Kind">
            {(['resource', 'publication'] as const).map((k) => (
              <button
                key={k}
                type="button"
                className="toggle-chip cc-chip"
                aria-pressed={f.kind === k}
                onClick={() => set('kind')(f.kind === k ? '' : k)}
              >
                <span className="toggle-chip__check" aria-hidden="true" />
                <span className="cc-chip__text">{k === 'resource' ? 'Resources' : 'Publications'}</span>
                <span className="toggle-chip__count">{kinds[k]}</span>
              </button>
            ))}
          </div>
          {FACETS.map((x) => (
            <div key={x.k} className="cc-lib-facet">
              <label htmlFor={`${uid}-${x.k}`} className="sr-only">
                {x.label}
              </label>
              <select
                id={`${uid}-${x.k}`}
                className="select cc-lib-select"
                value={f[x.k]}
                data-set={f[x.k] ? '' : undefined}
                onChange={(e) => set(x.k)(e.target.value)}
              >
                <option value="">{x.all}</option>
                {x.values.map((v) => (
                  <option key={v} value={v}>
                    {x.fmt(v)}
                  </option>
                ))}
              </select>
            </div>
          ))}
        </div>
      </div>
      {active.length > 0 && (
        <div className="cc-lib-active" role="group" aria-label="Active filters">
          <span className="cc-chips__label">
            {active.length} {active.length === 1 ? 'filter' : 'filters'}
          </span>
          {active.map((a) => (
            <button key={a.k} type="button" className="cc-active-chip" onClick={(e) => removeFilter(a.k, e)} aria-label={`Remove the filter ${a.text}`}>
              {a.text}
              <span aria-hidden="true" className="cc-active-chip__x" />
            </button>
          ))}
          <button type="button" className="link-btn cc-lib-clear" onClick={resetAndRefocus}>
            Clear all
          </button>
        </div>
      )}
      <div className="cc-lib-status">
        <p className="cc-count" aria-live="polite">
          {failed && !all
            ? `The full library could not load, so the filters cannot apply; the first ${PAGE} entries are shown. Reload the page to try again.`
            : count === null
              ? 'Loading the full library to apply the filters.'
              : `${count} of ${total} entries match.`}
        </p>
        <div className="cc-lib-exports" role="group" aria-label="Export the matching entries">
          {(['bib', 'ris', 'csv'] as const).map((k) => (
            <button key={k} type="button" className="btn btn--sm" disabled={count === 0} onClick={() => void exportAs(k)}>
              Export {k === 'bib' ? 'BibTeX' : k.toUpperCase()}
            </button>
          ))}
        </div>
      </div>
      <p className="sr-only" role="status">
        {status}
      </p>
      <div className="busy-bar cc-busy" data-busy={busy ? '' : undefined} aria-hidden="true" />
      <h2 className="sr-only">Matching entries</h2>
      {count === 0 && (
        <div className="card cc-empty">
          <p>No entries match these filters. Clear the search text or reset the filters to see all {total} entries.</p>
          <p>
            <button type="button" className="btn btn--sm" onClick={resetAndRefocus}>
              Reset the filters
            </button>
          </p>
        </div>
      )}
      <div className="cc-lib-first" hidden={takeover} data-muted={busy ? '' : undefined} aria-busy={busy || undefined}>
        {children}
      </div>
      {takeover && matched && <LibraryList items={matched.slice(0, limit)} protocols={protocols} />}
      {count !== null && count > limit && (
        <p className="cc-lib-more">
          <button
            type="button"
            className="btn"
            onClick={() => {
              setLimit(limit + PAGE);
              void loadAll();
            }}
          >
            Show {Math.min(PAGE, count - limit)} more ({count - limit} hidden)
          </button>
        </p>
      )}
    </div>
  );
}
