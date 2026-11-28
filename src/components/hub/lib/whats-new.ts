/**
 * What's new (pure, unit tested): spec repository snapshots from
 * src/generated/github/*.json and timeline events inside the 90-day window,
 * grouped by day; the newest 30 days show first and the rest fold away.
 */
import { shiftDays } from './dates';

export const WINDOW_DAYS = 90;

/** Days of events the page shows before "Show older". */
export const FRESH_DAYS = 30;

export interface RepoSnapshot {
  repo: string;
  url: string;
  description?: string | null;
  stars?: number;
  archived?: boolean;
  pushedAt?: string | null;
  lastCommit?: { sha: string; date: string } | null;
  latestRelease?: { tag: string; name?: string | null; publishedAt: string; url: string } | null;
  latestTag?: string | null;
  fetchedAt?: string;
}

export interface RepoActivity {
  repo: string;
  url: string;
  description: string;
  archived: boolean;
  release: { tag: string; date: string; url: string; recent: boolean } | null;
  commit: { sha: string; date: string; recent: boolean } | null;
  /** Latest of release and commit dates (YYYY-MM-DD), or ''. */
  latest: string;
  recent: boolean;
  fetchedAt: string;
}

/** First day of the window that ends on `buildDate`. */
export function windowStart(buildDate: string, days = WINDOW_DAYS): string {
  return shiftDays(buildDate, days);
}

const day = (iso?: string | null): string => (iso ? iso.slice(0, 10) : '');

export function isRepoSnapshot(v: unknown): v is RepoSnapshot {
  return Boolean(v && typeof v === 'object' && typeof (v as RepoSnapshot).repo === 'string' && typeof (v as RepoSnapshot).url === 'string');
}

/** Repo activity sorted newest first; snapshots that are not repo records are skipped. */
export function repoActivity(snapshots: unknown[], since: string): RepoActivity[] {
  return snapshots
    .filter(isRepoSnapshot)
    .map((s) => {
      const rDate = day(s.latestRelease?.publishedAt);
      const cDate = day(s.lastCommit?.date);
      const release = s.latestRelease && rDate ? { tag: s.latestRelease.tag, date: rDate, url: s.latestRelease.url, recent: rDate >= since } : null;
      const commit = s.lastCommit && cDate ? { sha: s.lastCommit.sha.slice(0, 7), date: cDate, recent: cDate >= since } : null;
      const latest = [rDate, cDate].sort().at(-1) ?? '';
      return {
        repo: s.repo,
        url: s.url,
        description: s.description ?? '',
        archived: Boolean(s.archived),
        release,
        commit,
        latest,
        recent: latest >= since && latest !== '',
        fetchedAt: day(s.fetchedAt),
      };
    })
    .sort((a, b) => b.latest.localeCompare(a.latest) || a.repo.localeCompare(b.repo));
}

/** Events dated inside [since, until], newest first; later-dated events are returned separately as upcoming. */
export function recentEvents<T extends { date: string }>(events: T[], since: string, until: string): { recent: T[]; upcoming: T[] } {
  const recent = events.filter((e) => e.date >= since && e.date <= until).sort((a, b) => b.date.localeCompare(a.date));
  const upcoming = events.filter((e) => e.date > until).sort((a, b) => a.date.localeCompare(b.date));
  return { recent, upcoming };
}

export interface Day<T> {
  date: string;
  events: T[];
}

/** One group per date, in the order the dates first appear (newest first for recentEvents output). */
export function groupByDay<T extends { date: string }>(events: T[]): Day<T>[] {
  const map = new Map<string, T[]>();
  for (const e of events) {
    const list = map.get(e.date);
    if (list) list.push(e);
    else map.set(e.date, [e]);
  }
  return [...map.entries()].map(([date, list]) => ({ date, events: list }));
}

/** Splits days into those on or after `start` (shown first) and the older ones (folded). */
export function splitDays<T>(days: Day<T>[], start: string): { fresh: Day<T>[]; older: Day<T>[] } {
  return { fresh: days.filter((d) => d.date >= start), older: days.filter((d) => d.date < start) };
}

const count = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** The status line under the lane chips. */
export function filterStatus(shown: number, total: number, lanes: number): string {
  return lanes === 0 ? `Showing all ${count(total, 'event')}.` : `Showing ${shown} of ${count(total, 'event')}, from ${count(lanes, 'lane')}.`;
}

/** A day's count line: "6 events", or "2 of 6 events" while a lane filter hides some. */
export function dayCount(shown: number, total: number, filtered: boolean): string {
  return filtered && shown !== total ? `${shown} of ${count(total, 'event')}` : count(total, 'event');
}

/** Events per lane, for the lane chips. */
export function laneCounts(events: { lane: string }[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const e of events) out[e.lane] = (out[e.lane] ?? 0) + 1;
  return out;
}
