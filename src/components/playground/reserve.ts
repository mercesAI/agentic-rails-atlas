/**
 * Height of each playground's body once its first view has mounted, in CSS pixels: `narrow` measured with the frame
 * one column wide (a 390 px phone), `wide` with two panes (1440 px). PlaygroundFrame reserves it before the module
 * loads, as the lazy diagrams reserve their drawn size, so nothing below section O moves when the simulation
 * arrives and a deep link below it lands where it points. Measure again after changing a playground's first view
 * (its bench layout or its default run): mount it, wait for the first run, read the height of .pg__body.
 */
export const RESERVE: Readonly<Record<string, { narrow: number; wide: number }>> = {
  x402: { narrow: 6300, wide: 4160 },
  ucp: { narrow: 3060, wide: 1590 },
  ap2: { narrow: 2240, wide: 1140 },
  'erc-8004': { narrow: 1970, wide: 1400 },
  'mastercard-agent-pay': { narrow: 1300, wide: 1010 },
  'openai-acp': { narrow: 2370, wide: 970 },
  'stripe-mpp': { narrow: 2950, wide: 1750 },
  'visa-tap': { narrow: 3900, wide: 2270 },
};
