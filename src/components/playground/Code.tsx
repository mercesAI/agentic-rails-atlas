import { Fragment, type ReactNode } from 'react';
import { breakParts, breakText } from '@/lib/break-points';
import { cx } from './cx';

/** Hyphenated words up to this length stay whole; a longer one may still wrap at its hyphens (as ui/Breakable.astro). */
const KEEP_MAX = 20;

/** Words in `text`: a short word with a hyphen stays whole (a hyphen is a line-break opportunity in the browser). */
function words(text: string): ReactNode[] {
  return text.split(/(\s+)/).map((w, i) => (w.includes('-') && w.length <= KEEP_MAX && !/^\s+$/.test(w) ? <span key={i} className="pg-nb">{w}</span> : w));
}

/**
 * Inline code for identifiers, field names and enum values. A long identifier may wrap only between its parts
 * (after a slash, a dot, a colon or an underscore, lib/break-points.ts), never inside a word, so a phone column
 * shows `requires_buyer_input` as `requires_buyer_` / `input` at worst. `blob` is for opaque values (hex digests,
 * signatures, base64): they have no parts, so they may wrap anywhere.
 */
export function Code({ children, blob = false, className, id }: { children: string; blob?: boolean; className?: string; id?: string }) {
  if (blob) {
    return (
      <code id={id} className={cx('pg-code', 'pg-blob', className)}>
        {children}
      </code>
    );
  }
  // A part that is a digest or an address (the tail of eip155:402402:0x1D00...8004) has no parts of its own: it may
  // wrap anywhere, as a blob does, instead of running past the column.
  const parts = breakParts(children);
  return (
    <code id={id} className={cx('pg-code', className)}>
      {parts.map((p, i) => (
        <Fragment key={i}>
          {i > 0 && <wbr />}
          {isBlob(p.replace(/[.,;:)]+$/, '')) ? <span className="pg-blob">{p}</span> : words(p)}
        </Fragment>
      ))}
    </code>
  );
}

/** A digest, signature or base64 run: long, no spaces, several digits. It has no parts to wrap between. */
const BLOB = /^[A-Za-z0-9+/=_-]{20,}$/;
const isBlob = (word: string) => BLOB.test(word) && (word.match(/\d/g)?.length ?? 0) >= 4;

/**
 * A sentence from a simulation (a check's detail) that may hold digests and identifiers: a digest or base64 run may
 * wrap anywhere, an identifier only between its parts, and every other word stays whole.
 */
export function Prose({ children }: { children: string }) {
  return (
    <>
      {children.split(/(\s+)/).map((w, i) => {
        const core = w.replace(/[.,;:)]+$/, '');
        if (isBlob(core)) {
          return (
            <span key={i} className="pg-blob">
              {w}
            </span>
          );
        }
        return /\s/.test(w) ? w : <Breakable key={i}>{w}</Breakable>;
      })}
    </>
  );
}

/**
 * Plain text whose long identifiers wrap only between their parts (labels and sentences that name fields), including
 * the two sides of a long call (`transferWithAuthorization(from, ...)`).
 */
export function Breakable({ children }: { children: string }) {
  const parts = breakText(children);
  return (
    <>
      {parts.map((p, i) => (
        <Fragment key={i}>
          {i > 0 && <wbr />}
          {p}
        </Fragment>
      ))}
    </>
  );
}
