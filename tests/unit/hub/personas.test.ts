import { describe, expect, it } from 'vitest';
import {
  levelsIn,
  personaMonogram,
  relevance,
  relevanceScore,
  roleSteps,
  PERSONA_MONOGRAMS,
  RELEVANCE_LABELS,
  type PersonasLike,
} from '../../../src/components/hub/lib/personas';
import { PERSONA_IDS } from '../../../src/lib/schemas';

const file: PersonasLike = {
  personas: [{ persona: 'agent-dev' }],
  responsibilities: {
    columns: ['agent-dev', 'psp', 'consumer', 'issuer'],
    rows: [
      { step: 'Sign', marks: { 'agent-dev': 'owns', psp: '', consumer: 'relies-on' } },
      { step: 'Settle', marks: { psp: 'implements', consumer: 'observes' } },
    ],
  },
};

describe('persona relevance', () => {
  it('maps main personas, active marks and passive marks to levels', () => {
    expect(relevance('agent-dev', file)).toBe('high');
    expect(relevance('psp', file)).toBe('medium');
    expect(relevance('consumer', file)).toBe('low');
    expect(relevance('issuer', file)).toBe('none');
    expect(relevance('issuer', null)).toBe('unknown');
  });

  it('lists the steps where a persona has a mark', () => {
    expect(roleSteps('consumer', file)).toEqual([
      { step: 'Sign', mark: 'relies-on' },
      { step: 'Settle', mark: 'observes' },
    ]);
    expect(roleSteps('psp', null)).toEqual([]);
  });

  it('scores and labels every level in text', () => {
    expect(relevanceScore(['high', 'medium', 'low', 'none', 'unknown'])).toBe(6);
    for (const label of Object.values(RELEVANCE_LABELS)) expect(label.length).toBeGreaterThan(0);
  });

  it('lists only the levels the rows contain, strongest first', () => {
    expect(levelsIn([['none', 'high'], ['high', 'none']])).toEqual(['high', 'none']);
    expect(levelsIn([['unknown', 'low'], ['medium']])).toEqual(['medium', 'low', 'unknown']);
    expect(levelsIn([])).toEqual([]);
  });
});

describe('persona monograms', () => {
  it('gives every persona its own two-letter monogram', () => {
    const marks = PERSONA_IDS.map((id) => personaMonogram(id));
    for (const m of marks) expect(m).toMatch(/^[A-Z]{2}$/);
    expect(new Set(marks).size).toBe(PERSONA_IDS.length);
    expect(Object.keys(PERSONA_MONOGRAMS).sort()).toEqual([...PERSONA_IDS].sort());
  });

  it('falls back to the initials of the name for an unknown id', () => {
    expect(personaMonogram('new-persona', 'Treasury operations lead')).toBe('TO');
    expect(personaMonogram('x', 'Regulator')).toBe('RE');
  });
});
