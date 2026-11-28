/**
 * Stack map (ATLAS_PROMPT.md 4.5), rendered on the server only as one real table drawn like the diagram: layers as
 * rows (their names in a sticky first column), protocols as columns (monogram and name in the header). Each covered
 * cell is a block that links to the protocol page: solid and tinted for the primary layer, dashed for a secondary
 * one. A connector joins a protocol's blocks; it is dashed where the span skips a layer.
 */
import { C_FAMILY_LABELS } from './lib/constants';
import { layerRows, stackColumn } from './lib/stack';
import type { ProtocolInfo } from './lib/protocols';
import { MonoTile } from './parts';

export interface StackMapProps {
  protocols: ProtocolInfo[];
  captionId: string;
}

export default function StackMap({ protocols, captionId }: StackMapProps) {
  const placed = protocols.filter((p) => p.layerPrimary);
  const rows = layerRows();
  const columns = placed.map((p) => ({ p, cells: stackColumn(p) }));
  return (
    <table className="stackmap" style={{ ['--stack-cols' as string]: placed.length }}>
      <caption id={captionId} className="sr-only">
        Stack map: layers as rows, protocols as columns. Each cell says whether the layer is the protocol's primary layer, a
        secondary layer or not covered.
      </caption>
      <thead>
        <tr>
          <th scope="col" className="stackmap__corner">
            Layer
          </th>
          {placed.map((p) => (
            <th key={p.slug} scope="col" className="stackmap__proto" data-family={p.family ?? undefined}>
              {p.hasPage ? (
                <a className="stackmap__head" href={`/p/${p.slug}/`}>
                  <MonoTile p={p} />
                  <span className="stackmap__name">{p.short}</span>
                </a>
              ) : (
                <span className="stackmap__head">
                  <MonoTile p={p} />
                  <span className="stackmap__name">{p.short}</span>
                </span>
              )}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((r, i) => (
          <tr key={r.id}>
            <th scope="row">{r.label}</th>
            {columns.map(({ p, cells }) => {
              const c = cells[i]!;
              const word = c.coverage === 'primary' ? 'Primary' : 'Secondary';
              const label = `${p.short} ${word}: ${r.label} layer${p.family ? ` (family: ${C_FAMILY_LABELS[p.family]})` : ''}`;
              return (
                <td
                  key={p.slug}
                  data-coverage={c.coverage ?? 'none'}
                  data-top={c.top ?? undefined}
                  data-bottom={c.bottom ?? undefined}
                  data-family={p.family ?? undefined}
                >
                  {c.coverage ? (
                    p.hasPage ? (
                      <a className="cc-stack-block" href={`/p/${p.slug}/`} data-coverage={c.coverage} aria-label={label}>
                        <span className="cc-stack-block__name">{p.short}</span>
                        <span className="cc-stack-block__cov">{word}</span>
                      </a>
                    ) : (
                      <span className="cc-stack-block cc-stack-block--off" data-coverage={c.coverage} aria-label={`${label}, page in progress`} role="img">
                        <span className="cc-stack-block__name">{p.short}</span>
                        <span className="cc-stack-block__cov">{word}</span>
                      </span>
                    )
                  ) : (
                    <span className="sr-only">Not covered</span>
                  )}
                </td>
              );
            })}
          </tr>
        ))}
      </tbody>
      <tfoot>
        <tr>
          <th scope="row">Family</th>
          {placed.map((p) => (
            <td key={p.slug} data-family={p.family ?? undefined}>
              {p.family && (
                <span className="stackmap__family">
                  <span className="dot" data-family={p.family} aria-hidden="true" />
                  {C_FAMILY_LABELS[p.family]}
                </span>
              )}
            </td>
          ))}
        </tr>
      </tfoot>
    </table>
  );
}
