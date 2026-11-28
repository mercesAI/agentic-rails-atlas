/** Counts for the lead line above the playground (sections/SectionO.astro), taken from the simulation's own data. */
import type { LeadItem } from '@/components/playground/lead';
import { FLOW_ORDER_TEXT } from './lib/flows';
import { HEADERS } from './lib/messages';
import { FAILURES } from './lib/simulate';

export const LEAD: LeadItem[] = [
  { n: Object.keys(HEADERS).length, one: 'protocol version', many: 'protocol versions' },
  { n: Object.keys(FLOW_ORDER_TEXT).length, one: 'payment flow', many: 'payment flows' },
  { n: FAILURES.filter((f) => f.id !== 'none').length, one: 'failure to inject', many: 'failures to inject' },
];
