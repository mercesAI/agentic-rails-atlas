/**
 * The eight protocols grouped by layer family, in stack order: identity and trust, authorization and
 * intent, checkout and orders, payment execution. Inside a family the protocol order field decides.
 * Shared by the header menu, the footer and the home lanes so all three list the same order.
 */
import { FAMILIES, FAMILY_LABELS } from '../../lib/taxonomy';

type Family = (typeof FAMILIES)[number];

export interface FamilyGroup<P> {
  family: Family;
  label: string;
  /** 1 to 4, the position of the family in the stack. */
  index: number;
  items: P[];
}

export function groupByFamily<P extends { family: Family; order: number }>(protocols: readonly P[]): FamilyGroup<P>[] {
  return FAMILIES.map((family, i) => ({
    family,
    label: FAMILY_LABELS[family],
    index: i + 1,
    items: protocols.filter((p) => p.family === family).sort((a, b) => a.order - b.order),
  })).filter((g) => g.items.length > 0);
}

/**
 * A protocol name for menus and lists: the name without a trailing parenthetical expansion, which the
 * monogram beside it already shows ("Stripe MPP (Machine Payments Protocol)" becomes "Stripe MPP").
 */
export function shortName(name: string): string {
  return name.replace(/\s*\([^)]*\)\s*$/, '').trim() || name;
}

/** Protocols flattened in stack order (family first, then order). */
export function stackOrder<P extends { family: Family; order: number }>(protocols: readonly P[]): P[] {
  return groupByFamily(protocols).flatMap((g) => g.items);
}
