import { describe, expect, it } from 'vitest';
import { DIAGRAM_GROUPS, diagramGroup, groupDiagrams, type GroupableDiagram } from '@/components/protocol/lib/diagram-groups';

const d = (id: string, kind: GroupableDiagram['kind'], type?: string): GroupableDiagram => ({
  id,
  kind,
  meta: type ? ({ type } as GroupableDiagram['meta']) : null,
});

describe('diagram groups of section C', () => {
  it('reads the group from the figure kind, its diagram type and failure ids', () => {
    expect(diagramGroup(d('x402-context', 'diagram', 'context'))).toBe('structure');
    expect(diagramGroup(d('x402-data-model', 'diagram', 'data-model'))).toBe('structure');
    expect(diagramGroup(d('x402-v1-v2-headers', 'diagram', 'comparison'))).toBe('structure');
    expect(diagramGroup(d('x402-payment-flows', 'diagram', 'flowchart'))).toBe('alternative');
    expect(diagramGroup(d('ucp-ap2-lock', 'diagram', 'state'))).toBe('alternative');
    expect(diagramGroup(d('x402-upfront-lightning', 'flow'))).toBe('alternative');
    expect(diagramGroup(d('mastercard-agent-pay-vi-mandate-state', 'state'))).toBe('alternative');
    expect(diagramGroup(d('x402-failure-wrong-payto', 'flow'))).toBe('failure');
    expect(diagramGroup(d('some-retry', 'diagram', 'failure-sequence'))).toBe('failure');
    expect(diagramGroup(d('x402-composition', 'diagram', 'composition'))).toBe('composition');
    expect(diagramGroup(d('x402-attack-surface', 'diagram', 'architecture'))).toBe('composition');
    expect(diagramGroup(d('erc-8004-trust-boundaries', 'diagram', 'architecture'))).toBe('composition');
    expect(diagramGroup(d('ucp-missing', 'missing'))).toBeNull();
  });

  it('keeps the fixed group order and the authored order inside a group, drops empty groups', () => {
    const list = [
      d('a-failure-one', 'flow'),
      d('a-context', 'diagram', 'context'),
      d('a-composition', 'diagram', 'composition'),
      d('a-data-model', 'diagram', 'data-model'),
      d('a-failure-two', 'flow'),
      d('a-gone', 'missing'),
    ];
    const { groups, rest } = groupDiagrams(list);
    expect(groups.map((g) => g.id)).toEqual(['structure', 'failure', 'composition']);
    expect(groups[0]?.items.map((x) => x.id)).toEqual(['a-context', 'a-data-model']);
    expect(groups[1]?.items.map((x) => x.id)).toEqual(['a-failure-one', 'a-failure-two']);
    expect(groups.map((g) => g.title)).toEqual(['Structure and data', 'Failure flows', 'Composition and security']);
    expect(rest.map((x) => x.id)).toEqual(['a-gone']);
    expect(DIAGRAM_GROUPS.map((g) => g.title)).toEqual(['Structure and data', 'Alternative flows', 'Failure flows', 'Composition and security']);
  });
});
