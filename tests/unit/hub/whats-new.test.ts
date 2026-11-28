import { describe, expect, it } from 'vitest';
import {
  FRESH_DAYS,
  dayCount,
  filterStatus,
  groupByDay,
  laneCounts,
  recentEvents,
  repoActivity,
  splitDays,
  windowStart,
} from '../../../src/components/hub/lib/whats-new';

describe("what's new", () => {
  it('starts the 90-day window on 2026-07-13 for a 2026-10-11 build', () => {
    expect(windowStart('2026-10-11')).toBe('2026-07-13');
  });

  it('summarizes repo snapshots newest first and skips non-repo files', () => {
    const rows = repoActivity(
      [
        { repo: 'a/old', url: 'https://github.com/a/old', lastCommit: { sha: 'abcdef123', date: '2026-01-02T00:00:00Z' }, latestRelease: null },
        {
          repo: 'b/new',
          url: 'https://github.com/b/new',
          lastCommit: { sha: '1234567890', date: '2026-10-01T00:00:00Z' },
          latestRelease: { tag: 'v1', publishedAt: '2026-08-01T00:00:00Z', url: 'https://github.com/b/new/releases/tag/v1' },
        },
        { fetchedAt: 'x', repos: {} },
      ],
      '2026-07-13',
    );
    expect(rows.map((r) => r.repo)).toEqual(['b/new', 'a/old']);
    expect(rows[0]?.recent).toBe(true);
    expect(rows[0]?.release?.recent).toBe(true);
    expect(rows[0]?.commit?.sha).toBe('1234567');
    expect(rows[1]?.recent).toBe(false);
    expect(rows[1]?.release).toBeNull();
  });

  it('splits events into the recent window and upcoming', () => {
    const { recent, upcoming } = recentEvents(
      [{ date: '2026-07-12' }, { date: '2026-07-13' }, { date: '2026-10-11' }, { date: '2027-01-18' }],
      '2026-07-13',
      '2026-10-11',
    );
    expect(recent.map((e) => e.date)).toEqual(['2026-10-11', '2026-07-13']);
    expect(upcoming.map((e) => e.date)).toEqual(['2027-01-18']);
  });

  it('groups events into days newest first and folds the days before the last 30', () => {
    const list = [
      { date: '2026-11-27', lane: 'x402' },
      { date: '2026-11-27', lane: 'ucp' },
      { date: '2026-11-02', lane: 'x402' },
      { date: '2026-09-15', lane: 'Policy' },
    ];
    const days = groupByDay(list);
    expect(days.map((d) => [d.date, d.events.length])).toEqual([
      ['2026-11-27', 2],
      ['2026-11-02', 1],
      ['2026-09-15', 1],
    ]);
    const start = windowStart('2026-11-28', FRESH_DAYS);
    expect(start).toBe('2026-10-29');
    const { fresh, older } = splitDays(days, start);
    expect(fresh.map((d) => d.date)).toEqual(['2026-11-27', '2026-11-02']);
    expect(older.map((d) => d.date)).toEqual(['2026-09-15']);
    expect(laneCounts(list)).toEqual({ x402: 2, ucp: 1, Policy: 1 });
  });

  it('words the filter status and the day counts', () => {
    expect(filterStatus(231, 231, 0)).toBe('Showing all 231 events.');
    expect(filterStatus(28, 231, 1)).toBe('Showing 28 of 231 events, from 1 lane.');
    expect(filterStatus(1, 1, 2)).toBe('Showing 1 of 1 event, from 2 lanes.');
    expect(dayCount(6, 6, false)).toBe('6 events');
    expect(dayCount(2, 6, true)).toBe('2 of 6 events');
    expect(dayCount(1, 1, true)).toBe('1 event');
  });
});
