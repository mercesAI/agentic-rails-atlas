import { describe, expect, it } from 'vitest';
import { textHtml } from '../../../src/components/protocol/lib/text-html';

const strip = (s: string) => s.replace(/<[^>]*>/g, '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"');

describe('textHtml', () => {
  it('wraps dates in time elements, also next to punctuation', () => {
    expect(textHtml('Released on 2026-11-20, then (2026-11-24).')).toBe(
      'Released on <time datetime="2026-11-20">2026-11-20</time>, then (<time datetime="2026-11-24">2026-11-24</time>).',
    );
  });

  it('breaks long camelCase names between their words and snake_case names after underscores', () => {
    expect(textHtml('wrapFetchWithPaymentFromConfig from @x402/fetch')).toBe('wrap<wbr>Fetch<wbr>With<wbr>Payment<wbr>From<wbr>Config from @x402/fetch');
    expect(textHtml('x402ResourceServer')).toBe('x402<wbr>Resource<wbr>Server');
    expect(textHtml('invalid_exact_evm_payload')).toBe('invalid_<wbr>exact_<wbr>evm_<wbr>payload');
    expect(textHtml('ResourceInfo')).toBe('ResourceInfo');
  });

  it('lets a long hexadecimal value wrap only between groups of eight digits', () => {
    expect(textHtml('owner 0x547289319C3e6aedB179C0b8e8aF0B5ACd062603, then')).toBe(
      'owner 0x54728931<wbr>9C3e6aed<wbr>B179C0b8<wbr>e8aF0B5A<wbr>Cd062603, then',
    );
    expect(textHtml('0x1234')).toBe('0x1234');
  });

  it('keeps short hyphenated ids with a digit whole', () => {
    expect(textHtml('ERC-8004 and draft-01')).toBe('<span class="keep-id">ERC-8004</span> and <span class="keep-id">draft-01</span>');
    expect(textHtml('state-of-the-art')).toBe('state-of-the-art');
  });

  it('escapes HTML and gives the text back without tags', () => {
    const input = 'A <b> & "q" with x402ResourceServer on 2026-01-02; settlement_pending_results_long.';
    expect(textHtml(input)).not.toContain('<b>');
    expect(strip(textHtml(input))).toBe(input);
  });
});
