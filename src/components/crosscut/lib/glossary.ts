/** Glossary page logic: full terms versus stubs, sorting, filtering and letter index. */
import type { GlossaryTerm } from '../../../lib/schemas';
import { plainOf } from './backticks';

export interface GlossaryStub {
  id: string;
  term: string;
  aliases: string[];
  protocols: string[];
}

/** A term is full when it has a plain definition, an STE definition and at least one source. */
export function isFullTerm(t: Partial<GlossaryTerm>): boolean {
  return Boolean(t.plain?.trim() && t.ste?.trim() && t.sources && t.sources.length > 0);
}

export function sortTerms<T extends { term: string }>(terms: T[]): T[] {
  return [...terms].sort((a, b) => a.term.localeCompare(b.term, 'en', { sensitivity: 'base', numeric: true }));
}

/** Stubs that are not already written as full terms (by id or by term name). */
export function openStubs(stubs: GlossaryStub[], full: GlossaryTerm[]): GlossaryStub[] {
  const ids = new Set(full.map((t) => t.id));
  const names = new Set(full.map((t) => t.term.toLowerCase()));
  return sortTerms(stubs.filter((s) => !ids.has(s.id) && !names.has(s.term.toLowerCase())));
}

/** First letter bucket: A to Z, or "#" for digits and symbols. */
export function letterOf(term: string): string {
  const c = term.trim().charAt(0).toUpperCase();
  return /[A-Z]/.test(c) ? c : '#';
}

export function termMatches(t: Pick<GlossaryTerm, 'term' | 'aliases' | 'plain' | 'protocols'>, query: string, protocol: string): boolean {
  if (protocol && !t.protocols.includes(protocol)) return false;
  const q = query.trim().toLowerCase();
  if (!q) return true;
  return [t.term, ...t.aliases, t.plain].some((s) => s.toLowerCase().includes(q));
}

/** Text the client-side filter searches (lowercased, without code marks). glossary-filter.ts reads it from the page. */
export function searchText(t: Pick<GlossaryTerm, 'term' | 'aliases' | 'plain'>): string {
  return [t.term, ...t.aliases, plainOf(t.plain)].join(' ').toLowerCase();
}

/**
 * How well a term answers a search, for ranking the results (0: no match). Every word of the query must appear in
 * the term, an alias or the plain definition; then the exact term comes first, an exact alias next, then a term
 * that starts with the query, a word of the term that does, a term that contains it, an alias that does, a term
 * that holds every word, and last a match in the definition only. Ties keep the alphabetical order.
 */
export function rankTerm(t: Pick<GlossaryTerm, 'term' | 'aliases' | 'plain'>, query: string): number {
  return rankFrom(t.term, t.aliases, searchText(t), query);
}

/** rankTerm on what the page holds per term: the term, its aliases and the search text (searchText). */
export function rankFrom(termText: string, aliasList: string[], hay: string, query: string): number {
  const q = query.trim().toLowerCase().replace(/\s+/g, ' ');
  if (!q) return 1;
  const words = q.split(' ');
  const term = termText.toLowerCase();
  const aliases = aliasList.map((a) => a.toLowerCase());
  if (!words.every((w) => hay.includes(w))) return 0;
  if (term === q) return 100;
  if (aliases.includes(q)) return 90;
  if (term.startsWith(q)) return 80;
  if (term.split(/[\s/._:-]+/).some((w) => w.startsWith(q))) return 70;
  if (term.includes(q)) return 60;
  if (aliases.some((a) => a.startsWith(q))) return 55;
  if (aliases.some((a) => a.includes(q))) return 50;
  if (words.every((w) => term.includes(w))) return 40;
  return 10;
}
