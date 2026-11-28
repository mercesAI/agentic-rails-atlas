import { describe, expect, it } from 'vitest';
import { markFirstSpecBlock, polishBodyHtml, specBlockCount } from '../../../src/components/protocol/lib/body-html';

describe('polishBodyHtml', () => {
  it('turns dates in running text into time elements', () => {
    expect(polishBodyHtml('<p>Since 2026-11-19 an AWS seller can quote.</p>')).toBe(
      '<p>Since <time datetime="2026-11-19">2026-11-19</time> an AWS seller can quote.</p>',
    );
  });

  it('leaves attributes, code blocks and existing time elements alone', () => {
    const html = '<a href="#d-2026-01-02" data-x="2026-01-02">x</a><pre><code>date: 2026-01-02</code></pre><time datetime="2026-01-02">2026-01-02</time>';
    expect(polishBodyHtml(html)).toBe(html);
  });

  it('does not match longer numbers or date-like identifiers', () => {
    expect(polishBodyHtml('<p>id 12026-01-02 and 2026-01-02-3</p>')).toBe('<p>id 12026-01-02 and 2026-01-02-3</p>');
  });

  it('adds break opportunities inside long identifiers in inline code only', () => {
    expect(polishBodyHtml('<p>Returns <code>invalid_exact_evm_recipient_mismatch</code> on a bad payTo.</p>')).toBe(
      '<p>Returns <code>invalid_<wbr>exact_<wbr>evm_<wbr>recipient_<wbr>mismatch</code> on a bad payTo.</p>',
    );
    expect(polishBodyHtml('<p>invalid_exact_evm_recipient_mismatch</p>')).toBe('<p>invalid_exact_evm_recipient_mismatch</p>');
    expect(polishBodyHtml('<p><code>x402Version</code></p>')).toBe('<p><code>x402Version</code></p>');
    expect(polishBodyHtml('<p><code>TransferWithAuthorization(address,uint256)</code></p>')).toBe(
      '<p><code>Transfer<wbr>With<wbr>Authorization(<wbr>address,<wbr>uint256)</code></p>',
    );
  });

  it('leaves field names in table header cells whole', () => {
    const html = '<table><tbody><tr><th scope="row"><code>authorization.validBefore</code></th><td><code>payment.instruments.credential</code></td></tr></tbody></table>';
    expect(polishBodyHtml(html)).toBe(
      '<table><tbody><tr><th scope="row"><code>authorization.validBefore</code></th><td><code>payment.<wbr>instruments.<wbr>credential</code></td></tr></tbody></table>',
    );
  });

  it('lets a long hexadecimal address in running text wrap between groups of eight digits', () => {
    expect(polishBodyHtml('<p>at 0x8004A169FB4a3325136EB29fA0ceB6D2e539a432.</p>')).toBe(
      '<p>at 0x8004A169<wbr>FB4a3325<wbr>136EB29f<wbr>A0ceB6D2<wbr>e539a432.</p>',
    );
  });

  it('keeps a date inside inline code on one line', () => {
    expect(polishBodyHtml('<p><code>2026-08-25</code></p>')).toBe('<p><code><span class="keep-id">2026-08-25</span></code></p>');
  });

  it('keeps every text character and tag', () => {
    const html = '<div class="mode-block" data-modes="spec"><p>a &amp; b, 2025-12-09.</p><p><code>specs/schemes/exact/scheme_exact_evm.md</code></p></div>';
    const strip = (s: string) => s.replace(/<[^>]*>/g, '');
    expect(strip(polishBodyHtml(html))).toBe(strip(html));
  });
});

describe('markFirstSpecBlock', () => {
  it('gives only the first spec-only block the id', () => {
    const html = '<div class="mode-block" data-modes="eli5"></div><div class="mode-block" data-modes="spec"></div><div class="mode-block" data-modes="spec"></div>';
    const out = markFirstSpecBlock(html, 'b-spec-first');
    expect(out.match(/id="b-spec-first"/g)).toHaveLength(1);
    expect(out.indexOf('id="b-spec-first"')).toBeGreaterThan(out.indexOf('data-modes="eli5"'));
    expect(markFirstSpecBlock('<p>none</p>', 'b-spec-first')).toBe('<p>none</p>');
  });
});

describe('specBlockCount', () => {
  it('counts only blocks that Spec-deep alone shows', () => {
    expect(specBlockCount('<Mode spec>\na\n</Mode>\n<Mode eli5>b</Mode>\n<Mode spec practitioner>c</Mode>\n<Mode spec >d</Mode>')).toBe(2);
    expect(specBlockCount('no blocks')).toBe(0);
  });
});
