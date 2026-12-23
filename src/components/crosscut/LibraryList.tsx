/**
 * Library entries: the title (an external link), byline and note in the main column; type, badge, date, protocols
 * and themes as one quiet column beside it from 1100 px. The page renders the first entries on the server with this
 * component (no props travel to the browser); LibraryBrowser renders the same markup for filtered results.
 */
import { BADGE_LABELS, TYPE_LABELS, type LibraryItem } from './lib/library';
import type { ProtocolInfo } from './lib/protocols';
import { Brk } from './parts';

export interface LibraryListProps {
  items: LibraryItem[];
  /** Short name, monogram and family of each protocol, by slug. */
  protocols: Record<string, Pick<ProtocolInfo, 'short' | 'monogram' | 'family'>>;
  id?: string;
  busy?: boolean;
}

export function LibraryEntry({ i, protocols }: { i: LibraryItem; protocols: LibraryListProps['protocols'] }) {
  const byline = [
    i.authors.length > 0 ? `${i.authors.slice(0, 4).join(', ')}${i.authors.length > 4 ? ' and others' : ''}` : '',
    i.kind === 'resource' ? i.publisher : (i.venue ?? (i.type === 'preprint' ? 'Preprint' : '')),
  ]
    .filter(Boolean)
    .join('. ');
  const ref = i.doi ? `DOI ${i.doi}` : i.arxiv ? `arXiv:${i.arxiv}` : '';
  return (
    <li className="cc-lib-item row-lit" id={i.id}>
      <div className="cc-lib-main">
        <h3 className="cc-lib-title">
          <a className="cc-ext" href={i.url} rel="noopener noreferrer external">
            <Brk text={i.title} />
          </a>
        </h3>
        {(byline || ref) && (
          <p className="cc-lib-byline">
            {byline}
            {byline && ref ? '. ' : ''}
            {ref && <span className="cc-lib-ref">{ref}</span>}
          </p>
        )}
        {i.note && (
          <p className="cc-lib-note">
            <Brk text={i.note} />
          </p>
        )}
      </div>
      <div className="cc-lib-side">
        <p className="cc-lib-facts">
          <span>{TYPE_LABELS[i.type] ?? i.type}</span>
          <span>{BADGE_LABELS[i.badge] ?? i.badge}</span>
          {(i.date || i.year) && (
            <span>
              <time dateTime={i.date ?? String(i.year)}>{i.date ?? i.year}</time>
            </span>
          )}
        </p>
        {i.grey && <p className="cc-tag cc-tag--grey">Grey literature</p>}
        {i.protocols.length > 0 && (
          <p className="cc-lib-protos">
            <span className="sr-only">Protocols: </span>
            {i.protocols.map((slug) => {
              const p = protocols[slug];
              return (
                <span key={slug} className="cc-lib-proto">
                  {p && (
                    <span className="cc-mono" data-family={p.family ?? undefined} aria-hidden="true">
                      {p.monogram}
                    </span>
                  )}
                  {p?.short ?? slug}
                </span>
              );
            })}
          </p>
        )}
        {i.themes.length > 0 && (
          <p className="cc-lib-themes">
            <span className="sr-only">Themes: </span>
            {i.themes.map((t) => t.replace(/-/g, ' ')).join(', ')}
          </p>
        )}
      </div>
    </li>
  );
}

export default function LibraryList({ items, protocols, id, busy }: LibraryListProps) {
  return (
    <ul className="cc-lib-list" id={id} aria-busy={busy || undefined}>
      {items.map((i) => (
        <LibraryEntry key={i.id} i={i} protocols={protocols} />
      ))}
    </ul>
  );
}
