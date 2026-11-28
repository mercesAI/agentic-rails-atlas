import { describe, expect, it } from 'vitest';
import { PERSONA_MONOGRAMS, personaMonogram } from '../../../src/components/protocol/labels';
import { PERSONA_IDS } from '../../../src/lib/schemas';

describe('persona monograms', () => {
  it('every persona has its own two-letter monogram', () => {
    const monos = PERSONA_IDS.map((id) => personaMonogram(id));
    expect(monos.every((m) => /^[A-Z]{2}$/.test(m))).toBe(true);
    expect(new Set(monos).size).toBe(PERSONA_IDS.length);
    expect(Object.keys(PERSONA_MONOGRAMS).sort()).toEqual([...PERSONA_IDS].sort());
  });

  it('falls back to the first letters of an unknown id', () => {
    expect(personaMonogram('zz-top')).toBe('ZZ');
  });
});
