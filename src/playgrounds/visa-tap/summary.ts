/** Counts for the lead line above the playground (sections/SectionO.astro), taken from the simulation's own data. */
import type { LeadItem } from '@/components/playground/lead';
import { COMPONENT_CHOICES, TAMPERS, WINDOW_CHOICES } from './lib/fixtures';

export const LEAD: LeadItem[] = [
  { n: COMPONENT_CHOICES.length, one: 'component to cover', many: 'components to cover' },
  { n: WINDOW_CHOICES.length, one: 'signature window', many: 'signature windows' },
  { n: TAMPERS.filter((t) => t.value !== 'none').length, one: 'tamper in transit', many: 'tampers in transit' },
];
