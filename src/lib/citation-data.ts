/**
 * The page's citation data in the browser (the citation drawer and the protocol rail read it here).
 * One carrier per page: the build moves the payload out of the HTML into a content-hashed file
 * (src/lib/build/prune-citations.ts) and leaves `<script type="application/json" id="atlas-citations"
 * data-src="/data/citations.<hash>.json">` behind; the file is fetched on first use (the service worker
 * collects it with the page, so it is there offline). The development server keeps the payload inline in that element.
 * The numbered source list a page renders (#sources, SourceList.astro) carries the number, title and
 * address of each source as well; the rail reads titles from it, and the drawer falls back to it when the
 * file cannot be fetched.
 */
import type { CitationPayload } from './citations';

export const PAYLOAD_ID = 'atlas-citations';

/** Fetches by file name; a failed fetch is forgotten, so the next use (back online) asks again. */
const files = new Map<string, Promise<CitationPayload | null>>();

const isPayload = (v: unknown): v is CitationPayload =>
  Boolean(v) && Array.isArray((v as CitationPayload).sources) && Array.isArray((v as CitationPayload).claims);

/** The page's payload, or null when the page has none or it cannot be read now. */
export function loadCitationPayload(doc: Document = document, fetcher: typeof fetch = (...a) => fetch(...a)): Promise<CitationPayload | null> {
  const el = doc.getElementById(PAYLOAD_ID);
  if (!el) return Promise.resolve(null);
  const src = (el as HTMLElement).dataset?.src;
  if (!src) {
    try {
      const v: unknown = JSON.parse(el.textContent || 'null');
      return Promise.resolve(isPayload(v) ? v : null);
    } catch {
      return Promise.resolve(null);
    }
  }
  let pending = files.get(src);
  if (!pending) {
    pending = fetcher(src)
      .then((res) => (res.ok ? (res.json() as Promise<unknown>) : null))
      .then((v) => (isPayload(v) ? v : null))
      .catch(() => null)
      .then((v) => {
        if (!v) files.delete(src);
        return v;
      });
    files.set(src, pending);
  }
  return pending;
}

/** One entry of the page's own numbered source list. */
export interface ListedSource {
  n: number;
  id: string;
  title: string;
  url: string;
  /** The muted line under the title: publisher, type, dates. */
  meta: string;
  archiveUrl?: string;
}

/** The numbered entries of the page's source list (#sources li#src-N), in order; empty without a list. */
export function listedSources(doc: Document = document): Map<number, ListedSource> {
  const out = new Map<number, ListedSource>();
  if (typeof doc.querySelectorAll !== 'function') return out;
  for (const li of doc.querySelectorAll<HTMLElement>('#sources li[id^="src-"]')) {
    const n = Number(li.id.slice(4));
    const link = li.querySelector<HTMLAnchorElement>('.source-list__title');
    if (!Number.isInteger(n) || !link) continue;
    const meta = li.querySelector('.source-list__meta');
    const archive = meta?.querySelector<HTMLAnchorElement>('a[href]');
    out.set(n, {
      n,
      id: li.dataset.sourceId ?? '',
      title: (link.textContent ?? '').replace(/\s+/g, ' ').trim(),
      url: link.href,
      meta: (meta?.textContent ?? '').replace(/\s+/g, ' ').replace(/ Archived copy \(external link\)\.?$/, '').trim(),
      archiveUrl: archive?.href,
    });
  }
  return out;
}
