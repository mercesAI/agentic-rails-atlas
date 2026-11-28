import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { breakParts } from '../../lib/break-points';
import type { StateMachine } from '../../lib/schemas';
import { explorerLayouts, type Layout } from '../protocol/lib/state-layout';
import { scrollIntoList } from '../protocol/lib/flow-player';

interface Props {
  machine: StateMachine;
  /** Optional spec base URL: a relative or anchor specRef is shown as text, a full URL as a link. */
  specUrl?: string;
}

const isUrl = (s: string) => /^https?:\/\//.test(s);

/** An API call or spec path with break opportunities between its parts (slashes, dots, colons, underscores). */
function breakable(text: string): ReactNode {
  const pieces = breakParts(text);
  return pieces.length < 2 ? text : pieces.flatMap((piece, i) => (i ? [<wbr key={i} />, piece] : [piece]));
}

/**
 * Explorer widths (its content box, px) from which a left-to-right drawing is shown instead of the top-to-bottom one.
 * diagrams.css has one container query per value; a drawing wider than the last one is drawn top to bottom only.
 */
export const LR_FITS = [740, 1000, 1240] as const;

/** Up to two lines of about 20 characters; a longer label is cut at a word with "...". */
function wrapLabel(label: string, max = 20): string[] {
  const words = label.split(/\s+/);
  const lines: string[] = [];
  let cur = '';
  for (const w of words) {
    if (!cur) cur = w;
    else if ((cur + ' ' + w).length <= max) cur += ' ' + w;
    else {
      lines.push(cur);
      cur = w;
    }
  }
  if (cur) lines.push(cur);
  if (lines.length <= 2) return lines.map((l) => (l.length > max + 4 ? `${l.slice(0, max)}...` : l));
  return [lines[0] ?? '', `${(lines[1] ?? '').slice(0, max)}...`];
}

/**
 * State machine as a layered SVG (no graph library). Select a transition, in the
 * drawing or in the list, to see its trigger, API call and spec reference; select a
 * state (pointer, or Tab to the drawing and the arrow keys, then Enter) to read its note.
 * A machine with many layers is drawn top to bottom when the left-to-right drawing does not fit: the server
 * renders the drawings it may need and a container query shows one, so nothing moves when the island hydrates.
 */
export default function StateMachineExplorer({ machine, specUrl }: Props) {
  const { lr, tb } = useMemo(() => explorerLayouts(machine), [machine]);
  /** The explorer width from which left to right is shown (null: one drawing only). */
  const fits = tb ? (LR_FITS.find((w) => lr.width <= w - 12) ?? null) : null;
  const drawings: Layout[] = !tb ? [lr] : fits ? [lr, tb] : [tb];
  const [selected, setSelected] = useState<number | null>(machine.transitions.length ? 0 : null);
  const [focusState, setFocusState] = useState<string | null>(null);
  /** The state that holds the drawing's one tab stop (roving). */
  const [cursor, setCursor] = useState(0);
  const states = useMemo(() => new Map(machine.states.map((s) => [s.id, s])), [machine.states]);
  const label = (id: string) => states.get(id)?.label ?? id;
  const t = selected === null ? undefined : machine.transitions[selected];
  const baseId = `sm-${machine.id}`;
  const noted = machine.states.filter((s) => s.note);
  const rootRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLOListElement>(null);

  const pick = (i: number) => {
    setSelected(i);
    setFocusState(null);
  };

  // The selected transition comes into view: its button inside the list, its number inside the drawing (sideways
  // only; the page itself never scrolls for it).
  useEffect(() => {
    if (selected === null) return;
    const list = listRef.current;
    const btn = list?.querySelector<HTMLElement>(`[data-t="${selected}"]`);
    if (list && btn && list.scrollHeight > list.clientHeight) scrollIntoList(list, btn);
    const root = rootRef.current;
    for (const canvas of root?.querySelectorAll<HTMLElement>('.sm__canvas') ?? []) {
      if (canvas.scrollWidth <= canvas.clientWidth + 1) continue;
      const dot = [...canvas.querySelectorAll<SVGGElement>(`.sm__edge[data-index="${selected}"] .sm__edge-dot`)].find((d) => d.getBoundingClientRect().width > 0);
      if (!dot) continue;
      const c = canvas.getBoundingClientRect();
      const d = dot.getBoundingClientRect();
      if (d.left < c.left + 24 || d.right > c.right - 24) {
        const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        canvas.scrollTo({ left: canvas.scrollLeft + (d.left + d.width / 2 - (c.left + c.width / 2)), behavior: calm ? 'auto' : 'smooth' });
      }
    }
  }, [selected]);

  /** Arrow keys move between the states of the drawing; Enter or Space selects one. */
  const onNodeKey = (e: KeyboardEvent<SVGGElement>, i: number, id: string) => {
    const last = machine.states.length - 1;
    let next = -1;
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') next = i >= last ? 0 : i + 1;
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') next = i <= 0 ? last : i - 1;
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = last;
    else if (e.key === 'Enter' || e.key === ' ' || e.key === 'Spacebar') {
      e.preventDefault();
      setFocusState(id);
      return;
    }
    if (next < 0) return;
    e.preventDefault();
    setCursor(next);
    const svg = e.currentTarget.ownerSVGElement;
    svg?.querySelector<SVGGElement>(`.sm__node[data-i="${next}"]`)?.focus();
  };

  const drawing = (layout: Layout) => (
    <div key={layout.direction} className="sm__drawing" data-dir={layout.direction.toLowerCase()} data-fits={fits ?? undefined}>
      <div className="sm__canvas" role="region" aria-label={`State diagram: ${machine.title}${drawings.length > 1 ? (layout.direction === 'LR' ? ', left to right' : ', top to bottom') : ''}`}>
        <svg
          viewBox={`0 0 ${layout.width} ${layout.height}`}
          width={layout.width}
          height={layout.height}
          className="sm__svg"
          role="group"
          aria-label={`${machine.states.length} states; select one to read its note`}
        >
          <defs>
            <marker id={`${baseId}-${layout.direction}-arrow`} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
              <path d="M 0 0 L 10 5 L 0 10 z" className="sm__arrowhead" />
            </marker>
            <marker id={`${baseId}-${layout.direction}-arrow-on`} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
              <path d="M 0 0 L 10 5 L 0 10 z" className="sm__arrowhead sm__arrowhead--on" />
            </marker>
          </defs>
          {layout.edges.map((e) =>
            e.path ? (
              <g
                key={e.index}
                className="sm__edge"
                data-kind={e.kind}
                data-index={e.index}
                data-selected={selected === e.index ? 'true' : undefined}
                onClick={() => pick(e.index)}
                aria-hidden="true"
              >
                <path d={e.path} className="sm__edge-hit" />
                <path d={e.path} className="sm__edge-line" markerEnd={`url(#${baseId}-${layout.direction}-arrow${selected === e.index ? '-on' : ''})`} />
                <circle cx={e.labelX} cy={e.labelY} r="9" className="sm__edge-dot" />
                <text x={e.labelX} y={e.labelY} className="sm__edge-num" dominantBaseline="central" textAnchor="middle">
                  {e.index + 1}
                </text>
              </g>
            ) : null,
          )}
          {layout.nodes.map((n, i) => {
            const s = states.get(n.id);
            const active = t && (t.from === n.id || t.to === n.id);
            const name = `${s?.label ?? n.id}${s?.initial ? ', initial state' : ''}${s?.terminal ? ', terminal state' : ''}`;
            return (
              <g
                key={n.id}
                className="sm__node"
                data-i={i}
                data-initial={s?.initial ? 'true' : undefined}
                data-terminal={s?.terminal ? 'true' : undefined}
                data-active={active || focusState === n.id ? 'true' : undefined}
                data-chosen={focusState === n.id ? 'true' : undefined}
                role="button"
                tabIndex={i === cursor ? 0 : -1}
                aria-label={name}
                aria-pressed={focusState === n.id}
                onClick={() => {
                  setCursor(i);
                  setFocusState(n.id);
                }}
                onKeyDown={(e) => onNodeKey(e, i, n.id)}
              >
                <rect x={n.x} y={n.y} width={layout.nodeW} height={layout.nodeH} rx="8" className="sm__box" />
                {s?.terminal && (
                  <rect x={n.x + 3} y={n.y + 3} width={layout.nodeW - 6} height={layout.nodeH - 6} rx="6" className="sm__inner" />
                )}
                {s?.initial &&
                  (layout.direction === 'TB' ? (
                    <>
                      <circle cx={n.x + layout.nodeW / 2} cy={n.y - 14} r="5" className="sm__start" />
                      <line x1={n.x + layout.nodeW / 2} y1={n.y - 9} x2={n.x + layout.nodeW / 2} y2={n.y} className="sm__start-line" />
                    </>
                  ) : (
                    <>
                      <circle cx={n.x - 14} cy={n.y + layout.nodeH / 2} r="5" className="sm__start" />
                      <line x1={n.x - 9} y1={n.y + layout.nodeH / 2} x2={n.x} y2={n.y + layout.nodeH / 2} className="sm__start-line" />
                    </>
                  ))}
                <text x={n.x + layout.nodeW / 2} y={n.y + layout.nodeH / 2} textAnchor="middle" aria-hidden="true">
                  {wrapLabel(s?.label ?? n.id).map((line, li, all) => (
                    <tspan key={li} x={n.x + layout.nodeW / 2} dy={li === 0 ? `${0.35 - (all.length - 1) * 0.6}em` : '1.2em'}>
                      {line}
                    </tspan>
                  ))}
                </text>
              </g>
            );
          })}
        </svg>
      </div>
    </div>
  );

  return (
    <div className="sm" ref={rootRef}>
      <div className="sm__body">
        <div className="sm__drawings">{drawings.map(drawing)}</div>
        <div className="sm__panel">
          <p className="sm__panel-h" id={`${baseId}-list-h`}>
            Transitions <span className="sm__panel-n">{machine.transitions.length}</span>
          </p>
          <ol className="sm__list" aria-labelledby={`${baseId}-list-h`} ref={listRef}>
            {machine.transitions.map((tr, i) => (
              <li key={i}>
                <button type="button" className="sm__tbtn" aria-pressed={selected === i} data-t={i} onClick={() => pick(i)}>
                  <span className="sm__tnum">{i + 1}</span>
                  <span className="sm__tlabel">
                    {label(tr.from)} <span aria-hidden="true">to</span>
                    <span className="sr-only">to</span> {label(tr.to)}
                  </span>
                </button>
              </li>
            ))}
          </ol>
          <div className="sm__detail" aria-live="polite">
            {t ? (
              <dl>
                <div>
                  <dt>Transition {selected === null ? '' : selected + 1}</dt>
                  <dd>
                    {label(t.from)} to {label(t.to)}
                  </dd>
                </div>
                <div>
                  <dt>Trigger</dt>
                  <dd>{t.trigger}</dd>
                </div>
                <div>
                  <dt>API call</dt>
                  <dd>{t.apiCall ? <code>{breakable(t.apiCall)}</code> : 'None named in the spec'}</dd>
                </div>
                <div>
                  <dt>Spec reference</dt>
                  <dd>
                    {t.specRef ? (
                      isUrl(t.specRef) ? (
                        <a href={t.specRef} rel="noopener noreferrer external">
                          {breakable(t.specRef)}
                        </a>
                      ) : specUrl ? (
                        <a href={specUrl} rel="noopener noreferrer external">
                          {breakable(t.specRef)}
                        </a>
                      ) : (
                        breakable(t.specRef)
                      )
                    ) : (
                      'Not given'
                    )}
                  </dd>
                </div>
                {states.get(t.to)?.note && (
                  <div>
                    <dt>About {label(t.to)}</dt>
                    <dd>{states.get(t.to)?.note}</dd>
                  </div>
                )}
              </dl>
            ) : (
              <p>Select a transition.</p>
            )}
            {focusState && states.get(focusState) && (
              <p className="sm__state-note">
                <strong>{label(focusState)}</strong>
                {states.get(focusState)?.initial ? ' (initial)' : ''}
                {states.get(focusState)?.terminal ? ' (terminal)' : ''}
                {states.get(focusState)?.note ? `: ${states.get(focusState)?.note}` : ''}
              </p>
            )}
          </div>
        </div>
      </div>
      <p className="sm__legend">
        A filled dot marks the initial state; terminal states have a double border; dashed lines go back to an earlier
        state. Numbers on the lines match the transition list.
      </p>
      {noted.length > 0 && (
        <details className="disclosure sm__notes">
          <summary>State notes</summary>
          <dl>
            {noted.map((s) => (
              <div key={s.id}>
                <dt>{s.label}</dt>
                <dd>{s.note}</dd>
              </div>
            ))}
          </dl>
        </details>
      )}
      <p className="sm__meta">Spec version {machine.specVersion}.</p>
    </div>
  );
}
