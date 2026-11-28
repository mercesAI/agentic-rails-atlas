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

/**
 * Compact text for a list of source numbers, for a data attribute: sorted, unique, every run of two or more
 * written "a-b", parts separated by spaces. [1, 2, 3, 5, 8, 9] reads "1-3 5 8-9". parseNumberRuns reverses it.
 */
export function numberRuns(numbers: readonly number[]): string {
  const ns = [...new Set(numbers)].filter((n) => Number.isInteger(n) && n > 0).sort((a, b) => a - b);
  const parts: string[] = [];
  for (let i = 0; i < ns.length; ) {
    let j = i;
    while (j + 1 < ns.length && ns[j + 1] === ns[j]! + 1) j += 1;
    parts.push(j > i ? `${ns[i]}-${ns[j]}` : String(ns[i]));
    i = j + 1;
  }
  return parts.join(' ');
}

/** The numbers of a numberRuns text, in order; malformed parts are skipped. */
export function parseNumberRuns(text: string): number[] {
  const out: number[] = [];
  for (const part of text.trim().split(/\s+/)) {
    const m = /^(\d+)(?:-(\d+))?$/.exec(part);
    if (!m) continue;
    const a = Number(m[1]);
    const b = m[2] ? Number(m[2]) : a;
    for (let n = a; n <= b && out.length < 100_000; n++) out.push(n);
  }
  return out;
}
