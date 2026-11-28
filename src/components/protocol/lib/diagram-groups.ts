/**
 * Groups for the extra diagrams of section C, read from what each figure is (pure, unit tested):
 * - Failure flows: an id with "-failure-" or a failure-sequence diagram.
 * - Composition and security: a composition diagram, or one whose id names an attack surface, trust boundaries or
 *   threats.
 * - Alternative flows: the other flows and state machines, and sequence, state and flowchart diagrams.
 * - Structure and data: everything else (context, data model, architecture, comparison and other diagrams).
 * Entries keep their authored order inside a group; groups keep this order. A diagram whose data is missing
 * stays outside the groups.
 */
import type { DiagramMeta } from '../../../lib/schemas';

export type DiagramGroupId = 'structure' | 'alternative' | 'failure' | 'composition';

export const DIAGRAM_GROUPS: readonly { id: DiagramGroupId; title: string }[] = [
  { id: 'structure', title: 'Structure and data' },
  { id: 'alternative', title: 'Alternative flows' },
  { id: 'failure', title: 'Failure flows' },
  { id: 'composition', title: 'Composition and security' },
];

/** What the grouping needs to know about one entry of meta.diagrams. */
export interface GroupableDiagram {
  id: string;
  kind: 'diagram' | 'flow' | 'state' | 'missing';
  meta: Pick<DiagramMeta, 'type'> | null;
}

const SECURITY_ID = /attack-surface|trust-boundar|threat/;

export function diagramGroup(d: GroupableDiagram): DiagramGroupId | null {
  if (d.kind === 'missing') return null;
  const type = d.meta?.type;
  if (d.id.includes('-failure-') || type === 'failure-sequence') return 'failure';
  if (type === 'composition' || SECURITY_ID.test(d.id)) return 'composition';
  if (d.kind === 'flow' || d.kind === 'state' || type === 'sequence' || type === 'state' || type === 'flowchart') return 'alternative';
  return 'structure';
}

/** The non-empty groups in their fixed order, then the entries no group takes (missing data). */
export function groupDiagrams<T extends GroupableDiagram>(
  diagrams: readonly T[],
): { groups: { id: DiagramGroupId; title: string; items: T[] }[]; rest: T[] } {
  const groups = DIAGRAM_GROUPS.map((g) => ({ ...g, items: diagrams.filter((d) => diagramGroup(d) === g.id) })).filter((g) => g.items.length > 0);
  return { groups, rest: diagrams.filter((d) => diagramGroup(d) === null) };
}
