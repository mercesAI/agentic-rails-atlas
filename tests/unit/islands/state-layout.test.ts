import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { StateMachine } from '../../../src/lib/schemas';
import { computeLayers, explorerLayouts, layoutStateMachine, separateLabels, type LaidOutEdge } from '../../../src/components/protocol/lib/state-layout';

const machine = StateMachine.parse(
  JSON.parse(readFileSync(new URL('../../fixtures/states/tricky-state.json', import.meta.url), 'utf8')),
);

describe('state machine layered layout', () => {
  it('assigns layers by distance from the initial state', () => {
    const layers = computeLayers(machine);
    expect(layers.get('not-ready')).toBe(0);
    expect(layers.get('ready')).toBe(1);
    expect(layers.get('canceled')).toBe(1);
    expect(layers.get('completed')).toBe(2);
  });

  it('places unreachable states after the deepest layer', () => {
    const layers = computeLayers({
      states: [{ id: 'a', label: 'a', initial: true }, { id: 'b', label: 'b' }, { id: 'orphan', label: 'o' }],
      transitions: [{ from: 'a', to: 'b', trigger: 't' }],
    });
    expect(layers.get('orphan')).toBe(2);
  });

  it('lays out nodes without overlap and classifies edges', () => {
    const l = layoutStateMachine({
      ...machine,
      transitions: [...machine.transitions, { from: 'ready', to: 'not-ready', trigger: 'edit' }, { from: 'ready', to: 'ready', trigger: 'update' }],
    });
    const seen = new Set(l.nodes.map((n) => `${n.x},${n.y}`));
    expect(seen.size).toBe(l.nodes.length);
    expect(l.edges.map((e) => e.kind)).toEqual(['forward', 'forward', 'same-layer', 'forward', 'back', 'self']);
    for (const e of l.edges) expect(e.path).toMatch(/^M /);
    expect(l.width).toBeGreaterThan(0);
    expect(l.height).toBeGreaterThan(0);
  });

  it('keeps every edge and label inside the canvas, including same-layer bulges in the last layer', () => {
    const l = layoutStateMachine({
      states: [{ id: 'a', label: 'a', initial: true }, { id: 'b', label: 'b' }, { id: 'c', label: 'c' }],
      transitions: [{ from: 'a', to: 'b', trigger: 't' }, { from: 'a', to: 'c', trigger: 't' }, { from: 'b', to: 'c', trigger: 'bulge' }, { from: 'c', to: 'b', trigger: 'bulge back' }],
    });
    const sameLayer = l.edges.filter((e) => e.kind === 'same-layer');
    expect(sameLayer.length).toBe(2);
    for (const e of l.edges) {
      const xs = [...e.path.matchAll(/(-?[\d.]+) (-?[\d.]+)/g)].map((m) => Number(m[1]));
      for (const x of xs) expect(x).toBeLessThanOrEqual(l.width);
      expect(e.labelX + 9).toBeLessThanOrEqual(l.width);
      expect(e.labelY).toBeLessThanOrEqual(l.height);
    }
  });
});


describe('top-to-bottom layout', () => {
  const long = {
    states: [
      { id: 'a', label: 'a', initial: true },
      { id: 'b', label: 'b' },
      { id: 'c', label: 'c' },
      { id: 'd', label: 'd' },
      { id: 'e', label: 'e', terminal: true },
    ],
    transitions: [
      { from: 'a', to: 'b', trigger: 't' },
      { from: 'b', to: 'c', trigger: 't' },
      { from: 'c', to: 'd', trigger: 't' },
      { from: 'd', to: 'e', trigger: 't' },
      { from: 'd', to: 'b', trigger: 'retry' },
      { from: 'c', to: 'c', trigger: 'poll' },
    ],
  };

  it('keeps left to right as the default', () => {
    expect(layoutStateMachine(machine).direction).toBe('LR');
  });

  it('puts the layers in rows from the top, without overlap, and every edge and number inside the canvas', () => {
    const l = layoutStateMachine(long, { direction: 'TB' });
    expect(l.direction).toBe('TB');
    const y = (id: string) => l.nodes.find((n) => n.id === id)?.y ?? -1;
    expect(y('a')).toBeLessThan(y('b'));
    expect(y('d')).toBeLessThan(y('e'));
    expect(new Set(l.nodes.map((n) => `${n.x},${n.y}`)).size).toBe(l.nodes.length);
    expect(l.edges.map((e) => e.kind)).toEqual(['forward', 'forward', 'forward', 'forward', 'back', 'self']);
    for (const e of l.edges) {
      expect(e.path).toMatch(/^M /);
      const xs = [...e.path.matchAll(/(-?[\d.]+) (-?[\d.]+)/g)].map((m) => Number(m[1]));
      for (const x of xs) expect(x).toBeLessThanOrEqual(l.width);
      expect(e.labelX + 9).toBeLessThanOrEqual(l.width);
      expect(e.labelY + 9).toBeLessThanOrEqual(l.height);
    }
  });

  it('is offered only when it is narrower than left to right', () => {
    expect(explorerLayouts(long).tb?.direction).toBe('TB');
    expect(explorerLayouts(long).tb!.width).toBeLessThan(explorerLayouts(long).lr.width);
    // One layer of five states side by side: top to bottom would be wider.
    const flat = { states: long.states.map((s, i) => ({ ...s, initial: i === 0 })), transitions: long.states.slice(1).map((s) => ({ from: 'a', to: s.id, trigger: 't' })) };
    expect(explorerLayouts(flat).tb).toBeNull();
  });

  it('moves numbers that would overlap until both show', () => {
    const edge = (index: number): LaidOutEdge => ({ index, from: 'a', to: 'b', kind: 'forward', path: 'M 0 0', labelX: 50, labelY: 50 });
    const edges = [edge(0), edge(1), edge(2)];
    separateLabels(edges, () => 'x');
    const xs = edges.map((e) => e.labelX);
    expect(new Set(xs).size).toBe(3);
    for (let i = 1; i < xs.length; i++) expect(Math.abs((xs[i] ?? 0) - (xs[i - 1] ?? 0))).toBeGreaterThanOrEqual(18);
  });
});
