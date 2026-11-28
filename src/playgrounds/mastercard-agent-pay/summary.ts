/** Counts for the lead line above the playground (sections/SectionO.astro), taken from the simulation's own data. */
import type { LeadItem } from '@/components/playground/lead';
import { STATES } from './lib/lifecycle';
import { FAULTS } from './lib/vi';

export const LEAD: LeadItem[] = [
  { n: STATES.length, one: 'token state', many: 'token states' },
  { n: FAULTS.filter((f) => f.id !== 'none').length, one: 'way to break the chain', many: 'ways to break the chain' },
];
