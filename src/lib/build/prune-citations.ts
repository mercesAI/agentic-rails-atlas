/**
 * Astro integration: after `astro build`, rewrites every page in three steps.
 *
 * 1. Prune. Drops from the page's citation payload (`script#atlas-citations`, read by the drawer and the rail
 *    through lib/citation-data.ts) every claim whose id appears nowhere else in that page. Pages hand
 *    `setPageSources` the full claims map so that any `<Cite>` can resolve a claim to its sources, and Base.astro
 *    serializes the payload before the page body renders, so the payload cannot know which claims the body cites.
 *    The built HTML does know: the drawer resolves only the ids of a clicked `[data-cite]` marker, and markers are
 *    either in the HTML or rendered by islands from props that are in the HTML, so a claim id absent from the rest
 *    of the page can never be asked for. Sources are left alone: their order gives the footer numbers.
 * 2. Move. The pruned payload leaves the HTML for a content-hashed file, dist/data/citations.<hash>.json (pages
 *    with the same payload share one), and the element keeps only `data-src` naming it. The drawer fetches it on
 *    first use; the service worker precaches every file under /data/ and serves them cache-first. A page whose
 *    payload is empty loses the element. Before this step the payload was up to half of a page's HTML.
 * 3. Join markers. The whitespace right before a citation marker (`<sup class="cite"`) becomes one no-break space,
 *    so a marker never starts a line apart from the word it cites (a word joiner does not stop that in Chrome).
 *    Never inside pre, code, script, style, textarea, template or an island's server-rendered markup (hydration
 *    compares that text with what the island renders).
 * JSON data blocks are not executable, so the CSP hashes (csp-hashes.ts) do not cover the element.
 */
import { createHash } from 'node:crypto';
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { AstroIntegration } from 'astro';
import { serializeForScript, type CitationPayload } from '../citations';

const BLOCK_RE = /(<script type="application\/json" id="atlas-citations">)([\s\S]*?)(<\/script>)/;
/** Claim ids as the schema defines them (`^clm-[a-z0-9-]+$`), wherever they sit in the page. */
const CLAIM_ID_RE = /\bclm-[a-z0-9-]+/g;
/** URL folder of the payload files (served from dist/data/). */
export const PAYLOAD_DIR = '/data/';

export interface PruneResult {
  html: string;
  /** Claims in the payload before and after pruning. */
  claimsBefore: number;
  claimsAfter: number;
  /** Length of the JSON inside the block before and after pruning. */
  bytesBefore: number;
  bytesAfter: number;
}

/** The page with unreferenced claims removed from its citation payload; null when it has no payload. */
export function pruneCitationPayload(html: string): PruneResult | null {
  const m = BLOCK_RE.exec(html);
  if (!m) return null;
  const [block, open, json, close] = m as unknown as [string, string, string, string];
  const payload = JSON.parse(json) as CitationPayload;
  const rest = html.slice(0, m.index) + html.slice(m.index + block.length);
  const mentioned = new Set(rest.match(CLAIM_ID_RE) ?? []);
  const claims = payload.claims.filter((c) => mentioned.has(c.id));
  const next = claims.length === payload.claims.length ? json : serializeForScript({ ...payload, claims });
  return {
    html: next === json ? html : html.slice(0, m.index) + open + next + close + html.slice(m.index + block.length),
    claimsBefore: payload.claims.length,
    claimsAfter: claims.length,
    bytesBefore: json.length,
    bytesAfter: next.length,
  };
}

export interface MoveResult {
  html: string;
  /** The payload file to write (name inside PAYLOAD_DIR and its text); null when the payload was empty. */
  file: { name: string; text: string } | null;
}

/**
 * Moves the page's inline citation payload into a content-hashed file and leaves a `data-src` reference; drops the
 * element when the payload holds no source and no claim. Null when the page has no inline payload (already moved).
 */
export function moveCitationPayload(html: string): MoveResult | null {
  const m = BLOCK_RE.exec(html);
  if (!m) return null;
  const [block, , json] = m as unknown as [string, string, string];
  const payload = JSON.parse(json) as CitationPayload;
  const before = html.slice(0, m.index);
  const after = html.slice(m.index + block.length);
  if (!payload.sources.length && !payload.claims.length) return { html: before + after, file: null };
  const text = JSON.stringify(payload);
  const name = `citations.${createHash('sha256').update(text).digest('hex').slice(0, 12)}.json`;
  const ref = `<script type="application/json" id="atlas-citations" data-src="${PAYLOAD_DIR}${name}"></script>`;
  return { html: before + ref + after, file: { name, text } };
}

/** Elements whose text is never rewritten: preformatted or code text, scripts and styles, and island markup. */
const PROTECTED = new Set(['pre', 'code', 'script', 'style', 'textarea', 'template', 'astro-island']);
const TAG_RE = /<(\/?)([a-zA-Z][a-zA-Z0-9-]*)\b[^>]*?(\/?)>/g;

/**
 * The page with each run of whitespace right before a citation marker replaced by one no-break space, outside the
 * protected elements; `joined` counts the markers it joined.
 */
export function joinCitationMarkers(html: string): { html: string; joined: number } {
  let out = '';
  let last = 0;
  let depth = 0;
  let joined = 0;
  const join = (text: string) =>
    text.replace(/[ \t\r\n]+(?=<sup class="cite")/g, () => {
      joined += 1;
      return '\u00a0';
    });
  const re = new RegExp(TAG_RE.source, 'g');
  for (let m = re.exec(html); m; m = re.exec(html)) {
    const [tag, closing, rawName, selfClosing] = m;
    const name = (rawName ?? '').toLowerCase();
    if (!PROTECTED.has(name)) continue;
    // Text up to this protected tag: rewritten only outside protected elements.
    const chunk = html.slice(last, m.index);
    out += depth === 0 ? join(chunk) : chunk;
    out += tag;
    last = m.index + tag.length;
    if (selfClosing) continue;
    if (closing) {
      depth = Math.max(0, depth - 1);
      continue;
    }
    depth += 1;
    // A script, style or textarea holds raw text: copy it up to its end tag, so a "<" inside is never read as a tag.
    if (name === 'script' || name === 'style' || name === 'textarea') {
      const end = html.toLowerCase().indexOf(`</${name}`, last);
      if (end < 0) break;
      out += html.slice(last, end);
      last = end;
      re.lastIndex = end;
    }
  }
  const tail = html.slice(last);
  out += depth === 0 ? join(tail) : tail;
  return { html: out, joined };
}

async function htmlFiles(dir: string): Promise<string[]> {
  const entries = await readdir(dir, { withFileTypes: true });
  const nested = await Promise.all(
    entries.map(async (e) => {
      const p = join(dir, e.name);
      if (e.isDirectory()) return htmlFiles(p);
      return e.name.endsWith('.html') ? [p] : [];
    }),
  );
  return nested.flat();
}

export default function pruneCitations(): AstroIntegration {
  return {
    name: 'atlas-prune-citations',
    hooks: {
      'astro:build:done': async ({ dir, logger }) => {
        const root = fileURLToPath(dir);
        const dataDir = join(root, 'data');
        await mkdir(dataDir, { recursive: true });
        const written = new Set<string>();
        let pages = 0;
        let before = 0;
        let after = 0;
        let dropped = 0;
        let moved = 0;
        let markers = 0;
        for (const file of await htmlFiles(root)) {
          const html = await readFile(file, 'utf8');
          let next = html;
          try {
            const r = pruneCitationPayload(next);
            if (r) {
              pages++;
              before += r.bytesBefore;
              after += r.bytesAfter;
              dropped += r.claimsBefore - r.claimsAfter;
              next = r.html;
              const mv = moveCitationPayload(next);
              if (mv) {
                next = mv.html;
                if (mv.file) {
                  moved += mv.file.text.length;
                  if (!written.has(mv.file.name)) {
                    written.add(mv.file.name);
                    await writeFile(join(dataDir, mv.file.name), mv.file.text);
                  }
                }
              }
            }
          } catch (err) {
            logger.warn(`${file}: citation payload left as is (${err instanceof Error ? err.message : String(err)})`);
            next = html;
          }
          const j = joinCitationMarkers(next);
          markers += j.joined;
          next = j.html;
          if (next !== html) await writeFile(file, next);
        }
        const mb = (n: number) => (n / 1024 / 1024).toFixed(2);
        logger.info(
          `dropped ${dropped} unreferenced claims from the citation payloads of ${pages} pages (${mb(before)} MB to ${mb(after)} MB); ` +
            `moved ${mb(moved)} MB of payload into ${written.size} files under ${PAYLOAD_DIR}; joined ${markers} citation markers to the word before them`,
        );
      },
    },
  };
}
