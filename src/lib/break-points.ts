/**
 * Break opportunities inside long identifiers. A path, a dotted name or a snake_case field that is longer than a
 * phone column has no place to wrap, so it widens the page, and overflow-wrap would split it inside a part. These
 * helpers mark the places between its parts instead, at the strongest separator the identifier has: slashes, then
 * dots, then colons, then underscores (a part that is still very long splits at the next kind). A break goes after
 * a separator that another part follows, never inside the separators a word starts with, and only in words of
 * BREAK_MIN characters or more; ordinary words, short names, versions and sentence punctuation stay as they are. In
 * identifiers (not link text), a long run with no separator breaks between its camelCase words (CAMEL_MIN).
 * Used by ui/ExternalLink.astro (paths in link text), ui/Breakable.astro, ui/TextWithCode.astro and
 * ui/BreakableCode.astro.
 */

/** Words shorter than this never get a break opportunity: they fit a 320 px column on their own line. */
export const BREAK_MIN = 16;
/** A part at least this long splits again at the next, weaker kind of separator. */
const PART_MAX = 24;
/**
 * An identifier (or a part of one) of letters only, with no separator left, that is at least this long breaks between
 * the words of its camelCase instead ("transferWith" over "Authorization"), so it never falls back to a split inside a
 * word.
 */
export const CAMEL_MIN = 20;
/**
 * A camelCase break never leaves a part of fewer letters than this: "onBefore|Payment|Creation", not "on|Before", since
 * a two-letter part alone at the end of a line reads as a word of the sentence.
 */
const CAMEL_PART = 3;

/** Link text: paths only. */
export const PATH_SEPARATORS: ReadonlySet<string> = new Set(['/']);
/** Identifiers: paths, dotted names, colon-separated ids and snake_case fields. */
export const ID_SEPARATORS: ReadonlySet<string> = new Set(['/', '.', ':', '_']);
/** Strongest first. */
const STRENGTH = ['/', '.', ':', '_'];

/** A part of an identifier starts here: a letter, a digit or an opening bracket, brace or sigil. */
const PART_START = /[\p{L}\p{N}{([<@~$*]/u;

/** Offsets in `word` after which a break opportunity goes (none for a short word). */
function cutPoints(word: string, separators: ReadonlySet<string>, min: number): number[] {
  if (word.length < min) return [];
  // Never inside the separators a word starts with ("/." of "/.well-known"): only after its first letter or digit.
  const first = word.search(/[\p{L}\p{N}]/u);
  if (first < 0) return [];
  const kinds = STRENGTH.filter((s) => separators.has(s));
  // camelCase breaks are for identifiers only (the full separator set), never for link text.
  const camel = separators.has('_');
  const cuts: number[] = [];
  const split = (from: number, to: number, level: number): void => {
    for (let k = level; k < kinds.length; k++) {
      const local: number[] = [];
      for (let i = Math.max(from, first + 1); i < to - 1; i++) {
        if (word[i] === kinds[k] && PART_START.test(word[i + 1]!)) local.push(i + 1);
      }
      if (local.length === 0) continue;
      let start = from;
      for (const end of [...local, to]) {
        if (end - start >= PART_MAX) split(start, end, k + 1);
        start = end;
      }
      cuts.push(...local);
      return;
    }
    // No separator left in this stretch: a long camelCase run of letters breaks before each capital that follows a
    // lowercase letter. Only letters, apart from punctuation around them ("(authorizationState):"): a hex address or
    // a hash has no words to break between (pages box those).
    if (!camel) return;
    const run = /^(\P{L}*)(\p{L}+)\P{L}*$/u.exec(word.slice(from, to));
    if (!run || (run[2] ?? '').length < CAMEL_MIN) return;
    const lo = from + (run[1] ?? '').length;
    const hi = lo + (run[2] ?? '').length;
    let prev = lo;
    for (let i = lo + 1; i < hi - 1; i++) {
      if (!/\p{Lu}/u.test(word[i]!) || !/\p{Ll}/u.test(word[i - 1]!)) continue;
      if (i - prev < CAMEL_PART || hi - i < CAMEL_PART) continue;
      cuts.push(i);
      prev = i;
    }
  };
  split(0, word.length, 0);
  return cuts.sort((a, b) => a - b);
}

/** A stretch of plain text, or a long identifier split into its parts. */
export type Run = { text: string } | { parts: string[] };

/** Splits `text` into plain runs and long identifiers; joining every run and part gives `text` back unchanged. */
export function identifierRuns(text: string, separators: ReadonlySet<string> = ID_SEPARATORS, min = BREAK_MIN): Run[] {
  const runs: Run[] = [];
  let last = 0;
  for (const m of text.matchAll(/\S+/g)) {
    const word = m[0];
    const cuts = cutPoints(word, separators, min);
    if (cuts.length === 0) continue;
    if (m.index > last) runs.push({ text: text.slice(last, m.index) });
    const parts: string[] = [];
    let start = 0;
    for (const cut of cuts) {
      parts.push(word.slice(start, cut));
      start = cut;
    }
    parts.push(word.slice(start));
    runs.push({ parts });
    last = m.index + word.length;
  }
  if (last < text.length || runs.length === 0) runs.push({ text: text.slice(last) });
  return runs;
}

/** The pieces of `text` with a break opportunity between consecutive pieces; joined, they give `text` back. */
export function breakParts(text: string, separators: ReadonlySet<string> = ID_SEPARATORS, min = BREAK_MIN): string[] {
  const pieces: string[] = [];
  let open = '';
  for (const run of identifierRuns(text, separators, min)) {
    if ('text' in run) {
      open += run.text;
      continue;
    }
    const [head = '', ...rest] = run.parts;
    pieces.push(open + head);
    open = rest.pop() ?? '';
    pieces.push(...rest);
  }
  pieces.push(open);
  return pieces;
}

/**
 * breakParts, plus a break after the opening bracket of a long call written in a sentence
 * (`validationRequest(validatorAddress, ...)`): eight or more characters before the bracket and four or more after
 * it, inside one word. The call is split first, so each side still gets its own breaks (`transferWith`
 * `Authorization(`). Used for the step, caption and alternative text of the diagrams, the players and the playgrounds.
 */
export function breakText(text: string, separators: ReadonlySet<string> = ID_SEPARATORS, min = BREAK_MIN): string[] {
  return text.split(/(?<=\S{8}\()(?=\S{4})/).flatMap((piece) => breakParts(piece, separators, min));
}

/**
 * The same break opportunities in an HTML fragment (rendered slot content): <wbr> goes into the text between tags,
 * never into a tag or an attribute, and entities hold none of the separators, so they stay whole.
 */
export function breakHtml(html: string, separators: ReadonlySet<string> = ID_SEPARATORS, min = BREAK_MIN): string {
  return html
    .split(/(<[^>]*>)/)
    .map((chunk) => (chunk.startsWith('<') ? chunk : breakParts(chunk, separators, min).join('<wbr>')))
    .join('');
}
