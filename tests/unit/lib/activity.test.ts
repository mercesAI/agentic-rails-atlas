import { describe, expect, it } from 'vitest';
import { monthlyActivity } from '@/components/ui/activity';

describe('monthlyActivity', () => {
  it('counts events per month in a window that ends with the month of the end date', () => {
    const a = monthlyActivity(['2026-11-20', '2026-11-02', '2026-10-31', '2026-06-01', '2025-01-01'], '2026-11-28', 6);
    expect(a.buckets.map((b) => b.month)).toEqual(['2026-06', '2026-07', '2026-08', '2026-09', '2026-10', '2026-11']);
    expect(a.buckets.map((b) => b.count)).toEqual([1, 0, 0, 0, 1, 2]);
    expect(a).toMatchObject({ total: 4, peak: 2, from: '2026-06', to: '2026-11' });
  });

  it('crosses a year boundary and ignores dates after the end date', () => {
    const a = monthlyActivity(['2026-01-15', '2025-12-31', '2026-02-20'], '2026-02-10', 3);
    expect(a.buckets).toEqual([
      { month: '2025-12', count: 1 },
      { month: '2026-01', count: 1 },
      { month: '2026-02', count: 0 },
    ]);
  });

  it('is empty without dates', () => {
    expect(monthlyActivity([], '2026-11-28', 18)).toMatchObject({ total: 0, peak: 0 });
  });
});
