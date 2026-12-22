import { isTypingTarget } from '../../lib/shortcuts';
import { useEffect, useMemo, useReducer, useRef, useState, type ReactNode } from 'react';
import { richText } from './text';
import type { Flow } from '../../lib/schemas';
import {
  SPEEDS,
  announceStep,
  arrowGeometry,
  initialPlayerState,
  keyToAction,
  orderSteps,
  playerReducer,
  scrollIntoList,
  stepDelay,
  type FlowStep,
  type PlayerAction,
  type PlayerState,
} from '../protocol/lib/flow-player';

interface Props {
  flow: Flow;
  /** Source id to footer number, so the player can show [N] for the flow sources. */
  sourceIndex?: Record<string, number>;
  /**
   * Steps whose example payload is not in `flow` but in `payloadsUrl`, a JSON object keyed by
   * step number (lib/flows/player-props.ts): the server renders only the first step.
   */
  deferred?: number[];
  payloadsUrl?: string | null;
  /** Heading id prefix when several players share a page. */
  idPrefix?: string;
  /** Heading level of the step title. Use 3 when the player sits directly under an h2. Default 4. */
  headingLevel?: 3 | 4;
  /**
   * Where the hidden copies that hold the player at its tallest step are rendered: 'server' (default) for a player
   * shown when the page loads, so it never changes height; 'client' for one in a closed disclosure, which hydrates
   * when the reader opens it, so the page does not carry its copies.
   */
  reserve?: 'server' | 'client';
}

const PAYLOAD_LABELS: Record<string, string> = {
  http: 'HTTP',
  json: 'JSON',
  jwt: 'JWT',
  'sd-jwt': 'SD-JWT',
  eip712: 'EIP-712 typed data',
  solidity: 'Solidity',
  text: 'Text',
};

function formatPayload(format: string, content: string): string {
  if (format === 'json' || format === 'eip712') {
    try {
      return JSON.stringify(JSON.parse(content), null, 2);
    } catch {
      return content;
    }
  }
  return content;
}

function usePrefersReducedMotion(): boolean {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    setReduced(mq.matches);
    const on = (e: MediaQueryListEvent) => setReduced(e.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  return reduced;
}

/**
 * Text with dates kept whole and break opportunities inside long identifiers (islands/text.tsx), so a narrow player
 * never splits one mid-word: after slashes, dots, colons and underscores, between the words of a long camelCase name,
 * and after the opening bracket of a long call such as validationRequest(validatorAddress, ...).
 */
const breakable = (text: string): ReactNode => richText(text);

/** Toolbar glyphs, drawn inline (20 by 20, stroked in the button color). */
function Glyph({ d, fill = false }: { d: string; fill?: boolean }) {
  return (
    <svg className="fp__glyph" viewBox="0 0 20 20" width="18" height="18" aria-hidden="true" focusable="false" data-fill={fill ? '' : undefined}>
      <path d={d} />
    </svg>
  );
}
const GLYPH = {
  first: 'M5.5 4.5v11M15 5l-6 5 6 5',
  back: 'M12.5 5l-5 5 5 5',
  next: 'M7.5 5l5 5-5 5',
  last: 'M14.5 4.5v11M5 5l6 5-6 5',
  play: 'M6.5 4.5v11l9-5.5z',
  pause: 'M7 4.5v11M13 4.5v11',
};

/**
 * Interactive sequence player for a Flow (ARCHITECTURE.md Section 6).
 * Play, pause, step, speed, payload view, trust-boundary highlight, failure
 * branches toggle, spec links, keyboard (arrows, space, Home, End), aria-live.
 * The player keeps one height while it plays: every step's text is laid out in the same grid cell (the hidden copies
 * only size it), the payload sits in a fixed frame, and the trust-boundary line keeps its row on every step. So the
 * page under it never moves while it plays. A narrow player (text over payload) holds that height only from Play until
 * the reader steps by hand (state.hold); at rest it takes the current step's room, so a short step leaves no gap.
 */
type Payload = NonNullable<Flow['steps'][number]['payload']>;

export default function FlowPlayer({ flow, sourceIndex = {}, deferred = [], payloadsUrl = null, idPrefix, headingLevel = 4, reserve = 'server' }: Props) {
  const StepHeading = `h${headingLevel}` as 'h3' | 'h4';
  const steps = useMemo(() => orderSteps(flow.steps), [flow.steps]);
  const actorIds = useMemo(() => flow.actors.map((a) => a.id), [flow.actors]);
  const labels = useMemo(() => new Map(flow.actors.map((a) => [a.id, a.label])), [flow.actors]);
  const label = (id: string) => labels.get(id) ?? id;
  const total = steps.length;
  /** The narrowest a lane may get: room for the longest word of any actor name, at 0.6 em a character (the width the
   *  lanes were tuned to; the text face's ch is wider, so the unit is em). */
  const laneMin = `${Math.round(Math.max(8, ...flow.actors.flatMap((a) => a.label.split(/\s+/).map((w) => w.length + 3))) * 6) / 10}em`;
  const hasPayloads = deferred.length > 0 || flow.steps.some((s) => s.payload);

  const [state, dispatch] = useReducer(
    (s: PlayerState, a: PlayerAction) => playerReducer(s, a, total),
    initialPlayerState,
  );
  const [showPayload, setShowPayload] = useState(true);
  const [showFailures, setShowFailures] = useState(false);
  // The deferred payloads load as soon as the player hydrates, before the reader leaves the first step.
  // A failed load is tried again when the browser comes back online and when the reader reaches a step
  // whose payload is missing (attempt counts the tries).
  const [payloads, setPayloads] = useState<Record<string, Payload> | null>(null);
  const [payloadsFailed, setPayloadsFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!payloadsUrl || payloads) return;
    let live = true;
    fetch(payloadsUrl)
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json() as Promise<Record<string, Payload>>;
      })
      .then((data) => {
        if (!live) return;
        setPayloads(data);
        setPayloadsFailed(false);
      })
      .catch(() => live && setPayloadsFailed(true));
    return () => {
      live = false;
    };
    // payloads is read only to skip a fetch once they are in; a change of it must not start one.
  }, [payloadsUrl, attempt]);
  useEffect(() => {
    if (!payloadsFailed) return;
    const retry = () => setAttempt((n) => n + 1);
    window.addEventListener('online', retry);
    return () => window.removeEventListener('online', retry);
  }, [payloadsFailed]);
  const reduced = usePrefersReducedMotion();
  // A client reserve renders its copies right after hydration (the first client render matches the server's).
  const [ghosts, setGhosts] = useState(reserve === 'server');
  useEffect(() => {
    if (!ghosts) setGhosts(true);
  }, []);
  const rootRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLOListElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const copyRef = useRef<HTMLDivElement>(null);
  const baseId = idPrefix ?? `fp-${flow.id}`;

  useEffect(() => {
    if (!state.playing) return;
    const t = window.setTimeout(() => dispatch({ type: 'tick' }), stepDelay(state.speed));
    return () => window.clearTimeout(t);
  }, [state.playing, state.index, state.speed, dispatch]);

  useEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      if (isTypingTarget(target)) return;
      // The payload scrolls with every key; the step list (a column of buttons) keeps the vertical keys for scrolling; links keep Enter and Space.
      if (target?.closest('pre, a')) return;
      if (target?.closest('.fp__steps') && ['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown'].includes(e.key)) return;
      if ((e.key === ' ' || e.key === 'Spacebar') && tag === 'BUTTON') return;
      const action = keyToAction(e.key);
      if (!action) return;
      e.preventDefault();
      dispatch(action);
    };
    el.addEventListener('keydown', onKey);
    // Marks the player once its keys work (tests wait for it: the island is client:visible).
    el.setAttribute('data-keys', 'ready');
    return () => {
      el.removeEventListener('keydown', onKey);
      el.removeAttribute('data-keys');
    };
  }, [dispatch]);

  // The current step stays in sight inside the step list only (the page itself never scrolls for it), and on a
  // narrow stage that scrolls sideways the step's two lanes come into view.
  useEffect(() => {
    const list = listRef.current;
    const item = list?.querySelector<HTMLElement>('[aria-current="step"]');
    if (list && item) scrollIntoList(list, item);
    const strip = stageRef.current;
    if (strip && strip.scrollWidth > strip.clientWidth + 1) {
      const lanes = [...strip.querySelectorAll<HTMLElement>('.fp__lane[data-active]')];
      if (lanes.length) {
        const s = strip.getBoundingClientRect();
        const lo = Math.min(...lanes.map((l) => l.getBoundingClientRect().left)) - s.left + strip.scrollLeft;
        const hi = Math.max(...lanes.map((l) => l.getBoundingClientRect().right)) - s.left + strip.scrollLeft;
        if (lo < strip.scrollLeft || hi > strip.scrollLeft + strip.clientWidth) strip.scrollLeft = Math.max(0, Math.min(lo, hi - strip.clientWidth));
      }
    }
  }, [state.index]);

  // The step text fades in on a change, in place (no remount, so a focused link keeps its focus).
  const firstRender = useRef(true);
  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false;
      return;
    }
    if (reduced) return;
    copyRef.current?.querySelector('.fp__current')?.animate?.([{ opacity: 0.2, translate: '0 4px' }, { opacity: 1, translate: '0 0' }], {
      duration: 220,
      easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)',
    });
  }, [state.index, reduced]);

  const step = steps[state.index];
  const payload = step?.payload ?? (step ? payloads?.[String(step.n)] : undefined);
  const payloadPending = !payload && step !== undefined && deferred.includes(step.n);
  useEffect(() => {
    if (payloadPending && payloadsFailed) setAttempt((n) => n + 1);
    // Only a step change is a reason to try again; the failure itself is handled above.
  }, [state.index]);
  if (!step) return <p className="fp-empty">This flow has no steps yet.</p>;
  const geo = arrowGeometry(step, actorIds);
  const n = actorIds.length;
  const center = (i: number) => ((i + 0.5) / n) * 100;
  const left = Math.min(center(geo.from), center(geo.to));
  const width = Math.abs(center(geo.to) - center(geo.from));
  const flowSourceNums = [...new Set(flow.sources.map((s) => sourceIndex[s]).filter((x): x is number => Boolean(x)))].sort(
    (a, b) => a - b,
  );
  const atStart = state.index === 0;
  const atEnd = state.index >= total - 1;

  /** The text of one step. The hidden copies use plain elements: no heading, no link, nothing focusable. */
  const copy = (s: FlowStep, ghost: boolean): ReactNode => (
    <>
      <p className={ghost ? 'fp__count-line' : 'fp__count fp__count-line'}>
        <span className="fp__count-n">Step {s.n} of {total}</span>
        <span className="fp__route">
          {label(s.from)} <span aria-hidden="true">to</span>
          <span className="sr-only">to</span> {label(s.to)}
        </span>
      </p>
      {ghost ? (
        <p className="fp__title-text">{breakable(s.label)}</p>
      ) : (
        <StepHeading className="fp__title fp__title-text" id={`${baseId}-step-title`}>
          {breakable(s.label)}
        </StepHeading>
      )}
      <p className="fp__text">{breakable(s.detail)}</p>
      {s.specRef && (
        <p className="fp__spec">
          {ghost ? (
            <span>Spec{s.specRef.section ? `: ${s.specRef.section}` : ''}</span>
          ) : (
            <a href={s.specRef.url} rel="noopener noreferrer external">
              Spec{s.specRef.section ? `: ${s.specRef.section}` : ''}
              <span className="sr-only"> for step {s.n} (external link)</span>
            </a>
          )}
        </p>
      )}
      {showFailures && (
        <div className="fp__failures">
          <p className="fp__failures-title">Failure branches at this step</p>
          {s.failures?.length ? (
            <ul>
              {s.failures.map((f, i) => (
                <li key={i}>
                  <strong>If {breakable(f.condition.replace(/\.$/, ''))}:</strong> {breakable(f.outcome)}
                </li>
              ))}
            </ul>
          ) : (
            <p>No failure branch is defined for this step.</p>
          )}
        </div>
      )}
      {s.controlPoint && (
        <p className="fp__note">
          <strong>Control point:</strong> {breakable(s.controlPoint)}
        </p>
      )}
      {s.observable && (
        <p className="fp__note">
          <strong>Observable:</strong> {breakable(s.observable)}
        </p>
      )}
    </>
  );

  return (
    <div
      className="fp"
      // The step title is an h3 on scenario pages; a copy-link button added before hydration would break it.
      data-no-copy-link=""
      ref={rootRef}
      data-reduced-motion={reduced ? 'true' : undefined}
      data-playing={state.playing ? 'true' : undefined}
      // From Play until the reader steps by hand, a narrow player keeps the room of its tallest step (diagrams.css).
      data-hold={state.hold ? '' : undefined}
      data-payload={showPayload && hasPayloads ? '' : undefined}
    >
      <div className="fp__toolbar" role="toolbar" aria-label={`Flow player controls: ${flow.title}`}>
        <div className="fp__transport">
          {/* At the ends of the flow the step buttons are aria-disabled, not disabled, so a button that has nothing left to do
              keeps the keyboard focus (and the arrow keys keep working) instead of dropping it to the page. */}
          <button type="button" className="btn fp__icon-btn" onClick={() => !atStart && dispatch({ type: 'first' })} aria-disabled={atStart}>
            <Glyph d={GLYPH.first} />
            <span className="sr-only">First step</span>
          </button>
          <button type="button" className="btn fp__nav-btn" onClick={() => !atStart && dispatch({ type: 'prev' })} aria-disabled={atStart}>
            <Glyph d={GLYPH.back} /> <span className="fp__btn-text">Back</span>
          </button>
          <button
            type="button"
            className="btn btn--primary fp__play"
            onClick={() => dispatch({ type: 'toggle' })}
            aria-pressed={state.playing}
            disabled={total < 2}
          >
            <Glyph d={state.playing ? GLYPH.pause : GLYPH.play} fill={!state.playing} />
            {state.playing ? 'Pause' : atEnd ? 'Replay' : 'Play'}
          </button>
          <button type="button" className="btn fp__nav-btn" onClick={() => !atEnd && dispatch({ type: 'next' })} aria-disabled={atEnd}>
            <span className="fp__btn-text">Next</span> <Glyph d={GLYPH.next} />
          </button>
          <button type="button" className="btn fp__icon-btn" onClick={() => !atEnd && dispatch({ type: 'last' })} aria-disabled={atEnd}>
            <Glyph d={GLYPH.last} />
            <span className="sr-only">Last step</span>
          </button>
        </div>
        <div className="fp__options">
          <label className="fp__field">
            <span>Speed</span>
            <select className="select fp__speed" value={state.speed} onChange={(e) => dispatch({ type: 'speed', speed: Number(e.currentTarget.value) })}>
              {SPEEDS.map((s) => (
                <option key={s} value={s}>
                  {s}x
                </option>
              ))}
            </select>
          </label>
          {hasPayloads && (
            <button type="button" className="toggle-chip fp__toggle" aria-pressed={showPayload} onClick={() => setShowPayload((v) => !v)}>
              <span className="toggle-chip__check" aria-hidden="true" />
              Payload
            </button>
          )}
          <button type="button" className="toggle-chip fp__toggle" aria-pressed={showFailures} onClick={() => setShowFailures((v) => !v)}>
            <span className="toggle-chip__check" aria-hidden="true" />
            Failure branches
          </button>
        </div>
      </div>

      {/* The stage is focusable so arrow keys and space work without reaching for the buttons. */}
      <div
        className="fp__stage"
        ref={stageRef}
        // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex
        tabIndex={0}
        role="group"
        aria-roledescription="sequence step"
        aria-labelledby={`${baseId}-step-title`}
        aria-describedby={`${baseId}-keys`}
        data-boundary={step.crossesTrustBoundary ? 'true' : undefined}
        style={{ ['--fp-lanes' as string]: n, ['--fp-lane-min' as string]: laneMin }}
      >
        {/* Lanes never get narrower than the longest word of an actor name; when they do not fit, the stage (a tab
            stop) scrolls sideways and follows the step, never the page. */}
        <div className="fp__scroller">
        <div className="fp__lanes" style={{ gridTemplateColumns: `repeat(${n}, minmax(var(--fp-lane-min), 1fr))` }}>
          {flow.actors.map((a, i) => (
            <div
              key={a.id}
              className="fp__lane"
              data-kind={a.kind}
              data-active={i === geo.from || i === geo.to ? 'true' : undefined}
              data-role={i === geo.from ? 'from' : i === geo.to ? 'to' : undefined}
            >
              <span className="fp__actor">{breakable(a.label)}</span>
            </div>
          ))}
        </div>
        <div className="fp__track" aria-hidden="true">
          {geo.dir === 'self' ? (
            <div className="fp__self" style={{ left: `${center(geo.from)}%` }}>
              <span className="fp__arrow-label">{step.n}</span>
            </div>
          ) : (
            <div className="fp__arrow" data-dir={geo.dir} style={{ left: `${left}%`, width: `${width}%` }}>
              <span className="fp__arrow-label">{step.n}</span>
            </div>
          )}
        </div>
        </div>
        {/* Always in the layout, shown only on a step that crosses a trust boundary, so the stage keeps its height. */}
        <p className="fp__boundary" aria-hidden={step.crossesTrustBoundary ? undefined : 'true'}>
          <span className="fp__boundary-mark" aria-hidden="true" />
          Crosses a trust boundary
        </p>
      </div>
      <div className="fp__progress" aria-hidden="true">
        {state.playing && <span key={`${state.index}-${state.speed}`} className="fp__progress-fill" style={{ animationDuration: `${stepDelay(state.speed)}ms` }} />}
      </div>
      <p className="sr-only" id={`${baseId}-keys`}>
        Use the left and right arrow keys to step, space to play or pause, Home and End to jump.
      </p>

      <div className="fp__detail">
        <div className="fp__copy" ref={copyRef}>
          <div className="fp__step-copy fp__current">{copy(step, false)}</div>
          {ghosts && steps.map((s) => (
            // Hidden copies of every step in the same cell: the cell takes the height of the tallest step.
            <div key={s.n} className="fp__step-copy fp__ghost" aria-hidden="true" inert>
              {copy(s, true)}
            </div>
          ))}
        </div>
        {showPayload && hasPayloads && (
          <figure className="fp__payload">
            <figcaption>
              Example payload, illustrative, spec version {breakable(flow.specVersion)}.
            </figcaption>
            <div className="fp__payload-frame">
              {payload ? (
                <>
                  <span className="fp__payload-kind">{PAYLOAD_LABELS[payload.format] ?? payload.format}</span>
                  {/* Focusable so a long payload can be scrolled with the keyboard. */}
                  {/* eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex */}
                  <pre tabIndex={0} aria-label={`${PAYLOAD_LABELS[payload.format] ?? payload.format} payload of step ${step.n}`}>
                    <code>{formatPayload(payload.format, payload.content)}</code>
                  </pre>
                </>
              ) : (
                <p className="fp__payload-empty">{payloadPending ? '' : 'No example payload at this step.'}</p>
              )}
              {/* One status element that stays in place, so a change of its text is announced. */}
              <p className="fp__payload-note" role="status">
                {payloadPending ? (payloadsFailed ? 'The example payload for this step could not load. It loads again when the connection is back.' : 'Loading the example payload for this step.') : ''}
              </p>
            </div>
          </figure>
        )}
      </div>

      <ol className="fp__steps" aria-label="All steps" ref={listRef}>
        {steps.map((s, i) => (
          <li key={s.n}>
            <button
              type="button"
              className="fp__step-btn"
              aria-current={i === state.index ? 'step' : undefined}
              data-past={i < state.index ? '' : undefined}
              onClick={() => dispatch({ type: 'goto', index: i })}
            >
              <span className="fp__step-n">{s.n}</span>
              <span className="fp__step-label">{breakable(s.label)}</span>
              {s.crossesTrustBoundary && <span className="fp__tag">Boundary</span>}
              {showFailures && s.failures?.length ? <span className="fp__tag fp__tag--fail">Failures</span> : null}
            </button>
          </li>
        ))}
      </ol>

      <p className="fp__meta">
        Spec version {breakable(flow.specVersion)}
        {flow.specVersion.includes(flow.specVersionDate) ? '' : <> (<time dateTime={flow.specVersionDate}>{flow.specVersionDate}</time>)</>}.
        {flowSourceNums.length > 0 && (
          <>
            {' '}
            Sources:{' '}
            {flowSourceNums.map((num, i) => (
              <span key={num}>
                {i > 0 && ', '}
                <a href={`#src-${num}`}>[{num}]</a>
              </span>
            ))}
          </>
        )}
      </p>
      <p className="sr-only" aria-live="polite" aria-atomic="true">
        {announceStep(step, total, label)}
      </p>
    </div>
  );
}
