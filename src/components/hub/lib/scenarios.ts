/**
 * Scenario summaries computed from a flow (pure, unit tested): the step strip of the scenario cards and pages, one
 * segment per step in the owning protocol's family, with the step count of each owning protocol.
 */
export interface StripStep {
  n: number;
  protocol?: string;
  family?: string;
}

export interface StepStrip {
  /** The flow's steps in order. */
  steps: StripStep[];
  /** Protocols that own steps, in order of their first step, with how many steps each owns. */
  owners: { slug: string; count: number }[];
  /** Steps that no protocol owns ("not protocol-specific"). */
  unowned: number;
}

export function stepStrip(
  steps: readonly { n: number; protocol?: string | null }[],
  familyOf: (slug: string) => string | undefined,
): StepStrip {
  const ordered = [...steps].sort((a, b) => a.n - b.n);
  const counts = new Map<string, number>();
  let unowned = 0;
  const out = ordered.map((s) => {
    if (!s.protocol) {
      unowned += 1;
      return { n: s.n };
    }
    counts.set(s.protocol, (counts.get(s.protocol) ?? 0) + 1);
    return { n: s.n, protocol: s.protocol, family: familyOf(s.protocol) };
  });
  return { steps: out, owners: [...counts.entries()].map(([slug, count]) => ({ slug, count })), unowned };
}
