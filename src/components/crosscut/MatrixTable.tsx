/**
 * The compare matrix table, rendered on the server only: dimensions as rows,
 * protocols as columns, every cell with its value, detail, confidence and citation marker. The page renders it
 * once as static HTML; the CompareMatrix island filters it in place and PickTwoDiff copies its cells, so no
 * cell travels to the browser twice. Protocols without cells read "in progress".
 */
import type { CompareCell } from '../../lib/schemas';
import { cellKey, groupOf, groupsFor, indexCells, protocolsWithCells, type Dimension } from './lib/compare';
import type { ProtocolInfo, SourceNumbers } from './lib/protocols';
import { Brk, CiteMarker, ConfBadge, InProgressTag, ProtocolLabel } from './parts';

export interface MatrixTableProps {
  protocols: ProtocolInfo[];
  dimensions: Dimension[];
  cells: CompareCell[];
  numbers: SourceNumbers;
  captionId: string;
}

/** The id of a matrix cell, which PickTwoDiff copies from. */
export const matrixCellId = (protocol: string, dimension: string) => `mx-${protocol}--${dimension}`;

/** What a compare cell shows: the value, the detail, the confidence and the citation marker. */
export function CellBody({ cell, numbers }: { cell: CompareCell; numbers: SourceNumbers }) {
  return (
    <>
      <div className="cc-cell__value">
        <Brk text={cell.value} />
      </div>
      {cell.detail && (
        <div className="cc-cell__detail">
          <Brk text={cell.detail} />
        </div>
      )}
      <div className="cc-cell__meta">
        <ConfBadge confidence={cell.confidence} />
        <CiteMarker sources={cell.sources} numbers={numbers} />
      </div>
    </>
  );
}

export default function MatrixTable({ protocols, dimensions, cells, numbers, captionId }: MatrixTableProps) {
  const idx = indexCells(cells);
  const covered = protocolsWithCells(cells);
  const grouped = groupsFor(dimensions)
    .map((g) => ({ ...g, dims: dimensions.filter((d) => groupOf(d).id === g.id) }))
    .filter((g) => g.dims.length > 0);
  const cols = protocols.length;
  return (
    <table className="cc-table cc-mx__table" data-details="on" style={{ ['--cc-cols' as string]: cols }}>
      <caption id={captionId} className="sr-only">
        Compare matrix: one row per dimension, one column per protocol. Each cell gives the value, its confidence and its
        sources.
      </caption>
      <thead>
        <tr>
          <th scope="col" className="cc-mx__corner">
            Dimension
          </th>
          {protocols.map((p) => (
            <th key={p.slug} scope="col" className="cc-mx__proto" data-slug={p.slug} data-name={p.short} data-family={p.family ?? undefined}>
              <ProtocolLabel p={p} />
              {!covered.has(p.slug) && <InProgressTag />}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {grouped.map((g) => [
          <tr key={`g-${g.id}`} className="cc-group" data-group={g.id}>
            <th scope="colgroup" colSpan={cols + 1}>
              <span className="cc-group__label">{g.label}</span>
            </th>
          </tr>,
          ...g.dims.map((d) => (
            <tr key={d.id} id={`dim-${d.id}`} data-dim={d.id} data-group={g.id}>
              <th scope="row">{d.label}</th>
              {protocols.map((p) => {
                const c = idx.get(cellKey(p.slug, d.id));
                return (
                  <td
                    key={p.slug}
                    className={c ? 'cc-cell' : 'cc-cell cc-cell--empty'}
                    data-slug={p.slug}
                    data-name={p.short}
                    data-value={c ? undefined : 'none'}
                    id={matrixCellId(p.slug, d.id)}
                  >
                    {c ? <CellBody cell={c} numbers={numbers} /> : covered.has(p.slug) ? 'No entry yet' : <InProgressTag />}
                  </td>
                );
              })}
            </tr>
          )),
        ])}
      </tbody>
    </table>
  );
}
