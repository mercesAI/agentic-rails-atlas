/**
 * Height of each playground's body once its first view has mounted, in CSS pixels: `narrow` measured with the frame
 * one column wide (a 390 px phone), `wide` with two panes (1440 px). PlaygroundFrame reserves it before the module
 * loads, as the lazy diagrams reserve their drawn size, so nothing below section O moves when the simulation
 * arrives and a deep link below it lands where it points. Measure again after changing a playground's first view
 * (its bench layout or its default run): mount it, wait for the first run, read the height of .pg__body.
 * `firstRun`: the bench runs its simulation once it mounts and shows the result a moment later; the frame keeps the
 * bench hidden until that run is reported (up to a second), so the half-built bench never shows.
 */
export const RESERVE: Readonly<Record<string, { narrow: number; wide: number; firstRun?: boolean }>> = {
  x402: { narrow: 6420, wide: 4220, firstRun: true },
  ucp: { narrow: 3160, wide: 1690 },
  ap2: { narrow: 2310, wide: 1150 },
  'erc-8004': { narrow: 1970, wide: 1410, firstRun: true },
  'mastercard-agent-pay': { narrow: 1300, wide: 1020 },
  'openai-acp': { narrow: 2360, wide: 960 },
  'stripe-mpp': { narrow: 3010, wide: 1760 },
  'visa-tap': { narrow: 3910, wide: 2250 },
};
