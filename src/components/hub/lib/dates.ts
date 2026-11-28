/** Small date helpers for YYYY-MM-DD strings (UTC, no time zone drift). Pure, unit tested. */
import { versionParts, type VersionParts } from '../../../lib/version-label';

const ISO = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Days since 1970-01-01 for a YYYY-MM-DD string; NaN when the string is not a date. */
export function dayNumber(date: string): number {
  const m = ISO.exec(date);
  if (!m) return Number.NaN;
  return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) / 86_400_000;
}

/** The YYYY-MM-DD date `days` days before (negative: after) `date`. */
export function shiftDays(date: string, days: number): string {
  const n = dayNumber(date);
  if (Number.isNaN(n)) return date;
  return new Date((n - days) * 86_400_000).toISOString().slice(0, 10);
}

export const yearOf = (date: string): number => Number(date.slice(0, 4));
export const monthOf = (date: string): string => date.slice(0, 7);

/** The earliest and latest of a list of YYYY-MM-DD dates (null when none is a date). */
export function dateSpan(dates: readonly string[]): { from: string; to: string } | null {
  const sorted = dates.filter((d) => ISO.test(d)).sort();
  return sorted.length ? { from: sorted[0]!, to: sorted[sorted.length - 1]! } : null;
}

/**
 * A version label and its date as separate fields (lib/version-label.ts), with the date field dropped when any
 * part of the label already states that date, so a page never shows the same date twice in one line.
 */
export function versionFields(label: string, date: string): VersionParts {
  const v = versionParts(label, date);
  return { ...v, showDate: v.showDate && !v.rest.includes(date) };
}
