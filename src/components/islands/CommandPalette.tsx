import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import Fuse from 'fuse.js';
import { navigate } from 'astro:transitions/client';
import { createShortcutMatcher, jumpSection, SHORTCUTS } from '../../lib/shortcuts';
import { fetchSearchIndex, isInternalUrl, stripTags, type SearchItem } from '../../lib/search-client';

/**
 * The index is a content-hashed static file (`indexUrl`, /data/search-index.<hash>.json
 * written by src/pages/data/[file].json.ts) fetched once per page load, the first
 * time the palette opens. A failed fetch gives [] (the palette then reports an
 * empty index) and is not kept, so a later mount can try again.
 */
let indexPromise: { url: string; items: Promise<SearchItem[]> } | null = null;

function loadIndex(url: string): Promise<SearchItem[]> {
  if (indexPromise?.url !== url) {
    const items = fetchSearchIndex(globalThis.fetch, url).catch(() => {
      indexPromise = null;
      return [];
    });
    indexPromise = { url, items };
  }
  return indexPromise.items;
}

interface PagefindResult {
  data: () => Promise<{ url: string; excerpt?: string; meta?: { title?: string } }>;
}
interface PagefindApi {
  search: (q: string) => Promise<{ results: PagefindResult[] }>;
}

let pagefindPromise: Promise<PagefindApi | null> | null = null;
function loadPagefind(): Promise<PagefindApi | null> {
  if (!pagefindPromise) {
    const url = '/pagefind/pagefind.js';
    pagefindPromise = import(/* @vite-ignore */ url).then(
      (m: PagefindApi) => m,
      () => null,
    );
  }
  return pagefindPromise;
}

type Mode = 'search' | 'help';

const useIsoLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect;

export default function CommandPalette({ indexUrl }: { indexUrl: string }) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const [mode, setMode] = useState<Mode>('search');
  const [query, setQuery] = useState('');
  const [items, setItems] = useState<SearchItem[] | null>(null);
  /** Full-text hits, tagged with the query they answer: hits for an older query are never shown. */
  const [fullText, setFullText] = useState<{ q: string; hits: SearchItem[] }>({ q: '', hits: [] });
  const [active, setActive] = useState(0);
  const listRef = useRef<HTMLUListElement>(null);
  /** Set by the arrow keys: only a keyboard move scrolls the list (a hover never does, so the list never runs away). */
  const keyMove = useRef(false);

  const fuse = useMemo(
    () =>
      new Fuse(items ?? [], {
        keys: [
          { name: 'title', weight: 3 },
          { name: 'text', weight: 1 },
          { name: 'context', weight: 0.5 },
          { name: 'keywords', weight: 1 },
        ],
        threshold: 0.35,
        ignoreLocation: true,
      }),
    [items],
  );

  const open = useCallback((next: Mode) => {
    setMode(next);
    const d = dialogRef.current;
    if (d && !d.open) {
      // A fresh field on every open. Resetting here rather than on close keeps the results in place while the
      // dialog fades out.
      setQuery('');
      setActive(0);
      d.showModal();
    }
    if (next === 'search') {
      if (items === null) void loadIndex(indexUrl).then(setItems);
      requestAnimationFrame(() => inputRef.current?.focus());
    } else {
      // The help view renders after the mode changes; move focus into it so Tab and Escape work at once.
      requestAnimationFrame(() => dialogRef.current?.querySelector<HTMLElement>('[data-palette-focus]')?.focus());
    }
  }, [items]);

  const close = useCallback(() => dialogRef.current?.close(), []);

  // A switch between search and help moves focus into the view that just rendered, before it paints,
  // so focus never rests on the page body (the frame callbacks in open() remain as a fallback).
  useIsoLayoutEffect(() => {
    const d = dialogRef.current;
    if (!d?.open) return;
    if (mode === 'help') d.querySelector<HTMLElement>('[data-palette-focus]')?.focus();
    else inputRef.current?.focus();
  }, [mode]);

  useEffect(() => {
    const match = createShortcutMatcher();
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (dialogRef.current?.open) return;
      // Another modal (citation drawer, diagram view) owns the keyboard while it is open.
      if (document.querySelector('dialog[open]')) return;
      const action = match(e);
      if (!action) return;
      e.preventDefault();
      if (action.type === 'search') open('search');
      else if (action.type === 'help') open('help');
      else if (action.type === 'go') void navigate(action.href);
      else jumpSection(action.dir);
    };
    const onOpen = (e: Event) => open((e as CustomEvent<Mode | undefined>).detail ?? 'search');
    document.addEventListener('keydown', onKey);
    document.addEventListener('atlas:open-palette', onOpen);
    // Marks the dialog once the shortcuts listen. Astro drops the island's ssr attribute before
    // React runs this effect, so the end-to-end tests wait for this marker before pressing j or k.
    const dialog = dialogRef.current;
    dialog?.setAttribute('data-shortcuts', 'ready');
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('atlas:open-palette', onOpen);
      dialog?.removeAttribute('data-shortcuts');
    };
  }, [open]);

  // The option the arrow keys reach stays in sight: the list scrolls just enough (its scroll padding keeps the option
  // clear of the fade at its foot). A new query starts again at the top of the list.
  useEffect(() => {
    if (!keyMove.current) return;
    keyMove.current = false;
    listRef.current?.querySelector<HTMLElement>(`#palette-opt-${active}`)?.scrollIntoView({ block: 'nearest' });
  }, [active]);
  useEffect(() => {
    listRef.current?.scrollTo({ top: 0 });
  }, [query]);

  useEffect(() => {
    const q = query.trim();
    setActive(0);
    if (q.length < 2) return;
    let cancelled = false;
    const t = window.setTimeout(async () => {
      const pf = await loadPagefind();
      if (!pf || cancelled) return;
      try {
        const res = await pf.search(q);
        const data = await Promise.all(res.results.slice(0, 5).map((r) => r.data()));
        if (cancelled) return;
        setFullText({
          q,
          hits: data.map((d) => ({
            title: d.meta?.title ?? d.url,
            url: d.url,
            kind: 'full text',
            text: d.excerpt ? stripTags(d.excerpt) : undefined,
          })),
        });
      } catch {
        if (!cancelled) setFullText({ q, hits: [] });
      }
    }, 150);
    return () => {
      cancelled = true;
      window.clearTimeout(t);
    };
  }, [query]);

  const results = useMemo(() => {
    const q = query.trim();
    if (!q) return (items ?? []).filter((i) => i.kind === 'page').slice(0, 8);
    const fuzzy = fuse.search(q, { limit: 8 }).map((r) => r.item);
    const seen = new Set(fuzzy.map((r) => r.url));
    // Results of an older query never linger under a new one, not even for one frame.
    const hits = fullText.q === q ? fullText.hits : [];
    return [...fuzzy, ...hits.filter((r) => !seen.has(r.url))];
  }, [query, fuse, fullText, items]);

  const clear = () => {
    setQuery('');
    inputRef.current?.focus();
  };

  const go = (item: SearchItem | undefined) => {
    if (!item) return;
    close();
    if (isInternalUrl(item.url)) void navigate(item.url);
    else window.location.assign(item.url);
  };

  const onInputKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Escape') {
      // A search field would clear itself first; here Escape always closes, as the hint says.
      e.preventDefault();
      close();
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      keyMove.current = true;
      setActive((a) => Math.min(a + 1, Math.max(results.length - 1, 0)));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      keyMove.current = true;
      setActive((a) => Math.max(a - 1, 0));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      go(results[active]);
    }
  };

  const listId = 'palette-results';
  const optionId = (i: number) => `palette-opt-${i}`;

  return (
    // Backdrop click closes; Escape is handled natively by <dialog> (and by the field, in one press).
    // The dialog itself is never a Tab stop; focus lives on the field or the help buttons.
    // eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-noninteractive-element-interactions
    <dialog
      ref={dialogRef}
      className="palette command-palette"
      tabIndex={-1}
      aria-label={mode === 'help' ? 'Keyboard shortcuts' : 'Search the atlas'}
      onClick={(e) => {
        if (e.target === dialogRef.current) close();
      }}
    >
      {mode === 'help' ? (
        <div className="palette__body">
          <h2 className="palette__heading">Keyboard shortcuts</h2>
          <dl className="palette__keys">
            {SHORTCUTS.map((s) => (
              <div key={s.label} className="palette__key-row">
                <dt>
                  {s.keys.map((k) => (
                    <kbd key={k}>{k}</kbd>
                  ))}
                </dt>
                <dd>{s.label}</dd>
              </div>
            ))}
          </dl>
          <div className="palette__foot">
            <button type="button" className="btn" onClick={() => open('search')}>Search instead</button>
            <button type="button" className="btn btn--primary" onClick={close} data-palette-focus>Close</button>
          </div>
        </div>
      ) : (
        <div className="palette__body">
          <label htmlFor="palette-input" className="sr-only">Search pages, sections, terms, resources and papers</label>
          <div className="palette__field">
            <svg className="palette__field-icon" viewBox="0 0 16 16" width="18" height="18" aria-hidden="true" focusable="false">
              <circle cx="7" cy="7" r="4.6" fill="none" stroke="currentColor" strokeWidth="1.5" />
              <path d="m10.5 10.5 3.5 3.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
            </svg>
            <input
              ref={inputRef}
              id="palette-input"
              className="palette__input"
              // A plain field with its own clear button: no browser cancel cross, no Escape-to-clear,
              // and phone keyboards still show a search key.
              type="text"
              enterKeyHint="search"
              role="combobox"
              aria-expanded={results.length > 0}
              aria-controls={listId}
              aria-activedescendant={results[active] ? optionId(active) : undefined}
              aria-autocomplete="list"
              placeholder="Search pages, sections, terms, resources and papers"
              autoComplete="off"
              spellCheck={false}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={onInputKey}
            />
            {query ? (
              <button
                type="button"
                className="btn btn--ghost btn--sm palette__clear"
                aria-label="Clear the search"
                onMouseDown={(e) => e.preventDefault()}
                onClick={clear}
              >
                <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" focusable="false">
                  <path d="m4.5 4.5 7 7m0-7-7 7" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
                </svg>
              </button>
            ) : null}
          </div>
          {/* Keyboard selection happens on the combobox field (aria-activedescendant): the list is never a Tab stop. */}
          <ul id={listId} ref={listRef} role="listbox" className="palette__list" aria-label="Results" tabIndex={-1}>
            {results.map((r, i) => (
              // eslint-disable-next-line jsx-a11y/click-events-have-key-events
              <li
                key={`${r.url}-${i}`}
                id={optionId(i)}
                role="option"
                aria-selected={i === active}
                className="palette__item"
                onMouseEnter={() => setActive(i)}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => go(r)}
              >
                <span className="palette__kind">{r.kind}</span>
                <span className="palette__title">{r.title}</span>
                {r.text && <span className="palette__text">{r.text.slice(0, 140)}</span>}
              </li>
            ))}
          </ul>
          <p className="palette__status" aria-live="polite">
            {items === null
              ? 'Loading the index.'
              : query.trim() && results.length === 0
                ? 'No results.'
                : items.length === 0 && !query.trim()
                  ? 'The search index is empty in this build.'
                  : ''}
          </p>
          <p className="palette__hint">
            <span><kbd>Enter</kbd> open</span> <span><kbd>Esc</kbd> close</span> <span><kbd>?</kbd> shortcuts</span>
          </p>
        </div>
      )}
    </dialog>
  );
}
