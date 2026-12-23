/**
 * check-due.ts (`pnpm verify:due`). Lists dated forward-looking statements in the site text whose date has passed
 * ("scheduled for mainnet on 2026-12-08" read after 2026-12-08), so a refresh round never leaves a plan reading as
 * a plan after its day. The schedule is read from the text itself, so there is no second copy to keep in step.
 *
 *   pnpm verify:due [--strict] [--upcoming DAYS]
 *
 * Scans src/content/ (MDX prose without tags, and every string of the JSON files except source and publication
 * records). Past-due statements are warnings; --strict makes them fail (exit 1), for refresh rounds. --upcoming
 * (default 45) also lists the statements dated in the next DAYS days: the dates the next round should re-check.
 * A sentence that only looks like a plan (a hearing that was set for a date and took place) goes in
 * scripts/verify/due-ignore.json with the reason.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { type DueIgnore, type DueStatement, dueStatements, isIgnored, jsonStrings, stripTags } from '../lib/due.ts';
import { ROOT, isMain, parseArgs, readJson, rel, today, walkFiles } from '../lib/io.ts';

export interface DueHit extends DueStatement {
  file: string;
}

/** Files whose strings are statements (not source or publication records). */
export function contentFiles(root: string): string[] {
  return walkFiles(join(root, 'src', 'content'), (p) => {
    if (!/\.(mdx|json)$/.test(p)) return false;
    const r = rel(root, p);
    return !r.startsWith('src/content/sources/') && !r.startsWith('src/content/publications/') && !r.endsWith('sources.json');
  });
}

export function scan(root: string, day: string): DueHit[] {
  const hits: DueHit[] = [];
  for (const path of contentFiles(root)) {
    const file = rel(root, path);
    const raw = readFileSync(path, 'utf8');
    let chunks: string[];
    if (path.endsWith('.mdx')) chunks = [stripTags(raw)];
    else {
      try {
        chunks = jsonStrings(JSON.parse(raw));
      } catch {
        continue;
      }
    }
    for (const chunk of chunks) for (const s of dueStatements(chunk, day)) hits.push({ ...s, file });
  }
  return hits;
}

function addDays(day: string, n: number): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export function checkDue(argv: string[] = []): number {
  const { flags, values } = parseArgs(argv);
  const day = today();
  const upcomingDays = Number(values.get('upcoming') ?? 45);
  const ignore = readJson<{ ignore: DueIgnore[] }>(join(ROOT, 'scripts', 'verify', 'due-ignore.json'))?.ignore ?? [];
  const hits = scan(ROOT, day);
  const past = hits.filter((h) => h.past && !isIgnored(h.file, h.sentence, ignore));
  const horizon = addDays(day, upcomingDays);
  const upcoming = hits.filter((h) => h.date >= day && h.date <= horizon).sort((a, b) => a.date.localeCompare(b.date));
  const usedIgnores = ignore.filter((i) => hits.some((h) => h.file === i.file && h.sentence.includes(i.contains)));
  for (const h of past) console.warn(`past due ${h.date} (${h.marker}) ${h.file}: ${h.sentence.slice(0, 220)}`);
  if (upcoming.length) {
    console.log(`\ndue in the next ${upcomingDays} days:`);
    for (const h of upcoming) console.log(`  ${h.date} ${h.file}: ${h.sentence.slice(0, 160)}`);
  }
  for (const i of ignore.filter((x) => !usedIgnores.includes(x))) console.warn(`unused ignore entry (the sentence changed or is gone): ${i.file}: ${i.contains}`);
  console.log(`\nverify-due: ${past.length} past-due statements, ${upcoming.length} due by ${horizon}, ${hits.length} dated plans scanned, ${usedIgnores.length} ignored`);
  return flags.has('strict') && past.length ? 1 : 0;
}

if (isMain(import.meta.url)) process.exit(checkDue(process.argv.slice(2)));
