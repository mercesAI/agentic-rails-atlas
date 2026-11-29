import { describe, expect, it } from 'vitest';
import type { CompareCell } from '../../../src/lib/schemas';
import {
  diffProtocols,
  diffSummary,
  filterDimensions,
  groupOf,
  groupRows,
  groupsFor,
  indexCells,
  protocolsWithCells,
} from '../../../src/components/crosscut/lib/compare';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import DiffTable from '../../../src/components/crosscut/DiffTable';
import { buildProtocolInfos } from '../../../src/components/crosscut/lib/protocols';
import { CiteMarker } from '../../../src/components/crosscut/parts';

const dims: { id: string; label: string }[] = [
  { id: 'primary-job', label: 'Primary job' },
  { id: 'transports', label: 'Transports' },
  { id: 'who-pays', label: 'Who pays (short)' },
  { id: 'brand-new', label: 'Brand new dimension' },
];
const cell = (protocol: CompareCell['protocol'], dimension: string, value: string): CompareCell => ({
  protocol,
  dimension,
  value,
  sources: ['src-a'],
  confidence: 'verified',
});
const cells = [
  cell('x402', 'primary-job', 'HTTP 402 payments'),
  cell('ap2', 'primary-job', 'Mandates for agent payments'),
  cell('x402', 'transports', 'HTTP, MCP, A2A'),
  cell('ap2', 'transports', 'http,  MCP, A2A'),
  cell('x402', 'who-pays', 'Payer pays gas'),
];
const idx = indexCells(cells);

describe('compare grouping', () => {
  it('maps known dimensions and falls back to Other', () => {
    expect(groupOf(dims[0]!).id).toBe('overview');
    expect(groupOf(dims[2]!).id).toBe('economics');
    expect(groupOf(dims[3]!).id).toBe('other');
    expect(groupOf({ id: 'x', label: 'X', group: 'mechanics' }).id).toBe('mechanics');
  });
  it('lists groups in display order', () => {
    expect(groupsFor(dims).map((g) => g.id)).toEqual(['overview', 'mechanics', 'economics', 'other']);
  });
});

describe('compare filtering', () => {
  const all = new Set(['x402', 'ap2']);
  it('filters by group', () => {
    const out = filterDimensions(dims, idx, { groups: new Set(['mechanics']), protocols: all, query: '' });
    expect(out.map((d) => d.id)).toEqual(['transports']);
  });
  it('searches labels and visible cell values', () => {
    expect(filterDimensions(dims, idx, { groups: new Set(), protocols: all, query: 'mandates' }).map((d) => d.id)).toEqual([
      'primary-job',
    ]);
    expect(filterDimensions(dims, idx, { groups: new Set(), protocols: new Set(['x402']), query: 'mandates' })).toEqual([]);
    expect(filterDimensions(dims, idx, { groups: new Set(), protocols: all, query: 'WHO PAYS' }).map((d) => d.id)).toEqual([
      'who-pays',
    ]);
  });
});

describe('pick two diff', () => {
  it('marks same, different and missing', () => {
    const rows = diffProtocols(dims, idx, 'x402', 'ap2');
    expect(rows.map((r) => r.status)).toEqual(['different', 'same', 'missing', 'missing']);
    expect(diffSummary(rows)).toEqual({ same: 1, different: 1, missing: 2 });
  });
  it('knows which protocols have cells', () => {
    expect([...protocolsWithCells(cells)].sort()).toEqual(['ap2', 'x402']);
  });
  it('splits the rows by group in display order, leaving out empty groups', () => {
    const groups = groupRows(diffProtocols(dims, idx, 'x402', 'ap2'));
    expect(groups.map((g) => [g.id, g.rows.map((r) => r.dimension.id)])).toEqual([
      ['overview', ['primary-job']],
      ['mechanics', ['transports']],
      ['economics', ['who-pays']],
      ['other', ['brand-new']],
    ]);
  });
  it('folds each group under its heading, the first open, with ids that links can open', () => {
    const infos = buildProtocolInfos([]);
    const [a, b] = [infos.find((p) => p.slug === 'x402')!, infos.find((p) => p.slug === 'ap2')!];
    const html = renderToStaticMarkup(createElement(DiffTable, { a, b, dimensions: dims, cells, numbers: {}, tableId: 't' }));
    const folds = [...html.matchAll(/<details id="diff-fold-([a-z-]+)"[^>]*>/g)];
    expect(folds.map((m) => m[1])).toEqual(['overview', 'mechanics', 'economics', 'other']);
    expect(folds.map((m) => / open=""/.test(m[0]))).toEqual([true, false, false, false]);
    expect(html).toContain('<h3 id="diff-g-mechanics" class="cc-diff-group__h" data-opens="diff-fold-mechanics">');
    expect(html).toContain('id="diff-transports"');
    expect(html).toContain('data-print-open=""');
    // The details start folded with the script only: the static markup says "auto".
    expect(html).toMatch(/^<div id="t" class="cc-diff-groups" data-details="auto">/);
  });
});

describe('protocol infos and cite labels', () => {
  it('fills all eight with fallbacks', () => {
    const infos = buildProtocolInfos([]);
    expect(infos).toHaveLength(8);
    expect(infos.every((p) => !p.hasPage)).toBe(true);
    expect(infos[1]?.short).toBe('x402');
  });
  it('sorts and de-duplicates footer numbers, and collapses long runs as the site markers do', () => {
    const marker = (sources: string[], numbers: Record<string, number>) => renderToStaticMarkup(createElement(CiteMarker, { sources, numbers }));
    expect(marker(['src-b', 'src-a', 'src-b'], { 'src-a': 3, 'src-b': 1 })).toContain('[1, 3]');
    expect(marker(['src-b', 'src-a'], { 'src-a': 3, 'src-b': 1 })).toContain('href="#src-1"');
    expect(marker(['src-z'], {})).toContain('[?]');
    const many = Object.fromEntries([1, 4, 7, 9, 12].map((n) => [`src-${n}`, n]));
    const html = marker(Object.keys(many), many);
    expect(html).toContain('[1, 4, 7, +2]');
    expect(html).toContain('Sources 1, 4, 7, 9, 12');
  });
});
