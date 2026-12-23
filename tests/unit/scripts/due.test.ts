import { describe, expect, it } from 'vitest';
import { dueStatements, isIgnored, jsonStrings, sentences, stripTags } from '../../../scripts/lib/due';

const TODAY = '2026-12-22';
const dates = (text: string) => dueStatements(text, TODAY).map((s) => `${s.date}${s.past ? ' past' : ''}`);

describe('due statements', () => {
  it('finds plans whose date has passed and keeps future ones', () => {
    expect(dates('T14 is scheduled for mainnet on 2026-12-08 at 15:00 UTC.')).toEqual(['2026-12-08 past']);
    expect(dates('The deadline for a petition is about 2026-12-09.')).toEqual(['2026-12-09 past']);
    expect(dates('Both await the second reading (indicative plenary 2026-12-14).')).toEqual(['2026-12-14 past']);
    expect(dates('Trial is set for 2027-09-27.')).toEqual(['2027-09-27']);
    expect(dates('Comments are due by 2027-01-15.')).toEqual(['2027-01-15']);
  });

  it('reads "target" in lower case only, and only as a target date', () => {
    expect(dates("Target's press release of 2026-11-27 lists holiday options.")).toEqual([]);
    expect(dates('In revision 2025-11-25, which the draft targets, the code means something else.')).toEqual([]);
    expect(dates('Tempo gives target dates of 2026-12-08 for the testnet and 2026-12-15 for mainnet.')).toEqual(['2026-12-08 past', '2026-12-15 past']);
  });

  it('treats a date the sentence reads "as of" as the reading date, and a later as-of date as resolving the plan', () => {
    expect(dates('As of 2026-11-14 both files await the plenary, indicatively of 2026-12-14.')).toEqual(['2026-12-14 past']);
    expect(dates('The vote was scheduled for 2026-12-14; as of 2026-12-22 the Parliament had adopted both texts.')).toEqual(['2026-12-14']);
    expect(dates('Planned SDK support and managed rules (announced 2025-10-24).')).toEqual([]);
    expect(dates('A program and API set for agent commerce, announced on 2025-04-30.')).toEqual([]);
  });

  it('treats a later non-plan date in the sentence as resolving the plan', () => {
    expect(dates('T14 was scheduled for mainnet on 2026-12-08; the repository has marked it Mainnet since 2026-12-14.')).toEqual(['2026-12-08']);
    expect(dates('Both await the plenary, indicatively 2026-12-14; trial is set for 2027-09-27.')).toEqual(['2026-12-14 past', '2027-09-27']);
  });

  it('ignores dates far from the marker and sentences with no marker', () => {
    expect(dates('T14 became active on mainnet on 2026-12-08.')).toEqual([]);
    expect(dates('It was planned, as several reports over the following months described in some detail, and shipped 2026-10-01.')).toEqual([]);
  });

  it('splits at line breaks so list items stand alone, and strips tags', () => {
    expect(sentences('- 2026-11-20: hearing set\n- 2026-12-08: launched')).toEqual(['- 2026-11-20: hearing set', '- 2026-12-08: launched']);
    expect(stripTags('Scheduled for 2026-12-08.<Cite ids="clm-x" /> Next.')).toBe('Scheduled for 2026-12-08. Next.');
  });

  it('collects statement strings from JSON, skipping ids, URLs and dated records', () => {
    const value = {
      claims: [
        { id: 'clm-1', text: 'Mainnet is scheduled for 2026-12-08.', sources: ['src-a'] },
        { id: 'clm-2', text: 'Testnet is scheduled for 2026-11-24.', sources: ['src-a'], asOf: '2026-11-20' },
      ],
      events: [{ date: '2026-11-20', title: 'T14 scheduled', detail: 'Mainnet is scheduled for 2026-12-08.' }],
      changedRecently: [{ date: '2026-11-24', text: 'Mainnet was scheduled for 2026-12-08.', claimIds: ['clm-1'] }],
      url: 'https://example.com/2026-12-08',
    };
    expect(jsonStrings(value)).toEqual(['Mainnet is scheduled for 2026-12-08.']);
  });

  it('matches ignore entries by file and sentence substring', () => {
    const ignore = [{ file: 'a.mdx', contains: 'set for, and reported to have taken place on', reason: 'historical' }];
    expect(isIgnored('a.mdx', 'The hearing was set for, and reported to have taken place on, 2026-11-20.', ignore)).toBe(true);
    expect(isIgnored('b.mdx', 'The hearing was set for, and reported to have taken place on, 2026-11-20.', ignore)).toBe(false);
  });
});
