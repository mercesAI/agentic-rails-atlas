/** Counts for the lead line above the playground (sections/SectionO.astro), taken from the simulation's own data. */
import type { LeadItem } from '@/components/playground/lead';
import { INTENTS, METHODS } from './lib/methods';

export const LEAD: LeadItem[] = [
  { n: INTENTS.length, one: 'intent', many: 'intents' },
  { n: METHODS.length, one: 'payment method', many: 'payment methods' },
];
