import { useId, type ReactNode } from 'react';
import { cx } from './cx';
import { Icon, type IconName } from './icons';
import './kit.css';

export interface ChoiceOption<T extends string> {
  value: T;
  title: ReactNode;
  /** One line on the effect of the choice. */
  detail?: ReactNode;
  icon?: IconName;
  disabled?: boolean;
}

export interface ChoiceCardsProps<T extends string> {
  /** Accessible name of the group. */
  label: string;
  value: T;
  options: readonly ChoiceOption<T>[];
  onChange: (value: T) => void;
  className?: string;
}

/**
 * A radio group drawn as selectable cards (title, one-line effect, icon), two columns where they fit. Native radios
 * keep the keyboard model (one Tab stop, arrows move the choice); each radio covers its card, so its focus ring is
 * the card's.
 */
export function ChoiceCards<T extends string>({ label, value, options, onChange, className }: ChoiceCardsProps<T>) {
  const id = useId();
  return (
    <div role="radiogroup" aria-label={label} className={cx('pg-cards', className)}>
      {options.map((o, i) => {
        const on = o.value === value;
        const t = `${id}-t${i}`;
        const d = `${id}-d${i}`;
        return (
          <label key={o.value} className="pg-card" data-checked={on || undefined} data-disabled={o.disabled || undefined}>
            <input
              type="radio"
              className="pg-card__input"
              name={`${id}-choice`}
              value={o.value}
              checked={on}
              disabled={o.disabled}
              aria-labelledby={t}
              aria-describedby={o.detail ? d : undefined}
              onChange={() => onChange(o.value)}
            />
            <span className="pg-card__icon">
              <Icon name={o.icon ?? 'bolt'} />
            </span>
            {on ? (
              <span className="pg-card__tick">
                <Icon name="check" />
              </span>
            ) : null}
            <span className="pg-card__title" id={t}>
              {o.title}
            </span>
            {o.detail ? (
              <span className="pg-card__detail" id={d}>
                {o.detail}
              </span>
            ) : null}
          </label>
        );
      })}
    </div>
  );
}
