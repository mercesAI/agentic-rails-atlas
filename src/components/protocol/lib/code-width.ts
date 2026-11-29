/**
 * Whether the code cards of section N take the wide column: when a snippet's longest line would not fit the reading
 * measure, every card of the section does (CodeBlocks.astro), and the section head spans the wide column with them
 * (SectionN.astro, Section.astro wideHead).
 */

/** Characters of code that fit the reading measure (46rem minus the padding) in the 14 px mono face. */
export const MEASURE_CHARS = 80;

/** The length of the longest line of the snippets, a tab counted as two characters. */
export function longestLine(snippets: readonly { code: string }[]): number {
  return Math.max(0, ...snippets.flatMap((s) => s.code.split('\n').map((line) => line.replace(/\t/g, '  ').length)));
}

/** True when the code cards take the wide column. */
export function codeIsWide(snippets: readonly { code: string }[]): boolean {
  return longestLine(snippets) > MEASURE_CHARS;
}
