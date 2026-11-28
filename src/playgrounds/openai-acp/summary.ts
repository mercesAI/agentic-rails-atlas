/** Counts for the lead line above the playground (sections/SectionO.astro), taken from the simulation's own data. */
import type { LeadItem } from '@/components/playground/lead';
import { HANDLERS } from './lib/fixtures';
import { LATEST, SPEC_VERSIONS, STATUSES } from './lib/types';

export const LEAD: LeadItem[] = [
  { n: SPEC_VERSIONS.length, one: 'spec version', many: 'spec versions' },
  { n: STATUSES[LATEST].length, one: `status in ${LATEST}`, many: `statuses in ${LATEST}` },
  { n: HANDLERS.length, one: 'payment handler', many: 'payment handlers' },
];
