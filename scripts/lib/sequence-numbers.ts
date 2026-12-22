/**
 * sequence-numbers.ts. Sizes the step numbers of a Mermaid sequence diagram (autonumber) for the label floor: they
 * become 16 px text in the diagram's own face, like every other label, so a figure shown at three quarters of its size
 * still prints them at 12 px. Mermaid sets each number in 12 px sans-serif over a circle marker sized for that, with a
 * baseline for that size too; this rewrites the markup it returned:
 *
 * - every number is 16 px at weight 600 in the face the diagram's text inherits;
 * - a number of one digit keeps the circle (r 6 in marker units, 12 px on the page: the marker scales with the 2 px
 *   stroke Mermaid's CSS gives every line), which holds a 16 px digit with room to spare;
 * - a longer number gets a pill of the same height, wider by the extra digits, from a marker of its own. The shape
 *   grows only sideways, along the message line it sits on, so it never reaches the message text above the line or a
 *   note under it (both sit 12 px from the line);
 * - every number's baseline sits so that its digits are centered on the line.
 *
 * Pure string work on the SVG text, run on the light and the dark render alike before they are folded into one file.
 * A diagram with step numbers in a form this does not recognize is an error, so a Mermaid update cannot slip past it.
 */

/** Font size and weight of the step numbers. */
export const NUMBER_FONT_PX = 16;
const NUMBER_WEIGHT = 600;
/**
 * Half the height of a lining figure in the diagram face, in em (Instrument Sans: figures 0.72 em tall, the cap
 * height): the baseline sits this far below the line, so the digits are centered on it.
 */
const FIGURE_HALF_EM = 0.36;
/**
 * Width of a figure in em: Instrument Sans figures are proportional, and the widest at 600 (0) is 0.677 em, so 0.68
 * holds any number. Then the room the pill keeps at each end, in px.
 */
const FIGURE_EM = 0.68;
const PILL_PAD_PX = 5.5;
/** The marker draws at twice its own units (the 2 px stroke of the line it is set on). */
const MARKER_SCALE = 2;

const NUMBER_RE =
  /<line x1="([-\d.]+)" y1="([-\d.]+)" x2="[-\d.]+" y2="[-\d.]+" stroke-width="0" marker-start="url\(#([^)"]+)-sequencenumber\)"><\/line><text x="([-\d.]+)" y="[-\d.]+"([^>]*) class="sequenceNumber">([^<]+)<\/text>/g;
const MARKER_RE = /<marker id="([^"]+)-sequencenumber" refX="15" refY="15" markerWidth="60" markerHeight="40" orient="auto"><circle cx="15" cy="15" r="6"><\/circle><\/marker>/;

function round(v: number): number {
  return Math.round(v * 100) / 100;
}

/** The marker for a number of `digits` figures (two or more): a pill of the circle's height, centered like it. */
function pillMarker(prefix: string, digits: number): string {
  const width = (digits * FIGURE_EM * NUMBER_FONT_PX + 2 * PILL_PAD_PX) / MARKER_SCALE;
  const height = 12;
  return (
    `<marker id="${prefix}-n${digits}-sequencenumber" refX="15" refY="15" markerWidth="60" markerHeight="40" orient="auto">` +
    `<rect x="${round(15 - width / 2)}" y="${15 - height / 2}" width="${round(width)}" height="${height}" rx="${height / 2}" ry="${height / 2}"></rect></marker>`
  );
}

export function sizeSequenceNumbers(svg: string): string {
  if (!svg.includes('class="sequenceNumber"')) return svg;
  const marker = MARKER_RE.exec(svg);
  if (!marker) throw new Error('step numbers without the circle marker this script knows; check scripts/lib/sequence-numbers.ts against the Mermaid version');
  const prefix = marker[1]!;
  const lengths = new Set<number>();
  let count = 0;
  const out = svg.replace(NUMBER_RE, (_m, x1: string, y1: string, ref: string, tx: string, attrs: string, label: string) => {
    count++;
    const digits = label.trim().length;
    // A second pass finds the pills of the first: the marker's own name is the part before them.
    const base = ref.replace(/-n\d+$/, '');
    const target = digits > 1 ? `${base}-n${digits}` : base;
    if (digits > 1) lengths.add(digits);
    const y = round(Number(y1) + FIGURE_HALF_EM * NUMBER_FONT_PX);
    // Mermaid's own font attributes go: the number inherits the diagram's face and takes the label size.
    const rest = attrs.replace(/\sfont-(?:family|size|weight)="[^"]*"/g, '');
    return (
      `<line x1="${x1}" y1="${y1}" x2="${x1}" y2="${y1}" stroke-width="0" marker-start="url(#${target}-sequencenumber)"></line>` +
      `<text x="${tx}" y="${y}" font-size="${NUMBER_FONT_PX}px" font-weight="${NUMBER_WEIGHT}"${rest} class="sequenceNumber">${label}</text>`
    );
  });
  const expected = (svg.match(/class="sequenceNumber"/g) ?? []).length;
  if (count !== expected) throw new Error(`found ${expected} step numbers but rewrote ${count}; check scripts/lib/sequence-numbers.ts against the Mermaid version`);
  const pills = [...lengths]
    .sort((a, b) => a - b)
    .filter((d) => !out.includes(`<marker id="${prefix}-n${d}-sequencenumber"`))
    .map((d) => pillMarker(prefix, d))
    .join('');
  return out.replace(marker[0], `${marker[0]}${pills}`);
}
