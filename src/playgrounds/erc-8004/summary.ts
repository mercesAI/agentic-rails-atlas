/** Counts for the lead line above the playground (sections/SectionO.astro), taken from the simulation's own data. */
import type { LeadItem } from '@/components/playground/lead';
import { TRUST_EXAMPLES } from './lib/fixtures';
import { DEFAULT_SCENARIO } from './lib/reputation';

export const LEAD: LeadItem[] = [
  { n: TRUST_EXAMPLES.length, one: 'trust model', many: 'trust models' },
  { n: DEFAULT_SCENARIO.honest + DEFAULT_SCENARIO.sybils, one: 'reviewer in the default scenario', many: 'reviewers in the default scenario' },
];
