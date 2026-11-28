/** Stack map model: layer rows by protocol columns, primary and secondary coverage and the connectors of each span. */
import type { Layer } from '../../../lib/schemas';
import { C_LAYERS as LAYERS, C_LAYER_LABELS as LAYER_LABELS } from './constants';
import type { ProtocolInfo } from './protocols';

export type Coverage = 'primary' | 'secondary' | null;

export function coverageOf(p: Pick<ProtocolInfo, 'layerPrimary' | 'layersSecondary'>, layer: Layer): Coverage {
  if (p.layerPrimary === layer) return 'primary';
  if (p.layersSecondary.includes(layer)) return 'secondary';
  return null;
}

/** How a span continues between two covered layers: solid when they are next to each other, dashed when it skips one. */
export type Link = 'solid' | 'dashed' | null;

export interface StackCell {
  layer: Layer;
  row: number;
  coverage: Coverage;
  /** The connector that enters the cell from above and the one that leaves it below (null: none). */
  top: Link;
  bottom: Link;
}

/**
 * One protocol's column of the stack map, top to bottom: each layer's coverage and the connectors of the span.
 * A covered cell joins the covered cells above and below it; an uncovered cell between two covered ones carries
 * the span through as a dashed connector (the span skips that layer).
 */
export function stackColumn(p: Pick<ProtocolInfo, 'layerPrimary' | 'layersSecondary'>): StackCell[] {
  const covered = LAYERS.map((layer, i) => (coverageOf(p, layer) ? i : -1)).filter((i) => i >= 0);
  const style = (a: number | undefined, b: number | undefined): Link => (a === undefined || b === undefined ? null : b - a > 1 ? 'dashed' : 'solid');
  return LAYERS.map((layer, row) => {
    const coverage = coverageOf(p, layer);
    const prev = covered.filter((i) => i < row).pop();
    const next = covered.find((i) => i > row);
    if (coverage) return { layer, row, coverage, top: style(prev, row), bottom: style(row, next) };
    const through = prev !== undefined && next !== undefined;
    return { layer, row, coverage, top: through ? 'dashed' : null, bottom: through ? 'dashed' : null };
  });
}

export const layerRows = () => LAYERS.map((id) => ({ id, label: LAYER_LABELS[id] }));
