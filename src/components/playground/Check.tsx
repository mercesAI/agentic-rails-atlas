import type { ReactNode } from 'react';
import { Code } from './Code';
import { cx } from './cx';
import './kit.css';

export interface CheckProps {
  label: ReactNode;
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
  /** An identifier the option sets (a status, a field), on its own line under the label. */
  code?: string;
  /** A muted line under the label. */
  hint?: ReactNode;
  className?: string;
}

/** A checkbox row: the box, then the label; a long identifier never splits inside a word. */
export function Check({ label, checked, onChange, disabled, code, hint, className }: CheckProps) {
  return (
    <label className={cx('pg-check', className)} data-disabled={disabled || undefined}>
      <input type="checkbox" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      <span className="pg-check__text">
        <span>{label}</span>
        {code ? <Code className="pg-check__code">{code}</Code> : null}
        {hint ? <span className="pg-check__hint">{hint}</span> : null}
      </span>
    </label>
  );
}
