/**
 * Splits a paragraph after its first sentence, for notes that show one sentence and disclose the rest.
 * A sentence ends at ".", "!" or "?" followed by a space and a capital letter, a digit, a quote or a
 * parenthesis, so version numbers ("v0.2.0 (2026-04-28)") and abbreviations inside a word never split it.
 */
export function splitFirstSentence(text: string): { first: string; rest: string } {
  const t = text.trim();
  const m = /^(.+?[.!?])\s+(?=[A-Z0-9"'(])/.exec(t);
  if (!m) return { first: t, rest: '' };
  return { first: m[1]!.trim(), rest: t.slice(m[0].length).trim() };
}
