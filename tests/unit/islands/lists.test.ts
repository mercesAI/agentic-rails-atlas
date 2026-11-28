import { describe, expect, it } from 'vitest';
import {
  MONTH_MARKERS_FROM,
  groupPublications,
  groupResources,
  kindCounts,
  latestEvent,
  publicationGroupOf,
  timelineYears,
} from '../../../src/components/protocol/lib/lists';
import type { Publication, Resource, TimelineEvent } from '../../../src/lib/schemas';

const res = (id: string, type: Resource['type'], startHere = false): Resource => ({
  id: `res-${id}`,
  protocols: ['x402'],
  title: id,
  url: `https://example.org/${id}`,
  publisher: 'P',
  type,
  badge: 'official',
  note: 'n',
  ...(startHere ? { startHere } : {}),
});

const pub = (id: string, relation: Publication['relation'], year: number, themes: string[] = []): Publication => ({
  id: `pub-${id}`,
  title: id,
  authors: ['A'],
  year,
  peerReviewed: false,
  url: `https://example.org/${id}`,
  themes,
  protocols: ['x402'],
  relation,
  summary: 's',
  whyItMatters: 'w',
  verifiedAt: '2026-01-01',
  verifiedVia: 'arxiv',
  bibtex: '@misc{x}',
});

const ev = (date: string, kind: TimelineEvent['kind'] = 'release', title = date): TimelineEvent => ({
  date,
  lane: 'x402',
  title,
  kind,
  sources: ['src-1'],
  confidence: 'verified',
});

describe('groupResources', () => {
  it('puts the start-here entries first and groups the rest by kind, keeping data order and every entry', () => {
    const list = [res('a', 'repo', true), res('b', 'spec'), res('c', 'tutorial'), res('d', 'standard'), res('e', 'community'), res('f', 'docs', true)];
    const { start, groups } = groupResources(list);
    expect(start.map((r) => r.id)).toEqual(['res-a', 'res-f']);
    expect(groups.map((g) => [g.id, g.items.map((r) => r.id)])).toEqual([
      ['specs', ['res-b', 'res-d']],
      ['docs', ['res-c']],
      ['analysis', ['res-e']],
    ]);
    expect(start.length + groups.reduce((n, g) => n + g.items.length, 0)).toBe(list.length);
  });
});

describe('groupPublications', () => {
  it('groups by relation, then theme, newest first, and folds all but the first papers', () => {
    const list = [
      ...Array.from({ length: 8 }, (_, i) => pub(`d${i}`, 'direct', 2020 + i)),
      pub('s1', 'related', 2025, ['security']),
      pub('s2', 'related', 2024, ['attack surface']),
      pub('s3', 'foundation', 2023, ['threat model']),
      pub('s4', 'related', 2022, ['privacy']),
      pub('s5', 'related', 2021, ['security']),
      pub('g1', 'grey', 2026, ['security']),
    ];
    const groups = groupPublications(list);
    expect(groups.map((g) => g.id)).toEqual(['direct', 'security', 'grey']);
    const direct = groups[0]!;
    expect(direct.shown.map((p) => p.year)).toEqual([2027, 2026, 2025, 2024, 2023]);
    expect(direct.more).toHaveLength(3);
    const security = groups[1]!;
    expect(security.shown).toHaveLength(3);
    expect(security.more).toHaveLength(2);
    // A fold that would hold one paper is not made: that paper is shown too.
    const four = groupPublications([pub('a', 'related', 2020), pub('b', 'related', 2021), pub('c', 'related', 2022), pub('d', 'related', 2023)]);
    expect(four[0]!.shown).toHaveLength(4);
    expect(four[0]!.more).toHaveLength(0);
  });

  it('keeps grey literature in its own group whatever its themes', () => {
    expect(publicationGroupOf(pub('g', 'grey', 2026, ['security', 'law']))).toBe('grey');
    expect(publicationGroupOf(pub('f', 'foundation', 2026))).toBe('foundation');
  });
});

describe('timeline', () => {
  it('buckets by year, oldest first, and by month only in busy years', () => {
    const quiet = [ev('2025-03-01'), ev('2025-01-02')];
    const busy = Array.from({ length: MONTH_MARKERS_FROM + 1 }, (_, i) => ev(`2026-${String((i % 3) + 1).padStart(2, '0')}-${String(i + 1).padStart(2, '0')}`));
    const years = timelineYears([...busy, ...quiet]);
    expect(years.map((y) => [y.year, y.events.length, y.byMonth])).toEqual([
      ['2025', 2, false],
      ['2026', MONTH_MARKERS_FROM + 1, true],
    ]);
    expect(years[0]!.events.map((e) => e.date)).toEqual(['2025-01-02', '2025-03-01']);
    expect(years[1]!.months.map((m) => m.key)).toEqual(['2026-01', '2026-02', '2026-03']);
    expect(years[1]!.months.reduce((n, m) => n + m.events.length, 0)).toBe(MONTH_MARKERS_FROM + 1);
  });

  it('counts kinds, most frequent first, and finds the latest event', () => {
    const list = [ev('2026-01-01', 'security'), ev('2026-01-02', 'release'), ev('2026-01-03', 'release', 'last'), ev('2025-12-31', 'launch')];
    expect(kindCounts(list, ['announce', 'release', 'launch', 'security'])).toEqual([
      { kind: 'release', count: 2 },
      { kind: 'launch', count: 1 },
      { kind: 'security', count: 1 },
    ]);
    expect(latestEvent(list)?.title).toBe('last');
    expect(latestEvent([])).toBeUndefined();
  });
});
