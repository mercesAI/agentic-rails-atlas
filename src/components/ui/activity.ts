/**
 * Monthly activity from timeline dates, for the small strips on protocol cards and mastheads.
 * Pure: buckets count the events dated in each calendar month of a window that ends with the
 * month of `end` (inclusive). Dates outside the window are ignored.
 */

export interface ActivityBucket {
  /** YYYY-MM */
  month: string;
  count: number;
}

export interface Activity {
  buckets: ActivityBucket[];
  /** Events inside the window. */
  total: number;
  /** Largest monthly count inside the window (0 when empty). */
  peak: number;
  from: string;
  to: string;
}

function monthKey(y: number, m: number): string {
  return `${y}-${String(m + 1).padStart(2, '0')}`;
}

export function monthlyActivity(dates: readonly string[], end: string, months = 18): Activity {
  const [ey, em] = [Number(end.slice(0, 4)), Number(end.slice(5, 7)) - 1];
  const keys: string[] = [];
  for (let i = months - 1; i >= 0; i--) {
    const t = ey * 12 + em - i;
    keys.push(monthKey(Math.floor(t / 12), t % 12));
  }
  const counts = new Map(keys.map((k) => [k, 0]));
  for (const d of dates) {
    const k = d.slice(0, 7);
    if (counts.has(k) && d <= end) counts.set(k, (counts.get(k) ?? 0) + 1);
  }
  const buckets = keys.map((month) => ({ month, count: counts.get(month) ?? 0 }));
  const total = buckets.reduce((n, b) => n + b.count, 0);
  const peak = buckets.reduce((n, b) => Math.max(n, b.count), 0);
  return { buckets, total, peak, from: keys[0] ?? '', to: keys[keys.length - 1] ?? '' };
}
