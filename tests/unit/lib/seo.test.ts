import { describe, expect, it } from 'vitest';
import { MAX_DESCRIPTION, MAX_TITLE, composeDescription, documentTitle } from '@/lib/seo';
import { SITE_NAME } from '@/lib/constants';

describe('documentTitle', () => {
  it('adds the site name when the result fits in 60 characters', () => {
    expect(documentTitle('x402')).toBe(`x402 | ${SITE_NAME}`);
    expect(documentTitle('Stripe MPP (Machine Payments Protocol)')).toBe(`Stripe MPP (Machine Payments Protocol) | ${SITE_NAME}`);
  });

  it('keeps the title alone when the site name would not fit', () => {
    const title = 'A Mastercard Virtual Card Token in an existing checkout form';
    expect(documentTitle(title)).toBe(title);
  });

  it('uses the short title, with the site name when that fits, for a title over the limit', () => {
    const title = 'ERC-7715 wallet execution permissions and ERC-7710 delegation';
    expect(documentTitle(title, 'ERC-7715 and ERC-7710')).toBe(`ERC-7715 and ERC-7710 | ${SITE_NAME}`);
    expect(documentTitle(title, 'ERC-7715 permissions and ERC-7710 delegation')).toBe('ERC-7715 permissions and ERC-7710 delegation');
  });

  it('returns the shortest form unchanged when nothing fits, so the checks can report it', () => {
    const long = 'W3C Verifiable Credentials 2.0, DIDs, SD-JWT VC, OpenID4VP and the Digital Credentials API';
    expect(documentTitle(long)).toBe(long);
    expect(documentTitle(long).length).toBeGreaterThan(MAX_TITLE);
  });
});

describe('composeDescription', () => {
  it('adds the longest tail that keeps the text within the limit', () => {
    const out = composeDescription('Measurement, economics, formal analysis', ['x'.repeat(200), 'Goals, pains and decisions.']);
    expect(out).toBe('Measurement, economics, formal analysis. Goals, pains and decisions.');
  });

  it('trims the lead alone when no tail fits', () => {
    const lead = 'word '.repeat(50).trim();
    const out = composeDescription(lead, ['More text.']);
    expect(out.length).toBeLessThanOrEqual(MAX_DESCRIPTION + 1);
    expect(out.endsWith('.')).toBe(true);
  });
});
