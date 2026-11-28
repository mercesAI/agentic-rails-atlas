import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  chipSuffix,
  groupOrbit,
  groupRelations,
  neighbors,
  noteWords,
  orbitLink,
  statusParts,
  ORBIT_CATEGORY_LABELS,
} from '../../../src/components/hub/lib/orbit';
import { dateSpan, versionFields } from '../../../src/components/hub/lib/dates';

const sources = new Map([
  ['src-news', { url: 'https://news.example/a', primary: false }],
  ['src-spec', { url: 'https://spec.example/b', primary: true }],
]);

describe('orbit links', () => {
  it('links starred items to their mini page', () => {
    expect(orbitLink({ slug: 'mcp', name: 'MCP', category: 'agent-communication', starred: true, sources: ['src-news'] }, sources)).toEqual({
      href: '/orbit/mcp/',
      external: false,
    });
  });
  it('links other items to the primary source, else the first source', () => {
    expect(orbitLink({ slug: 'x', name: 'X', category: 'legal-policy', starred: false, sources: ['src-news', 'src-spec'] }, sources)).toEqual({
      href: 'https://spec.example/b',
      external: true,
    });
    expect(orbitLink({ slug: 'y', name: 'Y', category: 'legal-policy', starred: false, sources: ['src-missing', 'src-news'] }, sources)?.href).toBe(
      'https://news.example/a',
    );
    expect(orbitLink({ slug: 'z', name: 'Z', category: 'legal-policy', starred: false, sources: ['src-missing'] }, sources)).toBeNull();
  });
});

describe('orbit grouping', () => {
  it('keeps category order, puts starred first and drops empty groups', () => {
    const groups = groupOrbit([
      { slug: 'b', name: 'B', category: 'machine-payments', starred: false, sources: [] },
      { slug: 'a', name: 'A', category: 'machine-payments', starred: false, sources: [] },
      { slug: 'l', name: 'L402', category: 'machine-payments', starred: true, sources: [] },
      { slug: 'm', name: 'MCP', category: 'agent-communication', starred: true, sources: [] },
    ]);
    expect(groups.map((g) => g.category)).toEqual(['agent-communication', 'machine-payments']);
    expect(groups[1]?.items.map((i) => i.slug)).toEqual(['l', 'a', 'b']);
    expect(groups[0]?.label).toBe(ORBIT_CATEGORY_LABELS['agent-communication']);
  });

  it('finds the previous and next item of a list', () => {
    const list = [{ slug: 'a' }, { slug: 'b' }, { slug: 'c' }];
    expect(neighbors(list, 'b')).toEqual({ prev: { slug: 'a' }, next: { slug: 'c' } });
    expect(neighbors(list, 'a')).toEqual({ prev: undefined, next: { slug: 'b' } });
    expect(neighbors(list, 'x')).toEqual({});
  });
});

describe('orbit note word count', () => {
  it('counts the words a reader sees, not component tags, link targets or markup', () => {
    const body = 'ANP targets agents. <Cite ids="src-a src-b" /> It adapts [AP2](/p/ap2/) and uses `did:wba` names.\n\n## Why it matters\n\n- **Two** points';
    expect(noteWords(body)).toBe(15);
    expect(noteWords('')).toBe(0);
    expect(noteWords(undefined)).toBe(0);
    expect(noteWords('{/* a comment */} One word <Callout type="note">two</Callout>')).toBe(3);
  });

  it('counts every orbit note in the content collection as more than zero words', () => {
    const dir = join(process.cwd(), 'src/content/orbit');
    for (const file of readdirSync(dir).filter((f) => f.endsWith('.mdx'))) {
      const body = readFileSync(join(dir, file), 'utf8').split(/^---$/m).slice(2).join('---');
      expect(noteWords(body), file).toBeGreaterThan(0);
    }
  });
});

describe('orbit status line', () => {
  it('splits the lead phrase from the rest and keeps the text as written', () => {
    const s = statusParts('Live (latest release v1.0.1; v1.1.0-rc tagged 2026-10-29, not released)');
    expect(s).toEqual({ head: 'Live', tail: ' (latest release v1.0.1; v1.1.0-rc tagged 2026-10-29, not released)', tone: 'live' });
    expect(statusParts('Mixed; ERC-4337 Final').head + statusParts('Mixed; ERC-4337 Final').tail).toBe('Mixed; ERC-4337 Final');
    expect(statusParts('Pilot')).toEqual({ head: 'Pilot', tail: '', tone: 'pilot' });
  });

  it('takes the tone only from the first or last word of the lead phrase', () => {
    expect(statusParts('Draft (both); implemented in MetaMask').tone).toBe('draft');
    expect(statusParts('Working group draft (-01); charter milestones not yet met').tone).toBe('draft');
    expect(statusParts('Deprecated (repository archived 2026-10-20; was beta)').tone).toBe('ended');
    expect(statusParts('Final ERC; code in two lines').tone).toBe('live');
    expect(statusParts('Published RFCs (Proposed Standard)').tone).toBe('live');
    expect(statusParts('Mixed (closed beta, announced)').tone).toBe('mixed');
    expect(statusParts('x402r live SDK; A402 paper only').tone).toBe('other');
    expect(statusParts('Community group active; a working group listed').tone).toBe('other');
    expect(statusParts('Injunction vacated (mandate 2026-09-18)').tone).toBe('other');
  });
});

describe('orbit relations', () => {
  const rank = (slug: string) => ['erc-8004', 'visa-tap', 'ap2', 'openai-acp', 'ucp', 'x402', 'stripe-mpp'].indexOf(slug);
  it('groups by relation type in label order and lists the protocols in stack order', () => {
    const groups = groupRelations(
      [
        { to: 'x402', type: 'compatible-with' },
        { to: 'ucp', type: 'complements' },
        { to: 'erc-8004', type: 'compatible-with' },
        { to: 'ap2', type: 'complements' },
      ],
      rank,
    );
    expect(groups.map((g) => g.label)).toEqual(['Complements', 'Compatible with']);
    expect(groups[0]?.items.map((r) => r.to)).toEqual(['ap2', 'ucp']);
    expect(groups[1]?.items.map((r) => r.to)).toEqual(['erc-8004', 'x402']);
  });

  it('gives a short chip label a suffix that ends the accessible name with the full name', () => {
    expect(chipSuffix('x402', 'x402')).toBe('');
    expect(chipSuffix('ERC-8004', 'ERC-8004: Trustless Agents')).toBe(': Trustless Agents');
    expect(chipSuffix('Visa TAP', 'Visa Trusted Agent Protocol')).toBe(' (Visa Trusted Agent Protocol)');
    expect(chipSuffix('ACP', 'Agentic Commerce Protocol (ACP)')).toBe(' (Agentic Commerce Protocol)');
    expect(chipSuffix('MPP', 'Stripe MPP (Machine Payments Protocol)')).toBe(' (Stripe MPP)');
    expect(chipSuffix('Agent Pay', 'Mastercard Agent Pay')).toBe(' (Mastercard Agent Pay)');
  });
});

describe('hub dates', () => {
  it('spans the earliest and latest date', () => {
    expect(dateSpan(['2026-11-21', '2026-10-19', 'n/a', '2026-11-14'])).toEqual({ from: '2026-10-19', to: '2026-11-21' });
    expect(dateSpan([])).toBeNull();
  });

  it('never shows a version date that the label already states', () => {
    expect(versionFields('v1.0.1', '2026-05-28')).toMatchObject({ head: 'v1.0.1', rest: '', showDate: true });
    expect(versionFields('RFC 9421 and RFC 9530 (both published 2024-02-14)', '2024-02-14')).toMatchObject({
      head: 'RFC 9421 and RFC 9530',
      rest: 'both published 2024-02-14',
      showDate: false,
    });
    expect(versionFields('x402 v2.0; ERC-8004 Draft (text of 2026-01-25)', '2026-01-25').showDate).toBe(false);
    expect(versionFields('ERC-7715 Draft, last changed 2026-01-16', '2026-01-16').showDate).toBe(false);
  });
});
