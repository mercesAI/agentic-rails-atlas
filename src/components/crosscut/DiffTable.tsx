/**
 * The "Pick two" side-by-side table, rendered on the server only for the default pair: one row per dimension, the
 * two protocols' cells side by side, and a tag on the rare rows whose values read the same. The PickTwoDiff island
 * fills it for another pair by copying the cells of the matrix table above (MatrixTable), so the cells are on the
 * page once. Explicit table, row and cell roles keep the table semantics when phones stack each row into blocks.
 */
import type { CompareCell } from '../../lib/schemas';
import { diffProtocols, indexCells, type Dimension } from './lib/compare';
import type { ProtocolInfo, SourceNumbers } from './lib/protocols';
import { CellBody } from './MatrixTable';
import { InProgressTag, MonoTile, ProtocolLabel } from './parts';

export interface DiffTableProps {
  a: ProtocolInfo;
  b: ProtocolInfo;
  dimensions: Dimension[];
  cells: CompareCell[];
  numbers: SourceNumbers;
  tableId: string;
  captionId: string;
}

/** The protocol's name inside a cell, shown only where phones stack the two sides. */
function Who({ p }: { p: ProtocolInfo }) {
  return (
    <span className="cc-diff__who" aria-hidden="true">
      <MonoTile p={p} />
      <span className="cc-diff__who-name">{p.short}</span>
    </span>
  );
}

export default function DiffTable({ a, b, dimensions, cells, numbers, tableId, captionId }: DiffTableProps) {
  const rows = diffProtocols(dimensions, indexCells(cells), a.slug, b.slug);
  return (
    <table id={tableId} className="cc-table cc-diff-table" role="table" data-details="auto">
      <caption id={captionId} className="sr-only">
        {a.short} compared with {b.short}, one row per dimension
      </caption>
      <thead>
        <tr role="row">
          <th scope="col" role="columnheader" className="cc-diff__corner">
            Dimension
          </th>
          {[a, b].map((p, i) => (
            <th key={i} scope="col" role="columnheader" className="cc-diff__proto" data-side={i === 0 ? 'a' : 'b'} data-family={p.family ?? undefined}>
              <ProtocolLabel p={p} />
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.dimension.id} role="row" className="cc-diff-row" data-status={r.status} data-dim={r.dimension.id}>
            <th scope="row" role="rowheader">
              <span className="cc-diff__dim">{r.dimension.label}</span>
              <span className="cc-same" hidden={r.status !== 'same'}>
                <span aria-hidden="true">= </span>Same wording
              </span>
            </th>
            {[r.a, r.b].map((c, i) => (
              // The explicit role keeps the cell a table cell where phones lay the row out as blocks.
              // eslint-disable-next-line jsx-a11y/no-interactive-element-to-noninteractive-role
              <td key={i} role="cell" className="cc-cell" data-side={i === 0 ? 'a' : 'b'}>
                <Who p={i === 0 ? a : b} />
                <div className="cc-diff__body">{c ? <CellBody cell={c} numbers={numbers} /> : <InProgressTag label="No entry" />}</div>
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
