/**
 * The "Pick two" side-by-side comparison, rendered on the server only for the default pair: one table per dimension
 * group, each folded under its heading (the first group open), one row per dimension with the two protocols' cells
 * side by side, and a tag on the rare rows whose values read the same. The PickTwoDiff island fills the tables for
 * another pair by copying the cells of the matrix table above (MatrixTable), so the cells are on the page once.
 * Explicit table, row and cell roles keep the table semantics when phones stack each row into blocks. A link to a
 * group heading or a row opens its fold (lib/fold-links.ts); find in page opens a closed fold; print opens them all.
 */
import type { CompareCell } from '../../lib/schemas';
import { diffProtocols, groupRows, indexCells, type Dimension } from './lib/compare';
import type { ProtocolInfo, SourceNumbers } from './lib/protocols';
import { CellBody } from './MatrixTable';
import { InProgressTag, MonoTile, ProtocolLabel } from './parts';

export interface DiffTableProps {
  a: ProtocolInfo;
  b: ProtocolInfo;
  dimensions: Dimension[];
  cells: CompareCell[];
  numbers: SourceNumbers;
  /** Id of the element that holds the group tables (the island fills them). */
  tableId: string;
}

/** Ids of a group's heading and fold, and of a dimension's row, which links may point at. */
export const diffGroupId = (group: string) => `diff-g-${group}`;
export const diffFoldId = (group: string) => `diff-fold-${group}`;
export const diffRowId = (dimension: string) => `diff-${dimension}`;

/** A group table's caption: the pair and the group. The island rewrites it for another pair. */
export const diffCaption = (a: string, b: string, group: string) => `${a} compared with ${b}: ${group}`;

/** The protocol's name inside a cell, shown only where phones stack the two sides. */
function Who({ p }: { p: ProtocolInfo }) {
  return (
    <span className="cc-diff__who" aria-hidden="true">
      <MonoTile p={p} />
      <span className="cc-diff__who-name">{p.short}</span>
    </span>
  );
}

export default function DiffTable({ a, b, dimensions, cells, numbers, tableId }: DiffTableProps) {
  const groups = groupRows(diffProtocols(dimensions, indexCells(cells), a.slug, b.slug));
  return (
    <div id={tableId} className="cc-diff-groups" data-details="auto">
      {groups.map((g, i) => {
        // The switch's name says which group it folds: "Show the 9 Mechanics dimensions".
        const what = g.rows.length === 1 ? `the ${g.label} dimension` : `the ${g.rows.length} ${g.label} dimensions`;
        return (
          <div key={g.id} className="cc-diff-group" data-group={g.id}>
            <h3 id={diffGroupId(g.id)} className="cc-diff-group__h" data-opens={diffFoldId(g.id)}>
              {g.label}{' '}
              <span className="cc-diff-group__n">
                {g.rows.length}
                <span className="sr-only"> {g.rows.length === 1 ? 'dimension' : 'dimensions'}</span>
              </span>
            </h3>
            <details id={diffFoldId(g.id)} className="disclosure cc-diff-group__more" open={i === 0} data-group={g.id} data-print-open="">
              <summary>
                <span className="cc-diff-group__when-closed">
                  Show<span className="sr-only"> {what}</span>
                </span>
                <span className="cc-diff-group__when-open">
                  Hide<span className="sr-only"> {what}</span>
                </span>
              </summary>
              <table className="cc-table cc-diff-table" role="table" data-group={g.id}>
                <caption className="sr-only" data-group-label={g.label}>
                  {diffCaption(a.short, b.short, g.label)}
                </caption>
                <thead>
                  <tr role="row">
                    <th scope="col" role="columnheader" className="cc-diff__corner">
                      Dimension
                    </th>
                    {[a, b].map((p, j) => (
                      // No link in the header: on phones it is visually hidden (each cell names its side), and a
                      // link there would take focus where nobody can see it.
                      <th key={j} scope="col" role="columnheader" className="cc-diff__proto" data-side={j === 0 ? 'a' : 'b'} data-family={p.family ?? undefined}>
                        <ProtocolLabel p={p} link={false} />
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {g.rows.map((r) => (
                    <tr key={r.dimension.id} id={diffRowId(r.dimension.id)} role="row" className="cc-diff-row" data-status={r.status} data-dim={r.dimension.id}>
                      <th scope="row" role="rowheader">
                        <span className="cc-diff__dim">{r.dimension.label}</span>
                        <span className="cc-same" hidden={r.status !== 'same'}>
                          <span aria-hidden="true">= </span>Same wording
                        </span>
                      </th>
                      {[r.a, r.b].map((c, j) => (
                        // The explicit role keeps the cell a table cell where phones lay the row out as blocks.
                        // eslint-disable-next-line jsx-a11y/no-interactive-element-to-noninteractive-role
                        <td key={j} role="cell" className="cc-cell" data-side={j === 0 ? 'a' : 'b'}>
                          <Who p={j === 0 ? a : b} />
                          <div className="cc-diff__body">{c ? <CellBody cell={c} numbers={numbers} /> : <InProgressTag label="No entry" />}</div>
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </details>
          </div>
        );
      })}
    </div>
  );
}
