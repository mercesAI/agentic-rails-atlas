import { describe, expect, it } from 'vitest';
import { markWidePaths } from '../../../../src/lib/build/wide-paths';

const marked = (html: string) => [...markWidePaths(html).html.matchAll(/<([a-z-]+)([^>]*)\sdata-wide-path/g)].map((m) => m[1]);

describe('markWidePaths', () => {
  it('marks every element between a section and a wide block, and nothing else', () => {
    const html =
      '<main><section class="psec" data-section id="b-x"><p>Text</p>' +
      '<div class="prose"><p>More</p><div class="mode-block"><div class="table-wrap"><table><tr><td><div>cell</div></td></tr></table></div></div></div>' +
      '<div class="other"><p>No wide block here</p></div></section></main>';
    const r = markWidePaths(html);
    expect(marked(html)).toEqual(['div', 'div']);
    expect(r.html).toContain('<div class="prose" data-wide-path>');
    expect(r.html).toContain('<div class="mode-block" data-wide-path>');
    expect(r.html).toContain('<div class="other">');
    expect(r.html).not.toContain('<section class="psec" data-section id="b-x" data-wide-path');
    expect([r.marked, r.blocks]).toEqual([2, 1]);
    // Nothing but the marks changes.
    expect(r.html.replaceAll(' data-wide-path', '')).toBe(html);
  });

  it('knows every wide block, including the data-wide hook, and skips blocks inside a wide block', () => {
    const blocks: [string, string][] = [
      ['<div data-wide>', '</div>'],
      ['<figure class="diagram-figure x">', '</figure>'],
      ['<div class="fp">', '</div>'],
      ['<div class="sm">', '</div>'],
      ['<div class="pg">', '</div>'],
    ];
    for (const [open, close] of blocks) {
      const html = `<section class="psec"><astro-island uid="1">${open}<div><div class="table-wrap"></div></div>${close}</astro-island></section>`;
      expect(marked(html)).toEqual(['astro-island']);
    }
  });

  it('leaves wide blocks outside sections alone and does not mark a wrapper twice', () => {
    expect(markWidePaths('<div class="wrap"><div class="table-wrap"></div></div>').marked).toBe(0);
    const twice = '<section class="psec"><div class="w"><div class="table-wrap"></div><figure class="diagram-figure"></figure></div></section>';
    expect(markWidePaths(twice).marked).toBe(1);
    expect(markWidePaths(markWidePaths(twice).html).marked).toBe(0);
  });

  it('reads tags only: comments, scripts, void and self-closing elements and quoted > do not confuse it', () => {
    const html =
      '<section class="psec"><!-- <div class="table-wrap"> --><script>if (a < b && c > d) { x = "<div class=\'table-wrap\'>"; }</script>' +
      '<div class="a" title="x > y"><img src="a.png"><br><svg viewBox="0 0 1 1"><path d="M0 0" /><title>T</title></svg>' +
      '<details class="d" open><summary>S</summary><div class="table-wrap"></div></details></div></section>';
    const r = markWidePaths(html);
    expect(r.marked).toBe(2);
    expect(r.html).toContain('<div class="a" title="x > y" data-wide-path>');
    expect(r.html).toContain('<details class="d" open data-wide-path>');
    expect(r.html).toContain('<path d="M0 0" />');
  });

  it('closes elements by name, so an unclosed inline element does not shift the path', () => {
    const html = '<section class="psec"><div class="a"><span>open</div><div class="b"><div class="table-wrap"></div></div></section>';
    expect(marked(html)).toEqual(['div']);
    expect(markWidePaths(html).html).toContain('<div class="b" data-wide-path>');
  });
});
