/**
 * Finds dated forward-looking statements ("scheduled for 2026-12-08", "deadline about 2026-12-09", "indicative
 * plenary 2026-12-14") in site text, for `pnpm verify:due` (scripts/verify/check-due.ts). A statement whose date has
 * passed is past due: the event has happened, slipped or been dropped, and the text should now say which. Pure: no
 * file access, so the rules are unit tested on sentences.
 */

/**
 * Words that put a date in the future. "target" is matched in lower case only, so the retailer Target never counts,
 * and only as "target date" or "targeted for" ("the draft targets revision 2025-11-25" names a version, not a plan).
 */
const MARKERS: RegExp[] = [
  /\bscheduled\b/gi,
  /\bplanned\b/gi,
  /\bplans? (?:to|for)\b/gi,
  /\btarget dates?\b/g,
  /\btargeted (?:for|at)\b/g,
  /\bexpected (?:on|in|by|around)\b/gi,
  /\bdue (?:on|by|in)\b/gi,
  /\bdeadline\b/gi,
  /\bindicative(?:ly)?\b/gi,
  /\bslated\b/gi,
  /\bset for\b/gi,
  /\bupcoming\b/gi,
  /\bwill (?:take effect|apply|launch|go live|ship|activate|open|close|end|meet|be held|take place|start|begin)\b/gi,
  /\bcomments? (?:close|closes|are due|period ends)\b/gi,
];

const DATE = /\b(20\d\d-\d\d-\d\d)\b/g;
/** Dates that say when something was read or announced: the day a plan was stated, never the plan's own date. */
const AS_OF = /\b(?:as of|as read|as at|announced(?: on)?)\s+(20\d\d-\d\d-\d\d)\b/gi;
/** How far after a marker a date may sit and still belong to it. */
const REACH = 60;

export interface DueStatement {
  /** The scheduled date the marker points at. */
  date: string;
  /** The marker as written ("scheduled", "deadline", ...). */
  marker: string;
  /** The sentence, trimmed, for the report and for ignore entries. */
  sentence: string;
  /** True when the date is before today and no as-of date in the sentence is on or after it. */
  past: boolean;
}

/** Splits text into sentences, also at line breaks, so list items and front matter lines stand alone. */
export function sentences(text: string): string[] {
  return text
    .split(/\n+/)
    .flatMap((line) => line.split(/(?<=[.;])\s+(?=[A-Z(])/))
    .map((s) => s.trim())
    .filter(Boolean);
}

/** Removes JSX and HTML tags (citations, components) so they do not split or pad sentences. */
export function stripTags(mdx: string): string {
  return mdx.replace(/<[^>]*>/g, '');
}

export function dueStatements(text: string, today: string): DueStatement[] {
  const out: DueStatement[] = [];
  for (const sentence of sentences(text)) {
    const asOf = [...sentence.matchAll(AS_OF)].map((m) => m[1] ?? '');
    const found: DueStatement[] = [];
    const seen = new Set<string>();
    for (const re of MARKERS) {
      re.lastIndex = 0;
      for (const m of sentence.matchAll(re)) {
        const end = (m.index ?? 0) + m[0].length;
        const reach = sentence.slice(end, end + REACH);
        for (const d of reach.matchAll(DATE)) {
          const date = d[1] ?? '';
          // A date the sentence reads "as of" or "announced" is when the plan was stated, not the plan.
          if (asOf.includes(date) || seen.has(date)) continue;
          seen.add(date);
          found.push({ date, marker: m[0], sentence, past: date < today && !asOf.some((a) => a >= date) });
        }
      }
    }
    // A sentence that also names a later date, one that is not itself a plan ("scheduled for 2026-12-08; marked
    // live since 2026-12-14", "indicatively 2026-12-14; approved on 2026-12-15"), speaks from after the plan's day.
    const plans = new Set(found.map((f) => f.date));
    const facts = [...sentence.matchAll(DATE)].map((d) => d[1] ?? '').filter((d) => !plans.has(d) && d <= today);
    for (const f of found) out.push(f.past && facts.some((d) => d > f.date) ? { ...f, past: false } : f);
  }
  return out;
}

/**
 * Every string inside a JSON value except identifiers, URLs and bare date fields, which carry no statements. A dated
 * record (an object with a YYYY-MM-DD `date` and a `title` or `text`: a timeline event, a recent change) speaks as of its own
 * date, so a plan it reports stays true of that day; it is left out, as is a claim with an as-of date. A plan that
 * came true gets a new event or claim instead.
 */
export function jsonStrings(value: unknown, key = ''): string[] {
  if (typeof value === 'string') return ['id', 'url', 'sources', 'claimIds', 'accessed', 'published', 'date', 'asOf'].includes(key) ? [] : [value];
  if (Array.isArray(value)) return value.flatMap((v) => jsonStrings(v, key));
  if (value && typeof value === 'object') {
    const o = value as Record<string, unknown>;
    const dated = (v: unknown): boolean => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);
    if (dated(o.date) && (typeof o.title === 'string' || typeof o.text === 'string')) return [];
    // A claim with an as-of date is dated evidence in the same way; the prose that cites it is checked on its own.
    if (dated(o.asOf) && typeof o.text === 'string' && typeof o.id === 'string' && o.id.startsWith('clm-')) return [];
    return Object.entries(o).flatMap(([k, v]) => jsonStrings(v, k));
  }
  return [];
}

export interface DueIgnore {
  file: string;
  /** A substring of the sentence. */
  contains: string;
  reason: string;
}

export function isIgnored(file: string, sentence: string, ignore: DueIgnore[]): boolean {
  return ignore.some((i) => i.file === file && sentence.includes(i.contains));
}
