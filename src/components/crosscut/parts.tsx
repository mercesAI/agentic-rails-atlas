/** Small shared pieces for the cross-cutting islands and their server-rendered tables. */
import { Fragment, type ReactNode } from 'react';
import { breakParts } from '../../lib/break-points';
import { citeLabel } from '../../lib/cite-format';
import type { ProtocolInfo, SourceNumbers } from './lib/protocols';
import { SUPPORT_TEXT, type Support } from './lib/controls';

export { ConfBadge } from '../ui/ConfBadge';

/**
 * Citation marker the global CitationDrawer opens on click (it listens for [data-cite]). The React twin of
 * ui/Cite.astro: the visible text collapses runs into ranges and caps the parts ("11, 34-36, +5"), and screen
 * readers hear every number.
 */
export function CiteMarker({ sources, numbers }: { sources: string[]; numbers: SourceNumbers }) {
  if (sources.length === 0) return null;
  const ns = [...new Set(sources.map((s) => numbers[s]).filter((n): n is number => typeof n === 'number'))].sort((a, b) => a - b);
  if (ns.length === 0)
    return (
      <sup className="cite">
        <a href="#sources" data-cite={sources.join(' ')} data-missing={sources.join(' ')}>
          [?]<span className="sr-only"> citation pending</span>
        </a>
      </sup>
    );
  const full = ns.join(', ');
  const label = citeLabel(ns);
  return (
    <sup className="cite">
      <a href={`#src-${ns[0]}`} data-cite={sources.join(' ')}>
        {label === full ? (
          <>
            <span className="sr-only">{ns.length === 1 ? 'Source ' : 'Sources '}</span>[{full}]
          </>
        ) : (
          <>
            <span className="sr-only">Sources {full}</span>
            <span aria-hidden="true">[{label}]</span>
          </>
        )}
      </a>
    </sup>
  );
}

/** Hyphenated tokens up to this length that hold a digit (a date, ERC-8004, draft-01) stay on one line. */
const KEEP_MAX = 20;

/**
 * Plain text whose long identifiers (paths, dotted names, snake_case fields) may wrap between their parts
 * (lib/break-points.ts), never inside one: a narrow column wraps "mcp.visa.com/.well-known/jwks" after a dot or a
 * slash, and a short hyphenated id with a digit (ERC-8004, 2026-11-21) stays whole. The React twin of
 * ui/Breakable.astro.
 */
export function Brk({ text }: { text: string }) {
  const parts = breakParts(text);
  return (
    <>
      {parts.map((p, i) => (
        <Fragment key={i}>
          {i > 0 && <wbr />}
          {p.split(/(\S+-\S+)/).map((seg, j) =>
            j % 2 === 1 && /\d/.test(seg) && seg.length <= KEEP_MAX ? (
              <span key={j} className="keep-id">
                {seg}
              </span>
            ) : (
              seg
            ),
          )}
        </Fragment>
      ))}
    </>
  );
}

/** Control support level: text plus a distinct mark shape. */
export function SupportMark({ support }: { support: Support }) {
  return (
    <span className="cc-support" data-support={support}>
      <span className="cc-support__mark" aria-hidden="true" />
      {SUPPORT_TEXT[support]}
    </span>
  );
}

export function InProgressTag({ label = 'In progress' }: { label?: string }) {
  return <span className="cc-progress">{label}</span>;
}

/** The protocol's monogram tile in its family hue (decorative: the name always follows it). */
export function MonoTile({ p }: { p: ProtocolInfo }) {
  return (
    <span className="cc-mono" data-family={p.family ?? undefined} aria-hidden="true">
      {p.monogram}
    </span>
  );
}

export function ProtocolLabel({ p, link = true }: { p: ProtocolInfo; link?: boolean }) {
  return (
    <span className="cc-plabel">
      <MonoTile p={p} />
      {link && p.hasPage ? <a href={`/p/${p.slug}/`}>{p.short}</a> : <span>{p.short}</span>}
    </span>
  );
}

/** A filter that is on or off: the toggle chip primitive (ui.css) with a drawn check, so state never rests on color. */
export function ToggleChip({
  pressed,
  onToggle,
  children,
  family,
  count,
  disabled,
  title,
}: {
  pressed: boolean;
  onToggle: () => void;
  children: ReactNode;
  /** Tints the pressed chip with the protocol's family hue. */
  family?: string | null;
  count?: number;
  disabled?: boolean;
  title?: string;
}) {
  return (
    <button
      type="button"
      className="toggle-chip cc-chip"
      aria-pressed={pressed}
      onClick={onToggle}
      disabled={disabled}
      data-family={family ?? undefined}
      title={title}
    >
      <span className="toggle-chip__check" aria-hidden="true" />
      <span className="cc-chip__text">{children}</span>
      {count !== undefined && <span className="toggle-chip__count">{count}</span>}
    </button>
  );
}

/** A search field with a drawn magnifier; the label is the field's name for assistive technology. */
export function SearchField({
  id,
  label,
  value,
  onChange,
  placeholder,
  visibleLabel = false,
}: {
  id: string;
  label: ReactNode;
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  visibleLabel?: boolean;
}) {
  return (
    <div className="cc-search">
      <label htmlFor={id} className={visibleLabel ? 'cc-field__label' : 'sr-only'}>
        {label}
      </label>
      <span className="cc-search__box">
        <svg className="cc-search__icon" viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" focusable="false">
          <circle cx="7" cy="7" r="4.6" fill="none" stroke="currentColor" strokeWidth="1.5" />
          <path d="m10.5 10.5 3.5 3.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
        </svg>
        <input
          id={id}
          className="input cc-search__input"
          type="search"
          value={value}
          placeholder={placeholder}
          autoComplete="off"
          enterKeyHint="search"
          onChange={(e) => onChange(e.target.value)}
        />
      </span>
    </div>
  );
}

/** "a, b and c": a list of names in running text. */
export function joinNames(names: string[]): string {
  if (names.length <= 1) return names[0] ?? '';
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}
