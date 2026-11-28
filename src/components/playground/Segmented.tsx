import { useId, useRef, type CSSProperties, type KeyboardEvent, type ReactNode } from 'react';
import { nextRadioValue } from '@/lib/client/roving-radio';
import { cx } from './cx';
import './kit.css';

export interface SegmentedOption<T extends string> {
  value: T;
  label: string;
  /** Shown but not selectable (for example an option the chosen version does not define). */
  disabled?: boolean;
}

export interface SegmentedProps<T extends string> {
  label: string;
  value: T;
  options: readonly SegmentedOption<T>[];
  onChange: (value: T) => void;
  /** Show the label as text above the group instead of an aria-label only. */
  showLabel?: boolean;
  /** A line under the group about the current choice (described by the group). */
  description?: ReactNode;
  className?: string;
}

/**
 * Radiogroup with roving focus: arrows, Home and End move the selection and the focus together, skipping disabled
 * options. Drawn with the site's .segmented control: options share one width and the thumb slides to the choice
 * (--seg-n and --seg-i).
 */
export function Segmented<T extends string>({ label, value, options, onChange, showLabel = false, description, className }: SegmentedProps<T>) {
  const labelId = useId();
  const descId = useId();
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const enabled = options.filter((o) => !o.disabled).map((o) => o.value);
  const onKey = (e: KeyboardEvent<HTMLButtonElement>) => {
    const next = nextRadioValue(enabled, value, e.key);
    if (next === null) return;
    e.preventDefault();
    onChange(next);
    refs.current[options.findIndex((o) => o.value === next)]?.focus();
  };
  const index = options.findIndex((o) => o.value === value);
  // The thumb's place; without a selected option it hides (kit.css).
  const style = { '--seg-n': options.length, '--seg-i': Math.max(index, 0) } as CSSProperties;
  // The first enabled option takes the Tab stop when the value matches none.
  const tabbable = index >= 0 ? value : enabled[0];
  const group = (
    <div
      className={cx('segmented', index < 0 && 'segmented--none', className)}
      style={style}
      data-many={options.length >= 3 || undefined}
      role="radiogroup"
      aria-label={showLabel ? undefined : label}
      aria-labelledby={showLabel ? labelId : undefined}
      aria-describedby={description ? descId : undefined}
    >
      {options.map((o, i) => (
        <button
          key={o.value}
          ref={(el) => {
            refs.current[i] = el;
          }}
          type="button"
          role="radio"
          aria-checked={value === o.value}
          disabled={o.disabled}
          tabIndex={o.value === tabbable ? 0 : -1}
          className="segmented__btn"
          onClick={() => onChange(o.value)}
          onKeyDown={onKey}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
  const hint = description ? (
    <span className="pg-group__hint" id={descId}>
      {description}
    </span>
  ) : null;
  if (!showLabel) {
    return hint ? (
      <div className="pg-group">
        {group}
        {hint}
      </div>
    ) : (
      group
    );
  }
  return (
    <div className="pg-group">
      <span className="pg-group__label" id={labelId}>
        {label}
      </span>
      {group}
      {hint}
    </div>
  );
}
