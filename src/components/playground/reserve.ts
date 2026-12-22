/**
 * Height of each playground's body once its first view has mounted, in rem, measured at the frame widths in
 * RESERVE_AT: `narrow` with the frame one column wide (from a 320 px phone up to the 45rem switch), `wide` with two
 * panes. PlaygroundFrame reserves it before the module loads, as the lazy diagrams reserve their drawn size, so nothing
 * below section O moves when the simulation arrives and a deep link below it lands where it points. Between two
 * measured widths the reserve follows the straight line between their heights (kit.css picks the band by the frame's
 * width, a container query), so a phone narrower or wider than the one measured gets its own height too. Heights are in
 * rem, so the larger root size of big monitors scales them with the text.
 * Measure again after changing a playground's first view (its bench layout or its default run): load the page at the
 * viewport widths listed below, wait for the first run, and read the height of .pg__body divided by the root font size.
 * `firstRun`: the bench runs its simulation once it mounts and shows the result a moment later; the frame keeps the
 * bench hidden until that run is reported (up to a second), so the half-built bench never shows.
 */
export interface Reserve {
  /** Heights (rem) at RESERVE_AT.narrow. */
  narrow: readonly number[];
  /** Heights (rem) at RESERVE_AT.wide. */
  wide: readonly number[];
  firstRun?: boolean;
}

/**
 * Frame widths (rem) of the measurements: section O's frame at viewports of 320, 360, 390, 430, 600, 1024 and 768 px
 * (one column), and 1100, 900, 1280 and 1440 px (two panes; from 1440 px the page column stops growing in rem).
 * kit.css starts a band at each of these widths but the first; a unit test compares the two lists.
 */
export const RESERVE_AT = {
  narrow: [18, 20.5, 22.375, 24.727, 34.5, 41, 44.16],
  wide: [45.75, 51.75, 57, 67],
} as const;

export const RESERVE: Readonly<Record<string, Reserve>> = {
  x402: { narrow: [493.0, 432.2, 404.4, 381.3, 335.2, 323.4, 317.6], wide: [339.7, 309.9, 299.9, 265.6], firstRun: true },
  ucp: { narrow: [213.0, 202.5, 199.1, 190.6, 174.9, 164.1, 158.2], wide: [151.4, 140.6, 139.5, 124.3] },
  ap2: { narrow: [159.5, 149.9, 144.5, 135.5, 122.3, 115.5, 111.4], wide: [88.2, 84.2, 80.1, 73.4] },
  'erc-8004': { narrow: [130.0, 125.4, 122.7, 120.0, 111.8, 107.4, 104.8], wide: [95.7, 91.6, 90.2, 88.1], firstRun: true },
  'mastercard-agent-pay': { narrow: [95.3, 85.1, 82.6, 78.0, 62.5, 55.9, 55.9], wide: [64.8, 63.9, 63.4, 63.4] },
  'openai-acp': { narrow: [172.0, 160.7, 152.5, 142.2, 111.7, 103.8, 100.0], wide: [79.1, 70.9, 68.2, 60.2] },
  'stripe-mpp': { narrow: [209.2, 200.4, 189.6, 185.7, 159.7, 156.1, 152.0], wide: [127.6, 117.9, 112.3, 108.4] },
  'visa-tap': { narrow: [280.1, 256.6, 241.9, 233.9, 199.3, 189.2, 186.5], wide: [173.5, 161.6, 151.0, 141.8] },
};

/** The CSS custom properties kit.css reads: one straight line per band (--pg-rn0.. one column, --pg-rw0.. two panes). */
export function reserveVars(r: Reserve): Record<string, string> {
  const round = (v: number) => Math.round(v * 1000) / 1000;
  const piece = (at: readonly number[], h: readonly number[], i: number): string => {
    const j = Math.min(i + 1, at.length - 1);
    const hi = h[i] ?? 0;
    const slope = j === i ? 0 : ((h[j] ?? hi) - hi) / ((at[j] ?? 0) - (at[i] ?? 0));
    return slope === 0 ? `${hi}rem` : `calc(${hi}rem + ${round(slope)} * (100cqw - ${at[i]}rem))`;
  };
  const vars: Record<string, string> = {};
  // One column: a band per pair of measured widths; the last line runs on to the two-pane switch.
  for (let i = 0; i < RESERVE_AT.narrow.length - 1; i++) vars[`--pg-rn${i}`] = piece(RESERVE_AT.narrow, r.narrow, i);
  // Two panes: a band per pair, and the last height holds from the widest measured frame on.
  for (let i = 0; i < RESERVE_AT.wide.length; i++) vars[`--pg-rw${i}`] = piece(RESERVE_AT.wide, r.wide, i);
  return vars;
}
