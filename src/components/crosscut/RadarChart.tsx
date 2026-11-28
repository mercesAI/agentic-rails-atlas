/**
 * Radar charts on six axes as small multiples: one card per protocol, one shared scale 0 to 5, no overlays and no
 * second axis. Rendered on the server only. Each card is one tab stop: the six axis labels (with their scores) are
 * a tab list around the chart, and the panel under it gives the selected axis's justification; hovering, tapping
 * or the arrow keys change it (lib/radar-tabs.ts). The table under the cards has the same values with citations.
 */
import { C_RADAR_AXES } from './lib/constants';
import { axisAngle, gridRings, pathFrom, polar, RADAR_AXIS_LABELS, RADAR_MAX, radarPoints, type RadarEntry } from './lib/radar';
import type { ProtocolInfo } from './lib/protocols';
import { Brk, InProgressTag, MonoTile } from './parts';

export interface RadarChartProps {
  protocols: ProtocolInfo[];
  entries: RadarEntry[];
}

/** Shorter names inside the chart; the table uses the full names. */
const CHART_LABELS: Partial<Record<string, string>> = { 'human-not-present': 'Human not present' };
/** Where each axis label sits around the chart, clockwise from the top (the order of C_RADAR_AXES). */
const POSITIONS = ['top', 'ur', 'lr', 'bottom', 'll', 'ul'] as const;

/* The chart's own box: the hexagon fills it, so the labels beside it sit next to their corners. */
const R = 80;
const M = 10;
const W = 2 * R * Math.cos(Math.PI / 6) + 2 * M;
const H = 2 * R + 2 * M;
const CX = W / 2;
const CY = H / 2;

function Card({ p, entries }: { p: ProtocolInfo; entries: RadarEntry[] }) {
  const pts = radarPoints(entries, CX, CY, R);
  const id = `radar-${p.slug}`;
  const first = pts.findIndex((pt) => pt.entry);
  return (
    <article className="cc-radar-card" data-family={p.family ?? undefined} aria-labelledby={`${id}-h`}>
      <h3 className="cc-radar-card__title" id={`${id}-h`}>
        <MonoTile p={p} />
        {p.short}
      </h3>
      <div className="cc-radar" role="tablist" aria-label={`${p.short} axes`} data-radar>
        <svg className="cc-radar__svg" viewBox={`0 0 ${W.toFixed(1)} ${H}`} aria-hidden="true" focusable="false">
          {gridRings(CX, CY, R).map((d, i, all) => (
            <path key={d} d={d} className={i === all.length - 1 ? 'cc-radar__ring cc-radar__ring--outer' : 'cc-radar__ring'} />
          ))}
          {C_RADAR_AXES.map((axis, i) => {
            const [x, y] = polar(CX, CY, R, axisAngle(i, C_RADAR_AXES.length));
            return <line key={axis} x1={CX} y1={CY} x2={x} y2={y} className="cc-radar__spoke" data-axis={axis} />;
          })}
          <path d={pathFrom(pts)} className="cc-radar__shape" />
          {pts.map((pt, i) =>
            pt.entry ? (
              <g key={pt.axis} className="cc-radar__pt" data-axis={pt.axis} data-active={i === first ? '' : undefined}>
                <circle cx={pt.x} cy={pt.y} r={12} className="cc-radar__hit" />
                <circle cx={pt.x} cy={pt.y} r={4.5} className="cc-radar__dot" />
              </g>
            ) : null,
          )}
        </svg>
        {pts.map((pt, i) => {
          const name = CHART_LABELS[pt.axis] ?? RADAR_AXIS_LABELS[pt.axis];
          const selected = i === first;
          return (
            <button
              key={pt.axis}
              type="button"
              role="tab"
              id={`${id}-${pt.axis}`}
              className="cc-radar__ax"
              data-pos={POSITIONS[i]}
              data-axis={pt.axis}
              aria-selected={selected}
              aria-controls={`${id}-${pt.axis}-p`}
              tabIndex={selected ? 0 : -1}
              disabled={!pt.entry}
            >
              <span className="cc-radar__name">{name}</span>{' '}
              <span className="cc-radar__score">
                {pt.entry ? pt.entry.value : 'n/a'}
                <span className="sr-only">{pt.entry ? ` of ${RADAR_MAX}` : ', not rated'}</span>
              </span>
            </button>
          );
        })}
      </div>
      <div className="cc-radar__panels">
        {pts.map((pt, i) => (
          <div
            key={pt.axis}
            role="tabpanel"
            id={`${id}-${pt.axis}-p`}
            aria-labelledby={`${id}-${pt.axis}`}
            className="cc-radar__panel"
            data-active={i === first ? '' : undefined}
          >
            <p className="cc-radar__why">
              <strong>
                {RADAR_AXIS_LABELS[pt.axis]}, {pt.entry ? `${pt.entry.value} of ${RADAR_MAX}` : 'not rated'}.
              </strong>{' '}
              {pt.entry && <Brk text={pt.entry.justification} />}
            </p>
          </div>
        ))}
      </div>
    </article>
  );
}

export default function RadarChart({ protocols, entries }: RadarChartProps) {
  const by = new Map<string, RadarEntry[]>();
  for (const e of entries) by.set(e.protocol, [...(by.get(e.protocol) ?? []), e]);
  return (
    <div className="cc-radar-grid" data-no-copy-link>
      {protocols.map((p) => {
        const list = by.get(p.slug);
        if (!list || list.length === 0)
          return (
            <article key={p.slug} className="cc-radar-card" data-family={p.family ?? undefined} aria-labelledby={`radar-${p.slug}-h`}>
              <h3 className="cc-radar-card__title" id={`radar-${p.slug}-h`}>
                <MonoTile p={p} />
                {p.short}
              </h3>
              <p className="cc-radar-empty">
                <InProgressTag /> No radar values yet.
              </p>
            </article>
          );
        return <Card key={p.slug} p={p} entries={list} />;
      })}
    </div>
  );
}
