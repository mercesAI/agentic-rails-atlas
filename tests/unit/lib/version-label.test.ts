import { describe, expect, it } from 'vitest';
import { versionParts } from '@/lib/version-label';

describe('versionParts', () => {
  it('splits the head from the rest and keeps the date as its own field', () => {
    const v = versionParts('Spec v2.0 (x402Version 2); SDK @x402/core 2.32.0 on 2026-11-20', '2025-12-09');
    expect(v.head).toBe('Spec v2.0');
    expect(v.rest).toBe('x402Version 2; SDK @x402/core 2.32.0 on 2026-11-20');
    expect(v).toMatchObject({ date: '2025-12-09', dateLabel: 'Dated', showDate: true });
  });

  it('does not repeat a date the head already states', () => {
    expect(versionParts('2026-04-17 (dated spec folder; no Git tag or release)', '2026-04-17')).toMatchObject({
      head: '2026-04-17',
      rest: 'dated spec folder; no Git tag or release',
      showDate: false,
    });
    expect(versionParts('v2026-08-25 (dated release)', '2026-08-25').showDate).toBe(false);
  });

  it('says when the rest of the label states the date', () => {
    expect(versionParts('x402 v2.0; ERC-8004 Draft (text of 2026-01-25)', '2026-01-25')).toMatchObject({ showDate: true, dateInRest: true });
    expect(versionParts('Spec v2.0 (x402Version 2); SDK @x402/core 2.32.0 on 2026-11-20', '2025-12-09').dateInRest).toBe(false);
  });

  it('turns a trailing verb into the label of the date', () => {
    const v = versionParts('Unversioned specification (sample code last changed 2025-10-28); launched', '2025-10-14');
    expect(v).toMatchObject({ head: 'Unversioned specification', rest: 'sample code last changed 2025-10-28', dateLabel: 'Launched' });
  });

  it('cuts at the first sentence break and keeps version numbers whole', () => {
    expect(versionParts('No program version numbers. Verifiable Intent 0.1 (tag v0.1.0)', '2026-04-20')).toMatchObject({
      head: 'No program version numbers',
      rest: 'Verifiable Intent 0.1 (tag v0.1.0)',
    });
    expect(versionParts('v0.2.0 (specification titled Agentic Payment Protocol v0.2)', '2026-04-28').head).toBe('v0.2.0');
    expect(versionParts('v1.2', '2026-01-01')).toMatchObject({ head: 'v1.2', rest: '' });
  });
});
