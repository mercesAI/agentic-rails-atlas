import { describe, expect, it } from 'vitest';
import { BREAK_MIN, PATH_SEPARATORS, breakHtml, breakParts, breakText, identifierRuns } from '@/lib/break-points';

describe('breakParts', () => {
  it('breaks a long path at its slashes and a dotted name at its dots, and joins back to the same text', () => {
    const text = 'Merchant-Signature verification on /agentic_checkout/webhooks/order_events';
    const parts = breakParts(text);
    expect(parts.join('')).toBe(text);
    expect(parts).toEqual(['Merchant-Signature verification on /agentic_checkout/', 'webhooks/', 'order_events']);
    expect(breakParts('payment_data.instrument.credential.token')).toEqual(['payment_data.', 'instrument.', 'credential.', 'token']);
    expect(breakParts('document.modelContext.executeTool()')).toEqual(['document.', 'modelContext.', 'executeTool()']);
  });

  it('falls back to a weaker separator only for a name without a stronger one, or a part that is still very long', () => {
    expect(breakParts('checkout_session_identifier')).toEqual(['checkout_', 'session_', 'identifier']);
    expect(breakParts('/very_long_directory_name_here/file')).toEqual(['/very_', 'long_', 'directory_', 'name_', 'here/', 'file']);
  });

  it('leaves short words, sentence punctuation and the separators a word starts with alone', () => {
    expect(breakParts('Use x402.org, e.g. v2.32.0 or @x402/core.')).toEqual(['Use x402.org, e.g. v2.32.0 or @x402/core.']);
    expect(breakParts('(personalagentprotocol.org)')).toEqual(['(personalagentprotocol.', 'org)']);
    expect(breakParts('/.well-known/http-message-signatures-directory')).toEqual(['/.well-known/', 'http-message-signatures-directory']);
    expect('abc.def.ghi.jk'.length).toBeLessThan(BREAK_MIN);
    expect(breakParts('abc.def.ghi.jk')).toEqual(['abc.def.ghi.jk']);
  });

  it('breaks a long camelCase identifier between its words, and leaves short ones and link text alone', () => {
    expect(breakParts('the transferWithAuthorization call')).toEqual(['the transfer', 'With', 'Authorization call']);
    expect(breakParts('agenticPaymentContainer')).toEqual(['agentic', 'Payment', 'Container']);
    expect(breakParts('maxTimeoutSeconds')).toEqual(['maxTimeoutSeconds']);
    expect(breakParts('see transferWithAuthorization', PATH_SEPARATORS)).toEqual(['see transferWithAuthorization']);
    // A hex address has digits between its letters: no words to break between.
    expect(breakParts('0x547289319C3e6aedB179C0b8e8aF0B5ACd062603')).toEqual(['0x547289319C3e6aedB179C0b8e8aF0B5ACd062603']);
    // Punctuation around the run does not stop it, a digit inside it does.
    expect(breakParts('(transferWithAuthorization):')).toEqual(['(transfer', 'With', 'Authorization):']);
    expect(breakParts('x402VersionNumberOfTheThing')).toEqual(['x402VersionNumberOfTheThing']);
  });

  it('never leaves a camelCase part of fewer than three letters, at either end of the run', () => {
    // The hook names of a control point, beside a bracket and a comma.
    expect(breakParts('(onPaymentRequired, onBeforePaymentCreation)')).toEqual(['(onPaymentRequired, onBefore', 'Payment', 'Creation)']);
    expect(breakParts('isValidSignatureForTheAgentRequest')).toEqual(['isValid', 'Signature', 'For', 'The', 'Agent', 'Request']);
    expect(breakParts('transferWithAuthorizationOk')).toEqual(['transfer', 'With', 'AuthorizationOk']);
    for (const parts of [breakParts('onBeforePaymentCreation'), breakParts('isValidSignatureForTheAgentRequest')]) {
      for (const part of parts) expect(part.replace(/\P{L}/gu, '').length).toBeGreaterThanOrEqual(3);
    }
  });

  it('keeps a URL scheme whole and breaks only paths in link text', () => {
    expect(breakParts('https://mcp.visa.com/.well-known/jwks', PATH_SEPARATORS)).toEqual(['https://', 'mcp.visa.com/.well-known/', 'jwks']);
    expect(breakParts('modelcontextprotocol/modelcontextprotocol releases', PATH_SEPARATORS)).toEqual(['modelcontextprotocol/', 'modelcontextprotocol releases']);
  });
});

describe('identifierRuns', () => {
  it('separates plain text from long identifiers and keeps every character', () => {
    const text = 'Add UCP dev.ucp.common.payment.ap2_mandate to /.well-known/ucp if you sell';
    const runs = identifierRuns(text);
    expect(runs).toEqual([
      { text: 'Add UCP ' },
      { parts: ['dev.', 'ucp.', 'common.', 'payment.', 'ap2_mandate'] },
      { text: ' to ' },
      { parts: ['/.well-known/', 'ucp'] },
      { text: ' if you sell' },
    ]);
    expect(runs.map((r) => ('text' in r ? r.text : r.parts.join(''))).join('')).toBe(text);
    expect(identifierRuns('plain words only')).toEqual([{ text: 'plain words only' }]);
  });
});

describe('breakHtml', () => {
  it('puts <wbr> into text only, never into a tag, an attribute or an entity', () => {
    const html = 'see <a href="https://example.com/a/b/c/d/e/f">owner/repository-with-a-long-name</a> &amp; more/than/sixteen/chars';
    expect(breakHtml(html, PATH_SEPARATORS)).toBe(
      'see <a href="https://example.com/a/b/c/d/e/f">owner/<wbr>repository-with-a-long-name</a> &amp; more/<wbr>than/<wbr>sixteen/<wbr>chars',
    );
  });
});

describe('breakText', () => {
  it('adds a break after the bracket of a long call, and otherwise gives what breakParts gives', () => {
    const text = 'calls validationRequest(validatorAddress, agentId, requestURI)';
    const parts = breakText(text);
    expect(parts.join('')).toBe(text);
    expect(parts).toEqual(['calls validationRequest(', 'validatorAddress, agentId, requestURI)']);
    // Each side of the call keeps its own breaks.
    expect(breakText('transferWithAuthorization(payerAddress, to)')).toEqual(['transfer', 'With', 'Authorization(', 'payerAddress, to)']);
    expect(breakText('dev.ucp.common.payment.authentication')).toEqual(breakParts('dev.ucp.common.payment.authentication'));
    expect(breakText('authorizationState(from, nonce)')).toEqual(['authorizationState(', 'from, nonce)']);
    // Short calls and brackets that open a phrase stay as they are.
    expect(breakText('read(slot) and (see the spec)')).toEqual(['read(slot) and (see the spec)']);
  });
});
