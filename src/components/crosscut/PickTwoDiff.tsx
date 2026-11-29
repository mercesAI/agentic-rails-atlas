/**
 * "Pick two": two protocols side by side across every compare dimension. The tables are static HTML (DiffTable, the
 * default pair rendered on the server, one table per dimension group); for another pair this island copies the cells
 * of the matrix table on the same page (MatrixTable) into them, so it needs no data of its own. Values are compared
 * as text: only rows whose values read the same carry a tag, and those rows can be hidden. The details under each
 * value start folded (with the script; without it they show) until the reader turns them on.
 */
import { useEffect, useId, useRef, useState } from 'react';
import { normalize, type DiffStatus } from './lib/compare';
import type { ProtocolInfo } from './lib/protocols';
import { diffCaption } from './DiffTable';
import { matrixCellId } from './MatrixTable';
import { MonoTile, ToggleChip } from './parts';

export interface PickTwoDiffProps {
  protocols: ProtocolInfo[];
  /** Slugs of the protocols that have compare cells, in protocol order; the first two are the default pair. */
  covered: string[];
  /** Counts of the default pair, computed at build time (the static tables show that pair). */
  initial: Record<DiffStatus, number>;
  /** Id of the element that holds the static group tables. */
  tableId: string;
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** Copies the children of `from` into `to`. */
function copyInto(to: Element | null, from: Element | null) {
  if (!to || !from) return;
  to.replaceChildren(...[...from.childNodes].map((n) => n.cloneNode(true)));
}

/** Rebuilds the static group tables for the pair from the matrix cells; returns the counts. */
function rebuild(root: HTMLElement, a: ProtocolInfo, b: ProtocolInfo): Record<DiffStatus, number> {
  const sum: Record<DiffStatus, number> = { same: 0, different: 0, missing: 0 };
  for (const caption of root.querySelectorAll<HTMLElement>('caption[data-group-label]')) {
    caption.textContent = diffCaption(a.short, b.short, caption.dataset.groupLabel ?? '');
  }
  for (const [side, p] of [['a', a], ['b', b]] as const) {
    const source = document.querySelector(`thead th[data-slug="${p.slug}"] .cc-plabel`);
    for (const th of root.querySelectorAll<HTMLElement>(`thead th[data-side="${side}"]`)) {
      if (!source) break;
      // The matrix header links its protocol; this header stays plain text (see DiffTable).
      const label = source.cloneNode(true) as HTMLElement;
      for (const a of label.querySelectorAll('a')) {
        const span = document.createElement('span');
        span.textContent = a.textContent;
        a.replaceWith(span);
      }
      th.replaceChildren(label);
      if (p.family) th.dataset.family = p.family;
    }
    for (const who of root.querySelectorAll(`td[data-side="${side}"] .cc-diff__who`)) {
      const mono = who.querySelector('.cc-mono');
      if (mono) {
        mono.textContent = p.monogram;
        if (p.family) (mono as HTMLElement).dataset.family = p.family;
      }
      const name = who.querySelector('.cc-diff__who-name');
      if (name) name.textContent = p.short;
    }
  }
  for (const row of root.querySelectorAll<HTMLTableRowElement>('tbody tr[data-dim]')) {
    const dim = row.dataset.dim ?? '';
    const values: (string | null)[] = [];
    for (const [side, p] of [['a', a], ['b', b]] as const) {
      const from = document.getElementById(matrixCellId(p.slug, dim));
      const body = row.querySelector(`td[data-side="${side}"] .cc-diff__body`);
      const value = from?.querySelector('.cc-cell__value')?.textContent ?? null;
      values.push(value);
      if (!body) continue;
      if (from && value !== null) copyInto(body, from);
      else {
        const tag = document.createElement('span');
        tag.className = 'cc-progress';
        tag.textContent = 'No entry';
        body.replaceChildren(tag);
      }
    }
    const [va = null, vb = null] = values;
    const status: DiffStatus = va === null || vb === null ? 'missing' : normalize(va) === normalize(vb) ? 'same' : 'different';
    row.dataset.status = status;
    const tag = row.querySelector<HTMLElement>('.cc-same');
    if (tag) tag.hidden = status !== 'same';
    sum[status] += 1;
  }
  return sum;
}

export default function PickTwoDiff({ protocols, covered, initial, tableId }: PickTwoDiffProps) {
  const uid = useId();
  const [a, setA] = useState(covered[0] ?? '');
  const [b, setB] = useState(covered[1] ?? covered[0] ?? '');
  const [hideSame, setHideSame] = useState(false);
  /** Details under each value: folded until the reader turns them on (the tables start with data-details="auto"). */
  const [details, setDetails] = useState(false);
  const [sum, setSum] = useState(initial);
  const built = useRef(`${covered[0]}|${covered[1]}`);
  const pa = protocols.find((p) => p.slug === a);
  const pb = protocols.find((p) => p.slug === b);

  useEffect(() => {
    const root = document.getElementById(tableId);
    if (!root || !pa || !pb) return;
    const key = `${a}|${b}`;
    if (built.current !== key) {
      built.current = key;
      setSum(rebuild(root, pa, pb));
    }
  }, [a, b, pa, pb, tableId]);

  // Hide identical rows; a group left with no row hides with its heading, as the matrix hides an empty group.
  useEffect(() => {
    const root = document.getElementById(tableId);
    if (!root) return;
    for (const row of root.querySelectorAll<HTMLElement>('tbody tr[data-dim]')) row.hidden = hideSame && row.dataset.status === 'same';
    for (const group of root.querySelectorAll<HTMLElement>('.cc-diff-group')) {
      group.hidden = !group.querySelector('tbody tr[data-dim]:not([hidden])');
    }
  }, [hideSame, sum, tableId]);

  const toggleDetails = () => {
    const next = !details;
    setDetails(next);
    const root = document.getElementById(tableId);
    if (root) root.dataset.details = next ? 'on' : 'off';
  };

  if (covered.length < 2) {
    return <p className="cc-note">The comparison needs two protocols with compare data. More protocols are in progress.</p>;
  }

  const select = (id: string, label: string, value: string, set: (v: string) => void) => {
    const p = protocols.find((x) => x.slug === value);
    return (
      <div className="cc-pick">
        <label htmlFor={id} className="cc-field__label">
          {label}
        </label>
        <span className="cc-pick__box">
          {p && <MonoTile p={p} />}
          <select id={id} className="select cc-pick__select" value={value} onChange={(e) => set(e.target.value)}>
            {protocols.map((x) => {
              const ok = covered.includes(x.slug);
              return (
                <option key={x.slug} value={x.slug} disabled={!ok}>
                  {x.short}
                  {ok ? '' : ' (in progress)'}
                </option>
              );
            })}
          </select>
        </span>
      </div>
    );
  };

  return (
    <div className="cc-diff__controls">
      <div className="cc-toolbar cc-toolbar--pick" role="group" aria-label="Pick two protocols">
        {select(`${uid}-a`, 'First protocol', a, setA)}
        <button
          type="button"
          className="btn btn--ghost btn--sm cc-swap"
          onClick={() => {
            setA(b);
            setB(a);
          }}
        >
          <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" focusable="false">
            <path d="M3 5.5h9.5M10 3l2.5 2.5L10 8M13 10.5H3.5M6 8l-2.5 2.5L6 13" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          Swap
        </button>
        {select(`${uid}-b`, 'Second protocol', b, setB)}
        <span className="cc-diff__chips">
          <ToggleChip pressed={details} onToggle={toggleDetails}>
            Details
          </ToggleChip>
          <ToggleChip pressed={hideSame} onToggle={() => setHideSame(!hideSame)} disabled={sum.same === 0 && !hideSame} count={sum.same}>
            Hide identical rows
          </ToggleChip>
        </span>
      </div>
      <p className="cc-count" aria-live="polite">
        {a === b
          ? 'Pick two different protocols to see where they differ.'
          : `${plural(sum.different, 'dimension differs', 'dimensions differ')}, ${plural(sum.same, 'reads the same', 'read the same')}, ${plural(sum.missing, 'has an entry on one side only', 'have an entry on one side only')}. Values are compared as text, so read the details before you draw a conclusion.`}
      </p>
    </div>
  );
}
