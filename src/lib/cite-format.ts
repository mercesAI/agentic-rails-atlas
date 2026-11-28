/**
 * Visible text of a citation marker: source numbers sorted, runs of three or more collapsed into a
 * hyphen range, and at most `maxParts` parts followed by "+N" for the numbers not shown.
 * [16..30] reads "16-30"; [11, 34, 35, 36, 38, 39, 40, 41] reads "11, 34-36, 38-41".
 * The marker keeps the full list for screen readers; the drawer lists every source.
 */
export function citeLabel(numbers: readonly number[], maxParts = 3): string {
  const ns = [...new Set(numbers)].filter((n) => Number.isFinite(n)).sort((a, b) => a - b);
  if (ns.length === 0) return '';
  const runs: number[][] = [];
  for (const n of ns) {
    const last = runs[runs.length - 1];
    if (last && n === last[last.length - 1]! + 1) last.push(n);
    else runs.push([n]);
  }
  const parts: { text: string; size: number }[] = [];
  for (const r of runs) {
    if (r.length >= 3) parts.push({ text: `${r[0]}-${r[r.length - 1]}`, size: r.length });
    else for (const n of r) parts.push({ text: String(n), size: 1 });
  }
  if (parts.length <= maxParts) return parts.map((p) => p.text).join(', ');
  const shown = parts.slice(0, maxParts);
  const hidden = parts.slice(maxParts).reduce((sum, p) => sum + p.size, 0);
  return `${shown.map((p) => p.text).join(', ')}, +${hidden}`;
}
