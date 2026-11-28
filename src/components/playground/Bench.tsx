import { createContext, useContext, useEffect, useId, useLayoutEffect, useRef, useState, type ElementType, type ReactNode, type RefObject } from 'react';
import { cx } from './cx';
import { useFrame } from './frame';
import { Icon, TONE_ICON } from './icons';
import type { Tone } from './Outcome';
import './kit.css';

/** The bench is two panes when it is at least this wide (kit.css uses the same 45rem container query). */
export const BENCH_WIDE_REM = 45;

interface BenchState {
  narrow: boolean;
}
const BenchContext = createContext<BenchState>({ narrow: false });

/** True while the bench is one column (phones, small tablets): control sets fold and the action bar shows. */
export function useBench(): BenchState {
  return useContext(BenchContext);
}

function useNarrow(ref: RefObject<HTMLElement | null>): boolean {
  const [narrow, setNarrow] = useState(() => typeof window !== 'undefined' && window.innerWidth < 1024);
  useLayoutEffect(() => {
    // The frame is the size container kit.css queries, so the panes and this answer change at the same width.
    const el = ref.current?.closest<HTMLElement>('.pg') ?? ref.current;
    if (!el) return;
    const measure = () => {
      const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
      const w = el.getBoundingClientRect().width;
      // A hidden tab panel measures 0: keep the last answer until it shows.
      if (w > 0) setNarrow(w < BENCH_WIDE_REM * rem);
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [ref]);
  return narrow;
}

export interface BenchStatus {
  tone: Tone;
  /** A few words: "Paid", "Refused". */
  text: string;
}

export interface BenchProps {
  /** The controls pane: settings, scenarios, failure injection. Sticky beside the result on wide screens. */
  controls: ReactNode;
  /** Pinned at the top of the result pane while the result scrolls under it. */
  outcome?: ReactNode;
  /** The result pane: timeline, checks, wire formats. */
  result: ReactNode;
  /** The main action, repeated in the phone action bar. */
  run?: { label: string; onClick: () => void; disabled?: boolean };
  /** The last outcome in a few words, for the phone action bar (a button that brings the result into view). */
  status?: BenchStatus | null;
  /** Names the controls pane for assistive technology. */
  controlsLabel?: string;
  /** "stack" keeps one column at every width (wide editors above the result); "split" is two panes from 45rem. */
  layout?: 'split' | 'stack';
  className?: string;
}

/**
 * The playground workbench. From 45rem wide: controls on the left (sticky under the site header, scrolling on
 * their own when taller than the screen) and the result on the right with the outcome pinned at its top. Narrower:
 * one column, control sets fold into disclosures, and once the controls have scrolled away an action bar (the main
 * action, Reset and the last outcome) stays at the bottom of the screen while the rest of the bench is in view.
 */
export function Bench({ controls, outcome, result, run, status, controlsLabel = 'Settings', layout = 'split', className }: BenchProps) {
  const ref = useRef<HTMLDivElement>(null);
  const resultRef = useRef<HTMLDivElement>(null);
  const outcomeRef = useRef<HTMLDivElement>(null);
  const controlsRef = useRef<HTMLDivElement>(null);
  const narrow = useNarrow(ref);
  const { reset } = useFrame();
  const hasOutcome = Boolean(outcome);
  // The action bar shows once the controls (with their own run button) have left the screen, so it never covers them.
  const [barShown, setBarShown] = useState(false);
  useEffect(() => {
    const el = controlsRef.current;
    if (!narrow || !el || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver(([entry]) => setBarShown(entry ? !entry.isIntersecting && entry.boundingClientRect.top < 0 : false));
    io.observe(el);
    return () => io.disconnect();
  }, [narrow]);
  // While the action bar is on screen, the page's back-to-top button (Base.astro) rises above it: site.css adds
  // --bottom-bar on the root to the button's distance from the bottom edge.
  const barRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const bar = barRef.current;
    const root = document.documentElement;
    if (!narrow || !barShown || !bar || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver(([entry]) => {
      if (entry?.isIntersecting) root.style.setProperty('--bottom-bar', `${Math.round(entry.boundingClientRect.height)}px`);
      else root.style.removeProperty('--bottom-bar');
    });
    io.observe(bar);
    return () => {
      io.disconnect();
      root.style.removeProperty('--bottom-bar');
    };
  }, [narrow, barShown]);
  // Sticky parts of the result (a lane header) sit under the pinned outcome: its height is --pg-outcome-h.
  useLayoutEffect(() => {
    const box = outcomeRef.current;
    const pane = resultRef.current;
    if (!box || !pane || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => pane.style.setProperty('--pg-outcome-h', `${Math.round(box.getBoundingClientRect().height)}px`));
    ro.observe(box);
    return () => ro.disconnect();
  }, [hasOutcome]);
  return (
    <BenchContext.Provider value={{ narrow }}>
      <div className={cx('pg-bench', layout === 'stack' && 'pg-bench--stack', className)} ref={ref}>
        <div className="pg-bench__grid">
          <div className="pg-bench__controls" role="group" aria-label={controlsLabel} ref={controlsRef}>
            {controls}
          </div>
          <div className="pg-bench__result" ref={resultRef}>
            {outcome ? (
              <div className="pg-bench__outcome" ref={outcomeRef}>
                {outcome}
              </div>
            ) : null}
            {result}
          </div>
        </div>
        {narrow ? (
          <div className="pg-bar" data-print="hide" data-shown={barShown || undefined} ref={barRef}>
            {status ? (
              <button
                type="button"
                className="pg-bar__status"
                data-tone={status.tone}
                aria-label={`${status.text}. Show the result`}
                onClick={() => resultRef.current?.scrollIntoView({ block: 'start' })}
              >
                <Icon name={TONE_ICON[status.tone]} />
                <span className="pg-bar__text">{status.text}</span>
              </button>
            ) : (
              <span className="pg-bar__status pg-bar__status--none" />
            )}
            <span className="pg-bar__actions">
              {run ? (
                <button type="button" className="btn btn--primary" onClick={run.onClick} disabled={run.disabled}>
                  {run.label}
                </button>
              ) : null}
              <button type="button" className="btn pg-bar__reset" onClick={reset} aria-label="Reset the simulation" title="Reset">
                <Icon name="reset" />
              </button>
            </span>
          </div>
        ) : null}
      </div>
    </BenchContext.Provider>
  );
}

export interface ControlSetProps {
  title: ReactNode;
  /** The current choice in a few words, shown on the folded summary. */
  summary?: ReactNode;
  children: ReactNode;
  /** Fold into a disclosure on narrow benches (the default). */
  fold?: boolean;
  /** Open when folded (for the one set a reader needs first). */
  defaultOpen?: boolean;
  /** The heading element of the set on wide benches. */
  as?: ElementType;
  className?: string;
}

/** A flat, tinted group of controls with a title. On a narrow bench it folds, with the current choice on its summary. */
export function ControlSet({ title, summary, children, fold = true, defaultOpen = false, as: Heading = 'h3', className }: ControlSetProps) {
  const { narrow } = useBench();
  const id = useId();
  if (narrow && fold) {
    return (
      <details className={cx('pg-set', 'pg-set--fold', className)} open={defaultOpen || undefined}>
        <summary className="pg-set__sum">
          <span className="pg-set__heads">
            <span className="pg-set__title">{title}</span>
            {summary ? <span className="pg-set__value">{summary}</span> : null}
          </span>
        </summary>
        <div className="pg-set__body">{children}</div>
      </details>
    );
  }
  return (
    <section className={cx('pg-set', className)} aria-labelledby={id}>
      <Heading id={id} className="pg-set__title">
        {title}
      </Heading>
      <div className="pg-set__body">{children}</div>
    </section>
  );
}
