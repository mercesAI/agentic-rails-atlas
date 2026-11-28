/**
 * The twenty lettered sections in six reading groups, for the contents list, the section sheet on
 * small screens and the coordinates beside each section heading.
 */
import { SECTION_IDS, type SectionId } from '../../lib/schemas';

export interface SectionGroup {
  label: string;
  ids: SectionId[];
}

const GROUPS: { label: string; from: SectionId; to: SectionId }[] = [
  { label: 'Understand', from: 'a-tldr', to: 'e-personas' },
  { label: 'Evidence', from: 'f-resources', to: 'g-publications' },
  { label: 'Risk and controls', from: 'h-security', to: 'k-observability' },
  { label: 'Market', from: 'l-ecosystem', to: 'm-timeline' },
  { label: 'Build', from: 'n-code', to: 'p-compare' },
  { label: 'Check', from: 'q-faq', to: 't-notes' },
];

export const SECTION_GROUPS: SectionGroup[] = GROUPS.map((g) => {
  const a = SECTION_IDS.indexOf(g.from);
  const b = SECTION_IDS.indexOf(g.to);
  return { label: g.label, ids: SECTION_IDS.slice(a, b + 1) };
});

export function groupOf(id: SectionId): SectionGroup | undefined {
  return SECTION_GROUPS.find((g) => g.ids.includes(id));
}

export function letterOf(id: string): string {
  return id.charAt(0).toUpperCase();
}
