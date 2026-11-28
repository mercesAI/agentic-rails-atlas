import { describe, expect, it } from 'vitest';
import { splitFirstBlock, wordCount } from '../../../src/components/protocol/lib/html-blocks';

describe('splitFirstBlock', () => {
  it('splits after the first top-level element, nested markup included', () => {
    const html = '<p>One <a href="#x">two <span>three</span></a><br>four.</p>\n<p>Five.</p><ul><li>Six</li></ul>';
    expect(splitFirstBlock(html)).toEqual({ lead: '<p>One <a href="#x">two <span>three</span></a><br>four.</p>', rest: '<p>Five.</p><ul><li>Six</li></ul>' });
  });

  it('keeps everything in the lead when there is one block or no element', () => {
    expect(splitFirstBlock('<p>Only.</p>')).toEqual({ lead: '<p>Only.</p>', rest: '' });
    expect(splitFirstBlock('plain text')).toEqual({ lead: 'plain text', rest: '' });
    expect(splitFirstBlock('<p>never closed')).toEqual({ lead: '<p>never closed', rest: '' });
  });
});

describe('wordCount', () => {
  it('counts the words a reader sees, without citation markers', () => {
    const html = '<p>UCP is AP2&#x27;s home.<sup class="cite"><a href="#src-1"><span class="sr-only">Sources 1, 2</span>[1, 2]</a></sup> It&nbsp;decides <code>dev.ucp</code>.</p>';
    expect(wordCount(html)).toBe(7);
    expect(wordCount('<p>Named <code>dev.<wbr>ucp.<wbr>shopping</code> until v<time datetime="2026-04-08">2026-04-08</time>.</p><p>Next.</p>')).toBe(5);
    expect(wordCount('')).toBe(0);
  });
});
