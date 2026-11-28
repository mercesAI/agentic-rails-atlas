import type { ReactNode } from 'react';
import { Code } from './Code';
import { cx } from './cx';
import { Icon, TONE_ICON } from './icons';
import './kit.css';

/** The state an outcome reports. Every tone has its own icon and words, so color never carries it alone. */
export type Tone = keyof typeof TONE_ICON;

export interface OutcomeProps {
  tone: Tone;
  /** A short verdict: "Paid", "Refused", "Escalation required". */
  headline: ReactNode;
  /** One line on what happened. */
  detail?: ReactNode;
  /** The code on the wire (an error string, a status), shown as a mono pill. */
  code?: string | null;
  /** A polite live region that reads the whole outcome on change (the default). */
  live?: boolean;
  /** Changes with every run, so the entrance plays again even when the words stay the same. */
  stamp?: string | number;
  className?: string;
  id?: string;
  /** Extra lines under the detail (a status trail, a hint). */
  children?: ReactNode;
}

const text = (n: ReactNode): string => (typeof n === 'string' || typeof n === 'number' ? String(n) : '');

/** The result of a run: icon, headline, detail and code, on a tinted plate with an edge in the tone's color. */
export function Outcome({ tone, headline, detail, code, live = true, stamp, className, id, children }: OutcomeProps) {
  const key = [tone, text(headline), code ?? '', text(detail), stamp ?? ''].join('|');
  return (
    <div
      id={id}
      className={cx('pg-outcome', className)}
      data-tone={tone}
      role={live ? 'status' : undefined}
      aria-live={live ? 'polite' : undefined}
      aria-atomic={live ? true : undefined}
    >
      {/* Keyed by the content: the live region stays, its content enters anew. */}
      <div className="pg-outcome__in" key={key}>
        <span className="pg-outcome__icon">
          <Icon name={TONE_ICON[tone]} />
        </span>
        <div className="pg-outcome__text">
          <p className="pg-outcome__head">
            <span className="pg-outcome__title">{headline}</span>
            {code ? <Code className="pg-pill">{code}</Code> : null}
          </p>
          {detail ? <p className="pg-outcome__detail">{detail}</p> : null}
          {children}
        </div>
      </div>
    </div>
  );
}

/** A small status mark for a row (a check, a step, a verifier result): icon plus word. */
export function Mark({ tone, children, className }: { tone: Tone; children: ReactNode; className?: string }) {
  return (
    <span className={cx('pg-mark', className)} data-tone={tone}>
      <Icon name={TONE_ICON[tone]} />
      {children}
    </span>
  );
}
