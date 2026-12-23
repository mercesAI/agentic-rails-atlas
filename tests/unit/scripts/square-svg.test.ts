import { describe, expect, it } from 'vitest';
import { squareSvg } from '../../../scripts/lib/square-svg.ts';

describe('squareSvg', () => {
  it('takes the corner radius off every rect and leaves circles alone', () => {
    const svg = '<svg><rect x="1" rx="6" ry="6" width="9"></rect><rect class="basic" rx="5" ry="5"/><circle r="4"/><ellipse rx="3" ry="2"/></svg>';
    expect(squareSvg(svg)).toBe('<svg><rect x="1" width="9"></rect><rect class="basic"/><circle r="4"/><ellipse rx="3" ry="2"/></svg>');
  });

  it('drops the drop shadows, by attribute and in the stylesheet', () => {
    const svg =
      '<svg><style>#m .note{fill:#eee;filter:drop-shadow( 1px 2px 2px rgba(185,185,185,1));stroke:#666}</style>' +
      '<rect class="actor" filter="url(#mmd-x-drop-shadow)" x="0"/></svg>';
    expect(squareSvg(svg)).toBe('<svg><style>#m .note{fill:#eee;filter:none;stroke:#666}</style><rect class="actor" x="0"/></svg>');
  });

  it('sets bolder labels at 600', () => {
    expect(squareSvg('<g class="label" style="font-weight: bolder">')).toBe('<g class="label" style="font-weight: 600">');
  });
});
