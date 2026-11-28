import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  checkKey,
  countBy,
  groupRules,
  groupThreats,
  identifierSegments,
  isAdvisoryId,
  isIdentifier,
  jurisdictionCounts,
  metricFigure,
  MITIGATION_ORDER,
  mitigationMarks,
  plural,
  severityWord,
  strideGroupId,
  type Rule,
  type Threat,
} from '../../../src/components/protocol/lib/risk';
import { checklistCount, checklistKey, keepKnown } from '../../../src/components/protocol/lib/risk-client';

const threat = (stride: Threat['stride'], mitigatedBySpec: Threat['mitigatedBySpec'], id = `${stride}-${mitigatedBySpec}`): Threat => ({
  id,
  stride,
  title: id,
  description: '',
  preconditions: [],
  impact: '',
  mitigatedBySpec,
  implementerNotes: '',
  sources: ['src-a'],
});
const rule = (topic: Rule['topic'], jurisdiction: Rule['jurisdiction'], text = `${topic} ${jurisdiction}`): Rule => ({
  topic,
  jurisdiction,
  text,
  sources: ['src-a'],
  confidence: 'verified',
});

describe('counts', () => {
  it('counts by key in the given order, with zero for keys that never occur', () => {
    expect(countBy(['b', 'a', 'b'], (x) => x as 'a' | 'b' | 'c', ['c', 'b', 'a'])).toEqual({ c: 0, b: 2, a: 1 });
    expect(Object.keys(countBy([], (x: string) => x as 'a' | 'b', ['b', 'a']))).toEqual(['b', 'a']);
  });
  it('says one or many', () => {
    expect(plural(1, 'threat')).toBe('1 threat');
    expect(plural(4, 'threat')).toBe('4 threats');
    expect(plural(0, 'topic')).toBe('0 topics');
  });
});

describe('threat groups', () => {
  const threats = [threat('T', 'no', 't1'), threat('S', 'partial', 's1'), threat('S', 'yes', 's2'), threat('E', 'no', 'e1'), threat('S', 'no', 's3')];
  it('keeps all six STRIDE categories in order, each with its threats in data order', () => {
    const groups = groupThreats(threats);
    expect(groups.map((g) => g.stride)).toEqual(['S', 'T', 'R', 'I', 'D', 'E']);
    expect(groups[0]!.threats.map((t) => t.id)).toEqual(['s1', 's2', 's3']);
    expect(groups[2]!.threats).toEqual([]);
    expect(groups[0]!.byMitigation).toEqual({ yes: 1, partial: 1, no: 1 });
    expect(groups.reduce((n, g) => n + g.threats.length, 0)).toBe(threats.length);
  });
  it('spells the category out in its anchor', () => {
    expect(strideGroupId('S')).toBe('h-security-spoofing');
    expect(strideGroupId('I')).toBe('h-security-information-disclosure');
    expect(strideGroupId('D')).toBe('h-security-denial-of-service');
    expect(groupThreats(threats)[5]!.id).toBe('h-security-elevation-of-privilege');
  });
  it('orders the dots of a group from mitigated to left open', () => {
    expect(mitigationMarks(groupThreats(threats)[0]!)).toEqual(['yes', 'partial', 'no']);
  });
});

describe('compliance groups', () => {
  it('orders topics by the schema, drops empty ones, and sorts rules by jurisdiction without reordering ties', () => {
    const rows = [rule('aml', 'EU', 'aml eu'), rule('liability', 'card-networks'), rule('liability', 'US', 'first us'), rule('liability', 'US', 'second us'), rule('liability', 'EU')];
    const groups = groupRules(rows);
    expect(groups.map((g) => g.topic)).toEqual(['liability', 'aml']);
    expect(groups[0]!.id).toBe('j-compliance-liability');
    expect(groups[0]!.rules.map((r) => r.text)).toEqual(['first us', 'second us', 'liability EU', 'liability card-networks']);
  });
  it('counts rules per jurisdiction, leaving out jurisdictions with none', () => {
    expect(jurisdictionCounts([rule('aml', 'UK'), rule('aml', 'US'), rule('sca', 'UK')])).toEqual([
      { jurisdiction: 'US', count: 1 },
      { jurisdiction: 'UK', count: 2 },
    ]);
  });
});

describe('metric figures', () => {
  it('formats numbers and keeps the unit apart', () => {
    expect(metricFigure({ value: 2597642, unit: 'downloads' })).toEqual({ value: '2,597,642', numeric: true, unit: 'downloads' });
  });
  it('keeps a text value as written, so a unit already in it is never printed after it again', () => {
    expect(metricFigure({ value: '$15.0M across 109.6M transactions', unit: 'USD and transactions' })).toEqual({
      value: '$15.0M across 109.6M transactions',
      numeric: false,
      unit: 'USD and transactions',
    });
  });
  it('drops the unit n/a', () => {
    expect(metricFigure({ value: 'not published', unit: 'n/a' }).unit).toBeNull();
    expect(metricFigure({ value: 3, unit: ' N/A ' }).unit).toBeNull();
  });
});

describe('advisories', () => {
  it('knows CVE and GitHub advisory ids', () => {
    expect(isAdvisoryId('CVE-2026-34209')).toBe(true);
    expect(isAdvisoryId('CVE-2026-113603')).toBe(true);
    expect(isAdvisoryId('GHSA-8x4m-qw58-3pcx')).toBe(true);
    expect(isAdvisoryId('None found')).toBe(false);
    expect(isAdvisoryId('GHSA-8x4m')).toBe(false);
  });
  it('turns a one-word severity into a badge word and leaves a sentence alone', () => {
    expect(severityWord('High')).toBe('high');
    expect(severityWord('critical')).toBe('critical');
    expect(severityWord('low in the repository, medium in the database')).toBeNull();
    expect(severityWord(undefined)).toBeNull();
  });
});

describe('identifiers inside text', () => {
  it('sets identifier-like tokens as code and leaves words and names alone', () => {
    for (const id of ['/.well-known/ucp', 'https://x402.org/facilitator/supported', '0x8004A169FB4a3325136EB29fA0ceB6D2e539a432', 'payTo', 'tokenURI(agentId)', 'owner()', 'checkout_session_id', 'keys[].kid', 'NewFeedback', '@x402/core', 'tempoxyz/mpp-specs', '8004scan.io', 'dev.ucp.common.payment.ap2_mandate', 'ipfs://']) {
      expect(isIdentifier(id), id).toBe(true);
    }
    for (const word of ['GitHub', 'nonce', 'Agent0', 'ERC-1967', 'v0.2.0', '2.0.0', 'e.g', 'and/or', 'x402scan', 'data', 'tRPC']) {
      expect(isIdentifier(word), word).toBe(false);
    }
  });
  it('keeps punctuation outside the code and joins an HTTP method to its path', () => {
    expect(identifierSegments('GET /supported (for example https://x402.org/facilitator/supported)')).toEqual([
      { text: 'GET /supported', code: true },
      { text: ' (for example ' },
      { text: 'https://x402.org/facilitator/supported', code: true },
      { text: ')' },
    ]);
    expect(identifierSegments('8004scan.io, agentscan.info and more')).toEqual([
      { text: '8004scan.io', code: true },
      { text: ', ' },
      { text: 'agentscan.info', code: true },
      { text: ' and more' },
    ]);
    expect(identifierSegments('The token contract on each chain')).toEqual([{ text: 'The token contract on each chain' }]);
  });
  it('joins neighboring identifiers into one run', () => {
    expect(identifierSegments('x402ExactPermit2Proxy 0x402085c248EeA27D92E8b30b2C58ed07f9E20001, next')).toEqual([
      { text: 'x402ExactPermit2Proxy 0x402085c248EeA27D92E8b30b2C58ed07f9E20001', code: true },
      { text: ', next' },
    ]);
  });
});

describe('checklist keys and state', () => {
  it('derives a stable key from the item text', () => {
    expect(checkKey('Pin the expected payTo per seller and refuse anything else before signing.')).toBe('pin-the-expected-payto-per-seller-and-refuse-any');
    expect(checkKey('  Keep spendControls on!  ')).toBe('keep-spendcontrols-on');
  });
  it('keeps only stored keys that still name an item, once each', () => {
    expect(keepKnown(['a', 'gone', 'a', 3, 'b'], ['a', 'b', 'c'])).toEqual(['a', 'b']);
    expect(keepKnown('a', ['a'])).toEqual([]);
    expect(keepKnown(null, ['a'])).toEqual([]);
  });
  it('names the storage key and the count line', () => {
    expect(checklistKey('x402')).toBe('atlas:checklist:x402');
    expect(checklistCount(3, 8)).toBe('3 of 8 checked');
  });
});

// The real data: every figure the sections show adds up, and the identifier split loses no character.
const PROTOCOLS = join(process.cwd(), 'src', 'content', 'protocols');
const slugs = existsSync(PROTOCOLS) ? readdirSync(PROTOCOLS).filter((d) => existsSync(join(PROTOCOLS, d, 'index.mdx'))) : [];
const read = <T,>(slug: string, file: string): T | null => {
  const p = join(PROTOCOLS, slug, file);
  return existsSync(p) ? (JSON.parse(readFileSync(p, 'utf8')) as T) : null;
};

describe.each(slugs)('data of %s', (slug) => {
  it('groups every threat once, and the mitigation counts add up', () => {
    const security = read<{ threats: Threat[] }>(slug, 'security.json');
    if (!security) return;
    const groups = groupThreats(security.threats);
    expect(groups.reduce((n, g) => n + g.threats.length, 0)).toBe(security.threats.length);
    for (const g of groups) expect(MITIGATION_ORDER.reduce((n, m) => n + g.byMitigation[m], 0)).toBe(g.threats.length);
  });
  it('groups every compliance rule once', () => {
    const compliance = read<{ rows: Rule[] }>(slug, 'compliance.json');
    if (!compliance) return;
    expect(groupRules(compliance.rows).reduce((n, g) => n + g.rules.length, 0)).toBe(compliance.rows.length);
    expect(jurisdictionCounts(compliance.rows).reduce((n, j) => n + j.count, 0)).toBe(compliance.rows.length);
  });
  it('splits observability text into identifiers and words without losing a character', () => {
    const obs = read<{ public: { where: string }[]; indexerCaptures: { from: string; identifiers: string[] }[] }>(slug, 'observability.json');
    if (!obs) return;
    const texts = [...obs.public.map((p) => p.where), ...obs.indexerCaptures.flatMap((c) => [c.from, ...c.identifiers])];
    for (const t of texts) expect(identifierSegments(t).map((s) => s.text).join('')).toBe(t);
  });
});
