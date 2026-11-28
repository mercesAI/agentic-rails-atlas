import { useLayoutEffect, useRef } from 'react';
import { Code } from './Code';
import { cx } from './cx';
import { Icon } from './icons';
import './kit.css';

export interface TrailStep {
  id: string;
  /** Shown as code when it is an identifier (a status value), else as text. */
  label: string;
  code?: boolean;
  state?: 'current' | 'visited';
}

/**
 * Every state of a lifecycle in order, as chips joined by a line: visited ones carry a check, the current one a filled
 * marker (and aria-current), so the state never rests on color alone. A chip that starts a new line drops its joining
 * line (measured after layout).
 */
export function StatusTrail({ label, steps, className }: { label: string; steps: readonly TrailStep[]; className?: string }) {
  const ref = useRef<HTMLOListElement>(null);
  useLayoutEffect(() => {
    const list = ref.current;
    if (!list) return;
    const mark = () => {
      let top: number | null = null;
      for (const li of Array.from(list.children) as HTMLElement[]) {
        const t = li.offsetTop;
        li.toggleAttribute('data-line-start', top !== null && t > top + 2);
        top = t;
      }
    };
    mark();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(mark);
    ro.observe(list);
    return () => ro.disconnect();
  }, [steps]);
  return (
    <ol className={cx('pg-trail', className)} aria-label={label} ref={ref}>
      {steps.map((s) => (
        <li key={s.id} className="pg-trail__step" data-state={s.state} aria-current={s.state === 'current' ? 'step' : undefined}>
          {s.state === 'current' ? <Icon name="play" /> : s.state === 'visited' ? <Icon name="check" /> : null}
          {s.code ? <Code>{s.label}</Code> : <span>{s.label}</span>}
          {s.state === 'current' ? <span className="sr-only"> (current)</span> : s.state === 'visited' ? <span className="sr-only"> (visited)</span> : null}
        </li>
      ))}
    </ol>
  );
}
