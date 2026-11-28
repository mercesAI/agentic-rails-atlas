import { Children, type ReactNode } from 'react';
import { richText } from '../islands/text';
import { cx } from './cx';
import './kit.css';

export type NoteKind = 'simplification' | 'quirk' | 'example';

const TAGS: Record<NoteKind, string> = {
  simplification: 'Teaching simplification',
  quirk: 'Spec quirk',
  example: 'Example',
};

export interface NoteProps {
  kind: NoteKind;
  children: ReactNode;
  /** Replace the tag text, or pass false for no tag. */
  tag?: string | false;
  className?: string;
}

/** A tagged aside: a teaching simplification, a spec quirk or an example label. Dates in its text stay whole. */
export function Note({ kind, children, tag, className }: NoteProps) {
  const text = tag === undefined ? TAGS[kind] : tag;
  return (
    <p className={cx('pg-note', `pg-note--${kind}`, className)}>
      {text ? (
        <>
          <strong className="pg-note__tag">{text}:</strong>{' '}
        </>
      ) : null}
      {Children.map(children, (c) => (typeof c === 'string' ? richText(c) : c))}
    </p>
  );
}
