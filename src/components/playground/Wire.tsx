import { useId, useState, type ReactNode } from 'react';
import { pretty } from '@/lib/playground/util';
import { cx } from './cx';
import './kit.css';

export interface WireProps {
  title: ReactNode;
  /** The wire form: headers, a token, an HTTP message. */
  text: string;
  /** Decoded view behind the toggle: a string is shown as is, anything else is pretty-printed JSON. */
  decoded?: unknown;
  /** A line between the title and the text, for example an example label. */
  note?: ReactNode;
  decodeLabel?: string;
  encodedLabel?: string;
  /** Show the decoded view in a second block under the wire form instead of replacing it. */
  stacked?: boolean;
  /** Render the title as a heading, a plain paragraph or a small muted caption. */
  titleAs?: 'h4' | 'p' | 'caption';
  /** Accessible name of the text block; defaults to the title when it is a string. */
  label?: string;
  className?: string;
  /**
   * "soft" wraps at spaces and breaks only a token longer than the line (base64 blobs); "none" keeps the text on one
   * line per source line and scrolls sideways (JSON, HTTP).
   */
  wrap?: 'soft' | 'none';
  /** Wrapping of the decoded view; pretty-printed JSON keeps its lines by default. */
  decodedWrap?: 'soft' | 'none';
}

/** A wire-format artifact with an optional decode toggle. The scrollable block is keyboard focusable. */
export function Wire({ title, text, decoded, note, decodeLabel = 'Decode', encodedLabel = 'Show encoded', stacked = false, titleAs = 'h4', label, className, wrap = 'soft', decodedWrap }: WireProps) {
  const [showDecoded, setShowDecoded] = useState(false);
  const id = useId();
  const name = label ?? (typeof title === 'string' ? title : 'Wire format');
  const hasDecoded = decoded !== undefined;
  const decodedText = typeof decoded === 'string' ? decoded : pretty(decoded);
  const dWrap = decodedWrap ?? (typeof decoded === 'string' ? wrap : 'none');
  const Title = titleAs === 'h4' ? 'h4' : 'p';
  const titleClass = titleAs === 'h4' ? 'pg-wire__title' : titleAs === 'caption' ? 'pg-wire__caption' : 'pg-wire__text';
  const preClass = (w: 'soft' | 'none') => cx('pg-pre', w === 'none' && 'pg-pre--nowrap');
  const toggle = hasDecoded ? (
    <button
      type="button"
      className="btn btn--ghost btn--sm pg-wire__toggle"
      aria-pressed={stacked ? undefined : showDecoded}
      aria-expanded={stacked ? showDecoded : undefined}
      aria-controls={stacked ? `${id}-decoded` : undefined}
      onClick={() => setShowDecoded((v) => !v)}
    >
      {showDecoded ? encodedLabel : decodeLabel}
    </button>
  ) : null;
  const inPlace = !stacked && showDecoded;
  return (
    <div className={cx('pg-wire', className)}>
      <div className="pg-wire__head">
        <Title className={titleClass}>{title}</Title>
        {!stacked && toggle}
      </div>
      {note}
      {/* Scrollable code must be keyboard focusable (axe scrollable-region-focusable). */}
      {/* eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex */}
      <pre className={preClass(inPlace ? dWrap : wrap)} tabIndex={0} aria-label={hasDecoded && !stacked ? `${name}, ${showDecoded ? 'decoded' : 'encoded'}` : name}>
        {inPlace ? decodedText : text}
      </pre>
      {stacked && toggle}
      {stacked && showDecoded && (
        // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex
        <pre id={`${id}-decoded`} className={preClass(dWrap)} tabIndex={0} aria-label={`${name}, decoded`}>
          {decodedText}
        </pre>
      )}
    </div>
  );
}
