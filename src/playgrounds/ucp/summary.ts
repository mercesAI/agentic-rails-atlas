/** Counts for the lead line above the playground (sections/SectionO.astro), taken from the simulation's own data. */
import type { LeadItem } from '@/components/playground/lead';
import { INSTRUMENT_OPTIONS } from './lib/fixtures';
import { OPERATION_ORDER } from './lib/transport';
import { CHECKOUT_STATUSES } from './lib/types';

export const LEAD: LeadItem[] = [
  { n: CHECKOUT_STATUSES.length, one: 'checkout status', many: 'checkout statuses' },
  { n: OPERATION_ORDER.length, one: 'operation', many: 'operations' },
  { n: INSTRUMENT_OPTIONS.length, one: 'payment instrument', many: 'payment instruments' },
];
