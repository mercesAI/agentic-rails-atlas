/**
 * Glossary and section text marks identifiers with backticks ("the `line_items` array"). These helpers split such a
 * string into plain and code pieces, so a page renders the code as <code> instead of showing the backticks. A string
 * with an odd number of backticks is not split: one stray backtick would otherwise turn the rest of the text into code.
 * Used by the glossary page, its tooltips (lib/client/glossary-tooltip.ts) and ui/TextWithCode.astro. Pure, so client
 * scripts can use it.
 */
export interface TextPiece {
  text: string;
  code: boolean;
}

export function splitBackticks(text: string): TextPiece[] {
  const parts = text.split('`');
  if (parts.length % 2 === 0) return [{ text, code: false }];
  return parts.map((p, i) => ({ text: p, code: i % 2 === 1 })).filter((p) => p.text !== '');
}

/** The text without its code marks, for search and for places that cannot render code. */
export function plainOf(text: string): string {
  return splitBackticks(text)
    .map((p) => p.text)
    .join('');
}
