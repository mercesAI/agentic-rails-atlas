import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { clampNumber, numberToText, parseNumberText } from '@/lib/playground/number-input';
import { cx } from './cx';
import { Icon } from './icons';
import './kit.css';

export interface NumberFieldProps {
  label: ReactNode;
  value: number | null | undefined;
  /** Called with the parsed number on every edit, or null while the field is empty. */
  onChange: (value: number | null) => void;
  min?: number;
  max?: number;
  step?: number | 'any';
  disabled?: boolean;
  /** Put the label text after the input. */
  labelAfter?: boolean;
  /**
   * Minus and plus buttons beside the input (a quantity). They move by `step` (1 when it is 'any') within min and
   * max. The input keeps its own arrow keys, so the buttons stay out of the Tab order.
   */
  stepper?: boolean;
  /** Plain-text name for the stepper buttons ("Decrease quantity of ..."), when the label is not a string. */
  name?: string;
  className?: string;
}

/**
 * A controlled number input that keeps the typed text in local state, so clearing "60" to type "3" gives
 * "3" and not "603" even when the parent substitutes a default for null. min and max are clamped on blur.
 */
export function NumberField({ label, value, onChange, min, max, step = 1, disabled, labelAfter = false, stepper = false, name, className }: NumberFieldProps) {
  const [raw, setRaw] = useState(() => numberToText(value));
  const focused = useRef(false);
  const id = useId();
  useEffect(() => {
    if (!focused.current) setRaw(numberToText(value));
  }, [value]);
  const input = (
    <input
      id={stepper ? id : undefined}
      type="number"
      step={step}
      min={min}
      max={max}
      disabled={disabled}
      value={raw}
      onFocus={() => {
        focused.current = true;
      }}
      onChange={(e) => {
        setRaw(e.target.value);
        onChange(parseNumberText(e.target.value));
      }}
      onBlur={() => {
        focused.current = false;
        const n = parseNumberText(raw);
        if (n === null) {
          setRaw(numberToText(value));
          return;
        }
        const clamped = clampNumber(n, min, max);
        if (clamped !== n) onChange(clamped);
        setRaw(numberToText(clamped));
      }}
    />
  );
  const text = <span className="pg-field__label">{label}</span>;
  if (stepper) {
    const current = value ?? parseNumberText(raw) ?? min ?? 0;
    const by = typeof step === 'number' ? step : 1;
    const bump = (dir: 1 | -1) => {
      const next = clampNumber(current + dir * by, min, max);
      setRaw(numberToText(next));
      onChange(next);
    };
    const what = name ?? (typeof label === 'string' ? label : 'the value');
    return (
      <div className={cx('pg-field', 'pg-field--stepper', className)}>
        <label htmlFor={id} className="pg-field__label">
          {label}
        </label>
        <span className="pg-stepper">
          <button type="button" tabIndex={-1} className="pg-stepper__btn" aria-label={`Decrease ${what}`} disabled={disabled || (min !== undefined && current <= min)} onClick={() => bump(-1)}>
            <Icon name="minus" />
          </button>
          {input}
          <button type="button" tabIndex={-1} className="pg-stepper__btn" aria-label={`Increase ${what}`} disabled={disabled || (max !== undefined && current >= max)} onClick={() => bump(1)}>
            <Icon name="plus" />
          </button>
        </span>
      </div>
    );
  }
  return (
    <label className={cx('pg-field', className)}>
      {labelAfter ? input : text}
      {labelAfter ? text : input}
    </label>
  );
}
