import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { NUMBER_FONT_PX, sizeSequenceNumbers } from '../../../scripts/lib/sequence-numbers';

// The markup Mermaid returns for a sequence diagram with autonumber: one circle marker, and per message a
// zero-length line that carries it, then the number in 12 px sans-serif 4 px under the line.
const MARKER =
  '<defs><marker id="mmd-demo-sequencenumber" refX="15" refY="15" markerWidth="60" markerHeight="40" orient="auto"><circle cx="15" cy="15" r="6"></circle></marker></defs>';
const step = (n: number, x: number, y: number) =>
  `<line x1="${x}" y1="${y}" x2="${x}" y2="${y}" stroke-width="0" marker-start="url(#mmd-demo-sequencenumber)"></line>` +
  `<text x="${x}" y="${y + 4}" font-family="sans-serif" font-size="12px" text-anchor="middle" class="sequenceNumber">${n}</text>`;
const svg = (...steps: string[]) => `<svg id="mmd-demo" viewBox="0 0 400 300"><style>#mmd-demo .sequenceNumber{fill:#fff;}</style>${MARKER}${steps.join('')}</svg>`;

describe('sizeSequenceNumbers', () => {
  it('sets every number at the label size, in the face the diagram inherits, centered on its line', () => {
    const out = sizeSequenceNumbers(svg(step(1, 90, 128), step(2, 497, 180)));
    expect(out).not.toContain('font-family="sans-serif"');
    expect(out).not.toContain('font-size="12px"');
    expect(out.match(new RegExp(`font-size="${NUMBER_FONT_PX}px" font-weight="600"`, 'g'))).toHaveLength(2);
    // Half a figure's height (0.36 em of 16 px) under the line: the digits are centered on it.
    expect(out).toContain('<text x="90" y="133.76"');
    expect(out).toContain('<text x="497" y="185.76"');
    expect(out).toContain('text-anchor="middle" class="sequenceNumber">1</text>');
  });

  it('keeps the circle for one digit and gives longer numbers a pill of the same height from a marker of their own', () => {
    const out = sizeSequenceNumbers(svg(step(9, 90, 100), step(10, 90, 150), step(11, 300, 200), step(100, 300, 250)));
    expect(out).toContain('<circle cx="15" cy="15" r="6"></circle>');
    expect(out).toContain('marker-start="url(#mmd-demo-sequencenumber)"></line><text x="90" y="105.76"');
    // Two digits: 2 x 0.68 em of 16 px plus 5.5 px at each end (32.76 px), in marker units (half of the page's pixels),
    // and the circle's 24 px height.
    expect(out).toContain('<marker id="mmd-demo-n2-sequencenumber" refX="15" refY="15" markerWidth="60" markerHeight="40" orient="auto"><rect x="6.81" y="9" width="16.38" height="12" rx="6" ry="6"></rect></marker>');
    expect(out).toContain('<marker id="mmd-demo-n3-sequencenumber"');
    expect(out.match(/url\(#mmd-demo-n2-sequencenumber\)/g)).toHaveLength(2);
    expect(out.match(/url\(#mmd-demo-n3-sequencenumber\)/g)).toHaveLength(1);
    // The pills' ids end like the circle's, so Mermaid's [id$="-sequencenumber"] rule fills them too.
    expect([...out.matchAll(/<marker id="([^"]+)"/g)].every((m) => m[1]!.endsWith('-sequencenumber'))).toBe(true);
  });

  it('leaves a drawing without step numbers alone and is stable when run twice', () => {
    const plain = '<svg id="mmd-x"><text class="messageText">Hello</text></svg>';
    expect(sizeSequenceNumbers(plain)).toBe(plain);
    const once = sizeSequenceNumbers(svg(step(1, 90, 128), step(12, 90, 170)));
    expect(sizeSequenceNumbers(once)).toBe(once);
  });

  it('fails loudly on step numbers in a form it does not know, so a Mermaid update cannot slip past it', () => {
    expect(() => sizeSequenceNumbers('<svg><text x="1" y="2" class="sequenceNumber">1</text></svg>')).toThrow(/circle marker/);
    const changed = svg(step(1, 90, 128)).replace('stroke-width="0" ', '');
    expect(() => sizeSequenceNumbers(changed)).toThrow(/rewrote 0/);
  });

  it('every committed sequence diagram with step numbers carries the label-size numbers', () => {
    const index = JSON.parse(readFileSync(join(process.cwd(), 'src/generated/diagrams/index.json'), 'utf8')) as { diagrams: Record<string, { svg?: string; light?: string }> };
    let numbered = 0;
    for (const entry of Object.values(index.diagrams)) {
      const file = entry.svg ?? entry.light;
      if (!file) continue;
      const text = readFileSync(join(process.cwd(), 'src/generated/diagrams', file), 'utf8');
      if (!text.includes('class="sequenceNumber"')) continue;
      numbered++;
      expect(text, file).not.toContain('font-size="12px" text-anchor="middle" class="sequenceNumber"');
      expect(text, file).toContain(`font-size="${NUMBER_FONT_PX}px" font-weight="600"`);
    }
    expect(numbered).toBeGreaterThan(0);
  });
});
