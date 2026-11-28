/**
 * The controls map grid, rendered on the server only: the 14 controls as rows, the protocols as columns, each cell
 * tinted by its support level with a distinct mark and the word (never color alone). A cell is a button; its note
 * and sources wait in a template beside it, which the ControlsMap island shows in its detail panel, so the notes
 * travel once, in the HTML, and none in the island's props.
 */
import type { ControlCell } from '../../lib/schemas';
import { controlKey, indexControlCells, SUPPORT_TEXT } from './lib/controls';
import type { ProtocolInfo, SourceNumbers } from './lib/protocols';
import { Brk, CiteMarker, InProgressTag, MonoTile, SupportMark } from './parts';

export interface ControlsGridProps {
  controls: { id: string; label: string; description: string }[];
  protocols: ProtocolInfo[];
  cells: ControlCell[];
  numbers: SourceNumbers;
  captionId: string;
}

/** The id of the template that holds a cell's note. */
export const noteTemplateId = (protocol: string, control: string) => `ctrl-note-${protocol}--${control}`;

export default function ControlsGrid({ controls, protocols, cells, numbers, captionId }: ControlsGridProps) {
  const idx = indexControlCells(cells);
  const covered = new Set(cells.map((c) => c.protocol));
  return (
    <table className="cc-table cc-ctrl" style={{ ['--cc-cols' as string]: protocols.length }}>
      <caption id={captionId} className="sr-only">
        Controls by protocol. Each cell gives the support level; select it to read its note and sources.
      </caption>
      <thead>
        <tr>
          <th scope="col" className="cc-ctrl__corner">
            Control
          </th>
          {protocols.map((p) => (
            <th key={p.slug} scope="col" className="cc-ctrl__proto" data-slug={p.slug} data-name={p.short} data-family={p.family ?? undefined}>
              <span className="cc-ctrl__head">
                <MonoTile p={p} />
                {p.hasPage ? <a href={`/p/${p.slug}/#i-controls`}>{p.short}</a> : <span>{p.short}</span>}
              </span>
              {!covered.has(p.slug) && <InProgressTag />}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {controls.map((ctrl) => (
          <tr key={ctrl.id} id={`ctrl-${ctrl.id}`} data-control={ctrl.id}>
            <th scope="row">{ctrl.label}</th>
            {protocols.map((p) => {
              const c = idx.get(controlKey(p.slug, ctrl.id));
              if (!c)
                return (
                  <td key={p.slug} className="cc-ctrl__cell cc-cell--empty" data-slug={p.slug}>
                    {covered.has(p.slug) ? 'No entry yet' : <InProgressTag />}
                  </td>
                );
              const key = controlKey(p.slug, ctrl.id);
              return (
                <td key={p.slug} className="cc-ctrl__cell" data-slug={p.slug} data-support={c.support}>
                  <button
                    type="button"
                    className="cc-ctrl-btn"
                    data-cell={key}
                    aria-pressed="false"
                    aria-label={`${p.short}, ${ctrl.label}: ${SUPPORT_TEXT[c.support]}. Show note and sources.`}
                  >
                    <SupportMark support={c.support} />
                  </button>
                  <template id={noteTemplateId(p.slug, ctrl.id)}>
                    <p>
                      <Brk text={c.note} /> <CiteMarker sources={c.sources} numbers={numbers} />
                    </p>
                  </template>
                </td>
              );
            })}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
