/** How long before the build a date is: up to 30 days, over 30, over 90. */
export type FreshnessLevel = 'green' | 'amber' | 'red';

/** The words beside a date of each level (ui/FreshnessBadge.astro). A recent date needs none. */
export const FRESHNESS_WORDS: Record<FreshnessLevel, string> = {
  green: '',
  amber: 'over 30 days ago',
  red: 'over 90 days ago',
};

const DAY = 86_400_000;

export function daysBetween(from: string, to: string): number {
  const a = Date.parse(`${from}T00:00:00Z`);
  const b = Date.parse(`${to}T00:00:00Z`);
  if (Number.isNaN(a) || Number.isNaN(b)) return Number.POSITIVE_INFINITY;
  return Math.max(0, Math.round((b - a) / DAY));
}

export function freshness(date: string, buildDate: string): { level: FreshnessLevel; days: number } {
  const days = daysBetween(date, buildDate);
  const level: FreshnessLevel = days <= 30 ? 'green' : days <= 90 ? 'amber' : 'red';
  return { level, days };
}

/** FreshnessBadge tooltip and the key facts age line: "on the build date ...", "1 day before the build date ..." or "N days before ...". */
export function freshnessTitle(days: number, buildDate: string): string {
  if (days === 0) return `on the build date ${buildDate}`;
  return `${days} ${days === 1 ? 'day' : 'days'} before the build date ${buildDate}`;
}
