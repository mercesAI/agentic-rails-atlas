import { Fragment, useEffect, useRef, useState } from 'react';
import type { CitationPayload } from '../../lib/citations';
import { parseIds } from '../../lib/citations';
import { citeLabel } from '../../lib/cite-format';
import { listedSources, loadCitationPayload, type ListedSource } from '../../lib/citation-data';

type PayloadSource = CitationPayload['sources'][number];
type PayloadClaim = CitationPayload['claims'][number];

/** One claim with its sources, or (claim null) the sources a marker cites directly. */
interface Group {
  claim: PayloadClaim | null;
  sources: PayloadSource[];
}

type DrawerState =
  | { status: 'loading'; key: number; ids: string }
  | { status: 'ready'; key: number; ids: string; groups: Group[]; numbers: number[]; claims: number; missing: string[] }
  /** The payload could not be fetched (offline before the site was cached): the page's own list stands in. */
  | { status: 'fallback'; key: number; ids: string; numbers: number[]; listed: ListedSource[] };

const TYPE_LABELS: Record<string, string> = {
  spec: 'Specification', repo: 'Repository', docs: 'Documentation', announcement: 'Announcement',
  standard: 'Standard', paper: 'Paper', news: 'News', analysis: 'Analysis', dataset: 'Dataset',
  video: 'Video', other: 'Other',
};
const CONFIDENCE: Record<string, string> = { verified: 'Verified', reported: 'Reported', unverified: 'Unverified' };
const COPIED_MS = 1600;

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
const byNumber = (a: PayloadSource, b: PayloadSource) => a.n - b.n;

function resolve(ids: string, payload: CitationPayload): Omit<Extract<DrawerState, { status: 'ready' }>, 'status' | 'key' | 'ids'> {
  const claimsById = new Map(payload.claims.map((c) => [c.id, c]));
  const sourcesById = new Map(payload.sources.map((s) => [s.id, s]));
  const groups: Group[] = [];
  const direct: PayloadSource[] = [];
  const missing: string[] = [];
  const sourcesOf = (list: readonly string[]) =>
    [...new Set(list)].flatMap((id) => {
      const s = sourcesById.get(id);
      if (!s) missing.push(id);
      return s ? [s] : [];
    });
  for (const id of parseIds(ids)) {
    const claim = claimsById.get(id);
    if (claim) groups.push({ claim, sources: sourcesOf(claim.sources).sort(byNumber) });
    else if (sourcesById.has(id)) direct.push(...sourcesOf([id]));
    else missing.push(id);
  }
  if (direct.length) groups.push({ claim: null, sources: [...new Set(direct)].sort(byNumber) });
  const numbers = [...new Set(groups.flatMap((g) => g.sources.map((s) => s.n)))].sort((a, b) => a - b);
  return { groups, numbers, claims: groups.filter((g) => g.claim).length, missing: [...new Set(missing)] };
}

/** The source numbers a marker names: its screen-reader text lists them all ("Sources 11, 34, 35"). */
function markerNumbers(marker: Element): number[] {
  const text = marker.querySelector('.sr-only')?.textContent ?? '';
  const source = /\d/.test(text) ? text : (marker.textContent ?? '');
  return [...new Set((source.match(/\d+/g) ?? []).map(Number))].sort((a, b) => a - b);
}

/** Opens on click of any [data-cite] marker and shows each claim with its sources, the first one open. */
export default function CitationDrawer() {
  const ref = useRef<HTMLDialogElement>(null);
  const [state, setState] = useState<DrawerState | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const [live, setLive] = useState('');
  const ticket = useRef(0);

  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      // Runs in the capture phase, before Astro's ClientRouter marks same-page
      // hash links as handled; so do not bail on e.defaultPrevented here.
      if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const target = (e.target as Element | null)?.closest?.('[data-cite]');
      if (!target) return;
      const ids = target.getAttribute('data-cite') ?? '';
      e.preventDefault();
      const key = ++ticket.current;
      setCopied(null);
      setState({ status: 'loading', key, ids });
      const d = ref.current;
      if (d && !d.open) d.showModal();
      void loadCitationPayload().then((payload) => {
        if (key !== ticket.current) return; // another marker was opened meanwhile
        if (payload) return setState({ status: 'ready', key, ids, ...resolve(ids, payload) });
        const numbers = markerNumbers(target);
        const listed = listedSources();
        setState({ status: 'fallback', key, ids, numbers, listed: numbers.flatMap((n) => (listed.get(n) ? [listed.get(n)!] : [])) });
      });
    };
    // A marker the reader points at or tabs to fetches the page's payload ahead of the click.
    const warm = (e: Event) => {
      if ((e.target as Element | null)?.closest?.('[data-cite]')) void loadCitationPayload();
    };
    document.addEventListener('click', onClick, true);
    document.addEventListener('pointerover', warm, { passive: true });
    document.addEventListener('focusin', warm);
    // The island hydrates on the first marker click (client:demand, lib/client/directive-demand.ts), which replays
    // that click once the dialog says these listeners are attached.
    const dialog = ref.current;
    dialog?.setAttribute('data-island-ready', '');
    return () => {
      document.removeEventListener('click', onClick, true);
      document.removeEventListener('pointerover', warm);
      document.removeEventListener('focusin', warm);
      dialog?.removeAttribute('data-island-ready');
    };
  }, []);

  useEffect(() => {
    if (!copied) return;
    const t = window.setTimeout(() => setCopied(null), COPIED_MS);
    return () => window.clearTimeout(t);
  }, [copied]);

  const close = () => ref.current?.close();
  const copyId = async (id: string) => {
    try {
      await navigator.clipboard.writeText(id);
      setCopied(id);
      setLive(`Claim id ${id} copied.`);
    } catch {
      setLive(`Copy is blocked here. The claim id is ${id}.`);
    }
  };

  /** "Markers 11, 34-41, 5 claims, 8 sources": each range or count stays on one line. */
  const markers = (ns: number[]) =>
    ns.length ? [ns.length === 1 ? 'Marker' : 'Markers', ...citeLabel(ns, Infinity).split(', ')] : [];
  const subParts =
    state?.status === 'ready'
      ? [...markers(state.numbers), ...(state.claims ? [plural(state.claims, 'claim')] : []), plural(state.numbers.length, 'source')]
      : state?.status === 'fallback'
        ? markers(state.numbers)
        : [];
  const sub = subParts.length > 1 || (subParts.length === 1 && state?.status === 'ready') ? subParts : [];

  const source = (s: PayloadSource, i: number) => (
    <li key={`${s.id}-${i}`} value={s.n} className="drawer__source">
      <a href={s.url} rel="noopener noreferrer external" className="drawer__source-title">
        {s.title}
      </a>
      <dl className="drawer__facts">
        <div><dt>Publisher</dt><dd>{s.publisher}</dd></div>
        <div><dt>Type</dt><dd>{TYPE_LABELS[s.type] ?? s.type}{s.primary ? ', primary source' : ', secondary source'}</dd></div>
        {s.published && <div><dt>Published</dt><dd>{s.published}</dd></div>}
        <div><dt>Accessed</dt><dd>{s.accessed}</dd></div>
      </dl>
      {s.notes && <p className="drawer__notes">{s.notes}</p>}
      <p className="drawer__links">
        {s.archiveUrl && (
          <a href={s.archiveUrl} rel="noopener noreferrer external">Archived copy</a>
        )}
        <a href={`#src-${s.n}`} onClick={close}>Jump to source {s.n}</a>
      </p>
    </li>
  );

  return (
    // Backdrop click closes; Escape is handled natively by <dialog>.
    // eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-noninteractive-element-interactions
    <dialog
      ref={ref}
      className="drawer"
      aria-labelledby="drawer-title"
      aria-describedby={sub.length ? 'drawer-sub' : undefined}
      onClick={(e) => {
        if (e.target === ref.current) close();
      }}
    >
      <div className="drawer__inner">
        <header className="drawer__head">
          <div className="drawer__heading">
            <h2 id="drawer-title" className="drawer__title">Source details</h2>
            {sub.length > 0 && (
              <p id="drawer-sub" className="drawer__sub">
                {/* The separators sit between the parts, so the line breaks only there. */}
                {sub.map((part, i) => (
                  <Fragment key={i}>
                    {i > 0 && (i === 1 && /^Markers?$/.test(sub[0] ?? '') ? ' ' : ', ')}
                    <span className="drawer__sub-part">{part}</span>
                  </Fragment>
                ))}
              </p>
            )}
          </div>
          <button type="button" className="btn btn--ghost drawer__close" onClick={close}>
            <svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true" focusable="false"><path d="M5.5 5.5l9 9M14.5 5.5l-9 9" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" /></svg>
            Close
          </button>
        </header>
        <div className="drawer__body" aria-busy={state?.status === 'loading' ? 'true' : undefined}>
          {state?.status === 'loading' && <p className="drawer__status" role="status">Loading the source details.</p>}
          {state?.status === 'ready' && (
            <>
              {state.groups.length === 0 && <p className="drawer__empty">Source details for this marker are not on this page yet.</p>}
              {state.groups.map((g, i) => (
                <details key={`${state.key}-${i}`} className="disclosure drawer__group" open={i === 0}>
                  <summary className="drawer__claim">
                    {g.claim ? (
                      <span className="drawer__claim-text">{g.claim.text}</span>
                    ) : (
                      <span className="drawer__claim-text drawer__claim-text--direct">Sources cited directly</span>
                    )}
                    <span className="drawer__meta">
                      {g.claim && (
                        <span className="conf-badge conf-inline" data-confidence={g.claim.confidence}>
                          <span className="conf-badge__mark" aria-hidden="true" />
                          {CONFIDENCE[g.claim.confidence] ?? g.claim.confidence}
                        </span>
                      )}
                      {g.claim?.asOf && <span>As of {g.claim.asOf}</span>}
                      <span>{plural(g.sources.length, 'source')}</span>
                    </span>
                  </summary>
                  <div className="drawer__group-body">
                    {g.sources.length > 0 ? <ol className="drawer__sources">{g.sources.map(source)}</ol> : <p className="drawer__empty">No source of this claim is on this page.</p>}
                    {g.claim && (
                      <p className="drawer__id">
                        <button
                          type="button"
                          className="btn btn--ghost btn--sm drawer__copy"
                          aria-label={`Copy claim id ${g.claim.id}`}
                          data-copied={copied === g.claim.id ? '' : undefined}
                          onClick={() => void copyId(g.claim!.id)}
                        >
                          <svg viewBox="0 0 20 20" width="15" height="15" aria-hidden="true" focusable="false"><path d="M7 7h8.5v9.5H7zM4.5 13V3.5H13" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" /></svg>
                          {copied === g.claim.id ? 'Copied' : 'Copy claim id'}
                        </button>
                      </p>
                    )}
                  </div>
                </details>
              ))}
              {state.missing.length > 0 && (
                <p className="drawer__missing">
                  Unresolved ids: <code>{state.missing.join(' ')}</code>
                </p>
              )}
            </>
          )}
          {state?.status === 'fallback' && (
            <>
              <p className="drawer__status">The claim text could not load. The sources below come from this page&apos;s numbered list.</p>
              {state.listed.length > 0 ? (
                <ol className="drawer__sources">
                  {state.listed.map((s) => (
                    <li key={s.n} value={s.n} className="drawer__source">
                      <a href={s.url} rel="noopener noreferrer external" className="drawer__source-title">{s.title}</a>
                      <p className="drawer__notes">{s.meta}</p>
                      <p className="drawer__links">
                        {s.archiveUrl && <a href={s.archiveUrl} rel="noopener noreferrer external">Archived copy</a>}
                        <a href={`#src-${s.n}`} onClick={close}>Jump to source {s.n}</a>
                      </p>
                    </li>
                  ))}
                </ol>
              ) : (
                <p className="drawer__empty">Source details for this marker are not on this page yet.</p>
              )}
            </>
          )}
          <p className="sr-only" aria-live="polite">{live}</p>
        </div>
      </div>
    </dialog>
  );
}
