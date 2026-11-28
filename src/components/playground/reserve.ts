/**
 * Height of each playground's body once its first view has mounted, in CSS pixels: `narrow` measured with the frame
 * one column wide (a 390 px phone), `wide` with two panes (1440 px). PlaygroundFrame reserves it before the module
 * loads, as the lazy diagrams reserve their drawn size, so nothing below section O moves when the simulation
 * arrives. Measure again after changing a playground's first view (the bench layout or its default run).
 */
export const RESERVE: Readonly<Record<string, { narrow: number; wide: number }>> = {
  x402: { narrow: 1200, wide: 2000 },
  ucp: { narrow: 1200, wide: 1200 },
  ap2: { narrow: 1200, wide: 1200 },
  'erc-8004': { narrow: 1200, wide: 1200 },
  'mastercard-agent-pay': { narrow: 1200, wide: 1000 },
  'openai-acp': { narrow: 1200, wide: 1200 },
  'stripe-mpp': { narrow: 1200, wide: 1200 },
  'visa-tap': { narrow: 1200, wide: 1200 },
};
