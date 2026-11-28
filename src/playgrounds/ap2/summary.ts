/** Counts for the lead line above the playground (sections/SectionO.astro), taken from the simulation's own data. */
import type { LeadItem } from '@/components/playground/lead';
import { TAMPERS } from './lib/flow';
import { CHECKOUT_CONSTRAINT_TYPES, ERROR_CODES, PAYMENT_CONSTRAINT_TYPES } from './lib/types';

export const LEAD: LeadItem[] = [
  { n: CHECKOUT_CONSTRAINT_TYPES.length + PAYMENT_CONSTRAINT_TYPES.length, one: 'constraint type', many: 'constraint types' },
  { n: TAMPERS.filter((t) => t.id !== 'none').length, one: 'tamper to inject', many: 'tampers to inject' },
  { n: ERROR_CODES.length, one: 'error code', many: 'error codes' },
];
