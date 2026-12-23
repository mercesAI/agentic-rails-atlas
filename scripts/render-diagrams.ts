/**
 * render-diagrams.ts (ARCHITECTURE.md §9, ATLAS_PROMPT.md 12.4). Renders every
 * Mermaid source in src/content/diagrams/*.mmd and src/generated/mermaid/*.mmd
 * with Playwright Chromium and the local Mermaid ESM build from node_modules
 * (served by a tiny local HTTP server; no network). Theme variables come from
 * src/styles/tokens.css. Each diagram is drawn once per theme and the two
 * renders are folded into one theme-neutral src/generated/diagrams/<id>.svg
 * whose theme colors are CSS variables (scripts/lib/neutral-svg.ts), defined
 * for both themes in src/generated/diagrams/colors.css. When the two renders
 * differ in structure the diagram keeps separate <id>.light.svg and
 * <id>.dark.svg files, with a warning.
 *
 * Flags:
 *   --only <id>   render one diagram
 *   --force       ignore the content-hash cache
 *   --dir <path>  read .mmd inputs from this folder instead (fixtures, tests)
 *   --out <path>  write SVGs, colors.css and index.json to this folder instead
 *   --check       recompute every hash and compare it with index.json, the SVG
 *                 files and colors.css; exit 1 when anything is stale or
 *                 missing, without a browser and without writing. `pnpm check`
 *                 runs it, since `pnpm diagrams` is not part of `pnpm build`.
 *
 * Skips unchanged inputs: src/generated/diagrams/index.json stores a hash of
 * the source, the theme variables, the render settings, the renderer code (the
 * render page and the neutralizer) and the Mermaid and font versions. On a Mermaid syntax error it prints the failing diagram id
 * and exits 1 (the site build is not affected: MermaidDiagram falls back to
 * the source text).
 */
import { createServer, type Server } from 'node:http';
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { extname, join, normalize, resolve, sep } from 'node:path';
import type { AddressInfo } from 'node:net';
import type { Browser } from 'playwright';
import { launchBrowser } from './lib/browser.ts';
import { ROOT, isMain, listDir, parseArgs, readJson, rel, sha256, writeJsonIfChanged, writeTextIfChanged } from './lib/io.ts';
import { colorsCss, neutralizeSvg, type ColorPair } from './lib/neutral-svg.ts';
import { sizeSequenceNumbers } from './lib/sequence-numbers.ts';
import { squareSvg } from './lib/square-svg.ts';
import { PAINT_PROPS, collectPaint, matchSelectors, paintDiff, planStyle, pruneStyle } from './lib/svg-style.ts';
import { naturalSvg } from '../src/lib/diagrams/natural.ts';
import { suffixIds } from '../src/lib/diagrams/suffix-ids.ts';

// ---------------------------------------------------------------------------
// Tokens to Mermaid theme variables
// ---------------------------------------------------------------------------

export type TokenMap = Record<string, string>;

function declarations(block: string): TokenMap {
  const out: TokenMap = {};
  for (const m of block.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) {
    if (m[1] && m[2]) out[m[1]] = m[2].trim();
  }
  return out;
}

/** Finds the body of the first top-level rule whose selector matches exactly. */
function ruleBody(css: string, selector: RegExp): string {
  const noComments = css.replace(/\/\*[\s\S]*?\*\//g, '');
  let depth = 0;
  let start = 0;
  for (let i = 0; i < noComments.length; i++) {
    const ch = noComments[i];
    if (ch === '{') {
      if (depth === 0) {
        const sel = noComments.slice(start, i).trim();
        if (selector.test(sel)) {
          const close = noComments.indexOf('}', i);
          return noComments.slice(i + 1, close);
        }
      }
      depth++;
    } else if (ch === '}') {
      depth--;
      if (depth === 0) start = i + 1;
    } else if (ch === ';' && depth === 0) start = i + 1;
  }
  return '';
}

export function parseTokens(css: string): { dark: TokenMap; light: TokenMap; theme: TokenMap } {
  const theme = declarations(ruleBody(css, /^@theme$/));
  const light = { ...theme, ...declarations(ruleBody(css, /^:root$/)) };
  const dark = { ...light, ...declarations(ruleBody(css, /^:root\[data-theme=['"]?dark['"]?\]$/)) };
  return { dark, light, theme };
}

/** Resolves var(--x) references and keeps only colors Mermaid's color library can read. */
function resolveToken(tokens: TokenMap, name: string, fallback: string): string {
  let v = tokens[name];
  for (let i = 0; v && v.startsWith('var(') && i < 5; i++) {
    const ref = /var\((--[\w-]+)(?:\s*,\s*([^)]+))?\)/.exec(v);
    v = ref?.[1] ? (tokens[ref[1]] ?? ref[2]) : undefined;
  }
  return v && v !== 'transparent' ? v : fallback;
}

export function themeVariables(tokens: TokenMap, mode: 'light' | 'dark'): Record<string, string | boolean> {
  const t = (name: string, fallback: string): string => resolveToken(tokens, name, fallback);
  const bg = t('--bg', mode === 'dark' ? '#0a0d14' : '#f7f7f5');
  const node = t('--diagram-node-bg', t('--surface', bg));
  const border = t('--diagram-node-border', t('--border-strong', '#888888'));
  const text = t('--diagram-text', t('--fg', mode === 'dark' ? '#ffffff' : '#000000'));
  const line = t('--diagram-line', t('--fg-muted', '#888888'));
  const note = t('--diagram-note-bg', t('--surface-hover', node));
  const boundary = t('--diagram-boundary', t('--focus', '#c08a3e'));
  const muted = t('--fg-muted', line);
  const font = t('--font-body', "'Instrument Sans Variable', ui-sans-serif, system-ui, sans-serif");
  return {
    darkMode: mode === 'dark',
    background: bg,
    fontFamily: font,
    fontSize: '16px',
    primaryColor: node,
    primaryTextColor: text,
    primaryBorderColor: border,
    secondaryColor: t('--bg-elevated', node),
    secondaryTextColor: text,
    secondaryBorderColor: border,
    tertiaryColor: t('--bg-sunken', bg),
    tertiaryTextColor: text,
    tertiaryBorderColor: border,
    lineColor: line,
    textColor: text,
    mainBkg: node,
    nodeBorder: border,
    clusterBkg: t('--bg-elevated', node),
    clusterBorder: border,
    titleColor: text,
    edgeLabelBackground: node,
    noteBkgColor: note,
    noteTextColor: text,
    noteBorderColor: boundary,
    actorBkg: node,
    actorBorder: border,
    actorTextColor: text,
    actorLineColor: line,
    signalColor: text,
    signalTextColor: text,
    labelBoxBkgColor: note,
    labelBoxBorderColor: border,
    labelTextColor: text,
    loopTextColor: muted,
    activationBkgColor: note,
    activationBorderColor: border,
    sequenceNumberColor: t('--fg-inverse', bg),
    altBackground: note,
    stateLabelColor: text,
    stateBkg: node,
    compositeBackground: t('--bg-elevated', node),
    compositeTitleBackground: note,
    transitionColor: line,
    transitionLabelColor: text,
    specialStateColor: text,
    innerEndBackground: text,
  };
}

// ---------------------------------------------------------------------------
// Local server for Mermaid and fonts
// ---------------------------------------------------------------------------

const MIME: Record<string, string> = {
  '.mjs': 'text/javascript',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.html': 'text/html',
  '.map': 'application/json',
};

/** The drawings use the text face only (none sets code), so only its package is loaded and hashed. */
const FONT_PACKAGES = ['instrument-sans'];

function pageHtml(): string {
  const fontCss = FONT_PACKAGES.map((p) => `<link rel="stylesheet" href="/fonts/${p}/index.css">`).join('\n');
  return `<!doctype html><html><head><meta charset="utf-8">${fontCss}</head><body><div id="work"></div>
<script type="module">
import mermaid from '/mermaid/mermaid.esm.min.mjs';
// Font faces load lazily, on first use; measuring the first diagram with a fallback
// font would give it a different layout from every later render, so load them all first.
await Promise.all([...document.fonts].map((face) => face.load()));
await document.fonts.ready;
// The multiplicities at the ends of a class diagram's relations: Mermaid centers each on a point a fixed 10 to 15 px
// off its edge, whatever the label's size, so a 16 px "0..*" would come within 2 px of its own line. Each one moves
// straight away from the nearest edge until its glyphs clear every edge by CLEAR px, never into a class box. Only
// the transforms of the labels that move are rewritten in Mermaid's markup.
const CLEAR = 6;
const clearTerminals = (markup) => {
  if (!markup.includes('class="edgeTerminals"')) return markup;
  const host = document.createElement('div');
  host.style.cssText = 'position:absolute;left:0;top:0;visibility:hidden';
  host.innerHTML = markup;
  document.body.append(host);
  try {
    const svg = host.querySelector('svg');
    svg.removeAttribute('style');
    svg.setAttribute('width', String(svg.viewBox.baseVal.width));
    svg.setAttribute('height', String(svg.viewBox.baseVal.height));
    const points = [];
    for (const path of svg.querySelectorAll('.edgePaths path')) {
      const m = path.getScreenCTM();
      const length = path.getTotalLength();
      for (let s = 0; s <= length; s += 1) {
        const q = path.getPointAtLength(s);
        points.push({ x: m.a * q.x + m.c * q.y + m.e, y: m.b * q.x + m.d * q.y + m.f });
      }
    }
    const nodes = [...svg.querySelectorAll('g.node')].map((g) => g.getBoundingClientRect());
    const ink = (t, dx, dy) => {
      const r = t.getBoundingClientRect();
      const inset = (r.height - parseFloat(getComputedStyle(t).fontSize) * 0.72) / 2;
      return { x0: r.left + dx, x1: r.right + dx, y0: r.top + inset + dy, y1: r.bottom - inset + dy };
    };
    const clearance = (b) => {
      let min = Infinity;
      for (const q of points) min = Math.min(min, Math.hypot(Math.max(b.x0 - q.x, 0, q.x - b.x1), Math.max(b.y0 - q.y, 0, q.y - b.y1)));
      return min;
    };
    const inNode = (b) => nodes.some((n) => Math.min(b.x1, n.right) > Math.max(b.x0, n.left) && Math.min(b.y1, n.bottom) > Math.max(b.y0, n.top));
    const moves = [];
    for (const g of svg.querySelectorAll('g.edgeTerminals')) {
      const t = g.querySelector('text');
      const at = /translate\\(([-\\d.e]+),\\s*([-\\d.e]+)\\)/.exec(g.getAttribute('transform') || '');
      if (!t || !at || !points.length) { moves.push(null); continue; }
      const start = ink(t, 0, 0);
      const cx = (start.x0 + start.x1) / 2;
      const cy = (start.y0 + start.y1) / 2;
      let near = points[0];
      for (const q of points) if (Math.hypot(q.x - cx, q.y - cy) < Math.hypot(near.x - cx, near.y - cy)) near = q;
      const len = Math.hypot(cx - near.x, cy - near.y) || 1;
      const ux = (cx - near.x) / len;
      const uy = (cy - near.y) / len;
      let step = 0;
      while (step < 40 && clearance(ink(t, ux * step * 0.5, uy * step * 0.5)) < CLEAR && !inNode(ink(t, ux * (step + 1) * 0.5, uy * (step + 1) * 0.5))) step++;
      if (step === 0) { moves.push(null); continue; }
      const x = Number(at[1]) + ux * step * 0.5;
      const y = Number(at[2]) + uy * step * 0.5;
      moves.push('translate(' + (Math.round(x * 100) / 100) + ', ' + (Math.round(y * 100) / 100) + ')');
    }
    let i = 0;
    return markup.replace(/(<g class="edgeTerminals" transform=")(translate\\([^)]*\\))/g, (m, head, old) => head + (moves[i++] || old));
  } finally {
    host.remove();
  }
};
window.__renderMermaid = async (id, text, config) => {
  try {
    mermaid.initialize(config);
    await mermaid.parse(text);
    const { svg } = await mermaid.render(id, text, document.getElementById('work'));
    return { svg: clearTerminals(svg) };
  } catch (err) {
    document.getElementById('work').innerHTML = '';
    const stray = document.getElementById('d' + id);
    if (stray) stray.remove();
    return { error: String((err && err.message) || err) };
  }
};
window.__ready = true;
</script></body></html>`;
}

function startServer(root: string): Promise<{ server: Server; origin: string }> {
  const mermaidDir = join(root, 'node_modules', 'mermaid', 'dist');
  const fontsDir = join(root, 'node_modules', '@fontsource-variable');
  const safeJoin = (base: string, sub: string): string | undefined => {
    const p = normalize(join(base, decodeURIComponent(sub)));
    return p.startsWith(base + sep) ? p : undefined;
  };
  const server = createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://localhost');
    let file: string | undefined;
    if (url.pathname === '/') {
      res.writeHead(200, { 'content-type': 'text/html' }).end(pageHtml());
      return;
    }
    if (url.pathname.startsWith('/mermaid/')) file = safeJoin(mermaidDir, url.pathname.slice('/mermaid/'.length));
    else if (url.pathname.startsWith('/fonts/')) file = safeJoin(fontsDir, url.pathname.slice('/fonts/'.length));
    if (!file || !existsSync(file)) {
      res.writeHead(404).end();
      return;
    }
    res.writeHead(200, { 'content-type': MIME[extname(file)] ?? 'application/octet-stream' }).end(readFileSync(file));
  });
  return new Promise((resolvePromise) => {
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address() as AddressInfo;
      resolvePromise({ server, origin: `http://127.0.0.1:${port}` });
    });
  });
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

/**
 * Mermaid layout options shared by both themes (part of the cache key).
 * Diagrams are shown at natural size and opened full screen, so the settings
 * favor wide and readable over compact. Sequence messages are pre-wrapped by
 * src/lib/flows/to-mermaid.ts and Mermaid is told not to wrap again (it widens
 * the actor gap to fit the longest line instead). Flowchart labels wrap at
 * 300 px rather than Mermaid's 120 px default. State diagrams keep a 200 px
 * wrap (wider labels pushed self-loop labels into their neighbors), draw no
 * notes (the figure lists them instead) and get more room between nodes and
 * ranks, chosen by counting label overlaps over the nine machines in a
 * browser. The layout engine is dagre for every graph diagram: this
 * Mermaid build defaults to ELK, which ignores the spacing options and
 * stacked edge labels in the context diagrams. handDrawnSeed pins the random
 * control points roughjs puts on class, state and flowchart shapes even in the
 * classic look; without it every render differs and the light and dark pass
 * cannot be folded into one file.
 *
 * Every label is 16 px, so a figure shown at the three-quarter label floor
 * still prints it at 12 px. themeCSS raises the one Mermaid sets smaller by a
 * rule, the multiplicities at the ends of a class diagram's relations (11 px),
 * before Mermaid measures and centers them; the step numbers of a sequence
 * diagram, which it sets by attribute, are sized after the render
 * (scripts/lib/sequence-numbers.ts).
 */
const RENDER_CONFIG = {
  layout: 'dagre',
  handDrawnSeed: 1,
  themeCSS: '.edgeTerminals { font-size: 16px; }',
  sequence: {
    useMaxWidth: true,
    mirrorActors: true,
    wrap: false,
    width: 180,
    actorMargin: 60,
    messageMargin: 40,
    boxMargin: 12,
    boxTextMargin: 6,
    noteMargin: 12,
    wrapPadding: 12,
    actorFontSize: 16,
    noteFontSize: 15,
    messageFontSize: 16,
    diagramMarginX: 24,
    diagramMarginY: 16,
  },
  flowchart: { useMaxWidth: true, htmlLabels: false, wrappingWidth: 300, nodeSpacing: 50, rankSpacing: 90, padding: 16 },
  state: { useMaxWidth: true, wrappingWidth: 200, nodeSpacing: 90, rankSpacing: 110 },
  class: { useMaxWidth: true },
};
/**
 * Bump when renderDiagrams changes how it names or writes the files; every diagram is then
 * stale. Changes to the render page or to the neutralizer are picked up by rendererFingerprint.
 */
const OUTPUT_FORMAT = 'neutral-svg-4';
/** Modules whose code shapes the written SVGs, relative to this file. */
const RENDERER_MODULES = [
  './lib/neutral-svg.ts',
  './lib/sequence-numbers.ts',
  './lib/square-svg.ts',
  './lib/svg-style.ts',
  '../src/lib/diagrams/natural.ts',
  '../src/lib/diagrams/suffix-ids.ts',
];

/**
 * A hash of the code that turns a Mermaid source into the committed files beyond
 * RENDER_CONFIG: the render page (font loading, the Mermaid call) and the neutralizer. Part
 * of the cache key, so editing either marks every diagram stale without a manual bump. Line
 * endings are normalized so a checkout with CRLF files hashes the same.
 */
export function rendererFingerprint(): string {
  const modules = RENDERER_MODULES.map((m) => readFileSync(new URL(m, import.meta.url), 'utf8').replace(/\r\n/g, '\n'));
  return sha256([pageHtml(), ...modules].join('\n'));
}
/** The stylesheet with the theme color variables, next to the SVGs. */
export const COLORS_FILE = 'colors.css';
const OUTPUT_SUFFIXES = ['.svg', '.light.svg', '.dark.svg'] as const;

export interface DiagramIndexEntry {
  hash: string;
  source: string;
  /** The theme-neutral SVG (theme colors as CSS variables); the usual case. */
  svg?: string;
  /** Separate renders, kept only when the two themes did not share a skeleton. */
  light?: string;
  dark?: string;
  /** Color pairs the neutral SVG refers to; colors.css defines a variable for each. */
  colors?: ColorPair[];
}
export interface DiagramIndex {
  mermaidVersion: string;
  diagrams: Record<string, DiagramIndexEntry>;
}

export interface RenderOptions {
  root?: string;
  only?: string;
  force?: boolean;
  inputDirs?: string[];
  outDir?: string;
}

export interface RenderResult {
  rendered: string[];
  skipped: string[];
  removed: string[];
  /** Rendered diagrams kept as a light and a dark file because the two renders could not be folded safely. */
  split: string[];
  /** Bytes of unused style rules dropped from the rendered files. */
  prunedBytes: number;
  failures: { id: string; source: string; message: string }[];
  total: number;
}

export interface StaleDiagram {
  id: string;
  /** Input path relative to the root; for a dropped input, the path recorded in index.json. */
  source: string;
  reason: string;
}

/**
 * Inputs, hashes and the committed state, shared by the render and the check
 * so that both see the same staleness. Building the plan reads files only.
 */
export interface DiagramPlan {
  root: string;
  outDir: string;
  indexPath: string;
  inputs: Map<string, { path: string; text: string }>;
  vars: Record<'light' | 'dark', ReturnType<typeof themeVariables>>;
  mermaidVersion: string;
  /** Committed index entries (empty when index.json is missing or corrupt). */
  diagrams: Record<string, DiagramIndexEntry>;
  /** Hash of each input as index.json records it (only the --only id when set). */
  hashes: Map<string, string>;
  /** Inputs whose committed hash matches and whose SVG file(s) exist. */
  fresh: string[];
  /** Inputs that a render would draw again, with the reason. */
  stale: StaleDiagram[];
  /** Index entries whose input is gone; a full render drops them and their SVG files. */
  orphans: string[];
  /** Why the committed colors.css does not match the index entries a render keeps; undefined when it does. */
  colorsReason?: string;
  failures: RenderResult['failures'];
}

/** The files an index entry stands for, with the label the staleness message uses. */
function expectedFiles(id: string, entry: DiagramIndexEntry | undefined): { label: string; file: string }[] {
  if (entry?.svg) return [{ label: '', file: entry.svg }];
  return [
    { label: 'light', file: entry?.light ?? `${id}.light.svg` },
    { label: 'dark', file: entry?.dark ?? `${id}.dark.svg` },
  ];
}

function removeOutputs(outDir: string, id: string, suffixes: readonly string[]): void {
  for (const suffix of suffixes) {
    const p = join(outDir, `${id}${suffix}`);
    if (existsSync(p)) rmSync(p);
  }
}

/** colors.css as the given index entries imply it. */
function expectedColorsCss(entries: Record<string, DiagramIndexEntry>): string {
  return colorsCss(Object.values(entries).flatMap((e) => e.colors ?? []));
}

export function planDiagrams(options: RenderOptions = {}): DiagramPlan {
  const root = options.root ?? ROOT;
  const outDir = options.outDir ?? join(root, 'src', 'generated', 'diagrams');
  const inputDirs = options.inputDirs ?? [join(root, 'src', 'content', 'diagrams'), join(root, 'src', 'generated', 'mermaid')];
  const inputs = new Map<string, { path: string; text: string }>();
  const failures: RenderResult['failures'] = [];
  for (const dir of inputDirs) {
    for (const f of listDir(dir).filter((f) => f.endsWith('.mmd'))) {
      const id = f.replace(/\.mmd$/, '');
      const path = join(dir, f);
      if (inputs.has(id)) {
        failures.push({ id, source: rel(root, path), message: `duplicate diagram id (also ${rel(root, inputs.get(id)!.path)})` });
        continue;
      }
      inputs.set(id, { path, text: readFileSync(path, 'utf8') });
    }
  }
  if (options.only && !inputs.has(options.only)) failures.push({ id: options.only, source: '', message: 'no .mmd input with this id' });

  const tokensCss = readFileSync(join(root, 'src', 'styles', 'tokens.css'), 'utf8');
  const tokens = parseTokens(tokensCss);
  const vars = { light: themeVariables(tokens.light, 'light'), dark: themeVariables(tokens.dark, 'dark') };
  const mermaidVersion = (readJson<{ version: string }>(join(root, 'node_modules', 'mermaid', 'package.json')) ?? { version: 'unknown' }).version;
  // Text metrics come from the self-hosted fonts, so a font update invalidates the cache too.
  const fontVersions = FONT_PACKAGES.map((p) => (readJson<{ version: string }>(join(root, 'node_modules', '@fontsource-variable', p, 'package.json')) ?? { version: 'unknown' }).version);
  const indexPath = join(outDir, 'index.json');
  let prev: DiagramIndex | undefined;
  try {
    prev = readJson<DiagramIndex>(indexPath);
  } catch {
    prev = undefined; // a corrupt index (merge conflict) is an empty cache, not a crash
  }
  const diagrams: Record<string, DiagramIndexEntry> = { ...(prev?.diagrams ?? {}) };
  const themeHash = sha256(JSON.stringify(vars) + JSON.stringify(RENDER_CONFIG) + OUTPUT_FORMAT + rendererFingerprint() + mermaidVersion + fontVersions.join(','));

  const hashes = new Map<string, string>();
  const fresh: string[] = [];
  const stale: StaleDiagram[] = [];
  for (const [id, input] of [...inputs.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    if (options.only && id !== options.only) continue;
    const hash = sha256(input.text + themeHash);
    hashes.set(id, hash);
    const entry = diagrams[id];
    const missing = expectedFiles(id, entry)
      .filter((f) => !existsSync(join(outDir, f.file)))
      .map((f) => f.label);
    const reason = !entry
      ? 'not in index.json'
      : entry.hash !== hash
        ? 'source, theme, render config or Mermaid version changed since the last render'
        : missing.length
          ? `${missing.join(' and ')} SVG missing`.trim()
          : undefined;
    if (reason) stale.push({ id, source: rel(root, input.path), reason });
    else fresh.push(id);
  }
  const orphans = options.only ? [] : Object.keys(diagrams).filter((id) => !inputs.has(id)).sort();
  // A render rewrites colors.css from the entries it keeps; the check expects the committed file to match them.
  const kept = Object.fromEntries(Object.entries(diagrams).filter(([id]) => !orphans.includes(id)));
  const colorsPath = join(outDir, COLORS_FILE);
  const colorsReason = !existsSync(colorsPath)
    ? 'missing; a render writes it'
    : readFileSync(colorsPath, 'utf8') !== expectedColorsCss(kept)
      ? 'does not match the color pairs in index.json'
      : undefined;
  return { root, outDir, indexPath, inputs, vars, mermaidVersion, diagrams, hashes, fresh, stale, orphans, colorsReason, failures };
}

export interface CheckResult {
  fresh: string[];
  stale: StaleDiagram[];
  failures: RenderResult['failures'];
  total: number;
}

/**
 * Staleness check for the committed renders (`--check`): recomputes every hash
 * as a render would and compares it with index.json, the SVG files and
 * colors.css. Never launches a browser and never writes.
 */
export function checkDiagrams(options: RenderOptions = {}): CheckResult {
  const plan = planDiagrams(options);
  const stale = [...plan.stale];
  for (const id of plan.orphans) {
    stale.push({ id, source: plan.diagrams[id]?.source ?? '', reason: 'input removed; a render drops the index entry and the SVG files' });
  }
  if (plan.colorsReason) stale.push({ id: COLORS_FILE, source: rel(plan.root, join(plan.outDir, COLORS_FILE)), reason: plan.colorsReason });
  return { fresh: plan.fresh, stale, failures: plan.failures, total: plan.inputs.size };
}

export async function renderDiagrams(options: RenderOptions = {}): Promise<RenderResult> {
  // Custom inputs with the default output folder would treat every committed diagram as stale and delete it.
  if (options.inputDirs && !options.outDir) {
    const failures: RenderResult['failures'] = [
      { id: '', source: options.inputDirs.join(', '), message: '--dir needs --out: refusing to write fixture renders into src/generated/diagrams' },
    ];
    return { rendered: [], skipped: [], removed: [], split: [], prunedBytes: 0, failures, total: 0 };
  }
  const plan = planDiagrams(options);
  const { root, outDir, indexPath, inputs, vars, mermaidVersion, diagrams, hashes, failures } = plan;
  if (options.only && !inputs.has(options.only)) return { rendered: [], skipped: [], removed: [], split: [], prunedBytes: 0, failures, total: inputs.size };

  const todo = options.force ? [...hashes.keys()] : plan.stale.map((s) => s.id);
  const skipped = options.force ? [] : [...plan.fresh];

  const rendered: string[] = [];
  const split: string[] = [];
  let prunedBytes = 0;
  if (todo.length) {
    const { server, origin } = await startServer(root);
    let browser: Browser | undefined;
    try {
      browser = await launchBrowser({ tag: 'render-diagrams' });
      const page = await browser.newPage();
      const consoleErrors: string[] = [];
      page.on('pageerror', (e) => consoleErrors.push(e.message));
      const svgs = new Map<string, Partial<Record<'light' | 'dark', string>>>();
      const failed = new Set<string>();
      // One pass per theme, each on a fresh page load and in the same order: Mermaid numbers actors,
      // markers and class ids with counters that only reset with the page, and the two renders must
      // share every id for neutralizeSvg to fold them into one file.
      for (const mode of ['light', 'dark'] as const) {
        if (mode === 'light') await page.goto(origin, { waitUntil: 'load' });
        else await page.reload({ waitUntil: 'load' });
        await page.waitForFunction(() => (window as unknown as { __ready?: boolean }).__ready === true, null, { timeout: 30_000 });
        const config = {
          startOnLoad: false,
          securityLevel: 'strict',
          theme: 'base',
          fontFamily: vars[mode].fontFamily,
          themeVariables: vars[mode],
          ...RENDER_CONFIG,
        };
        for (const id of todo) {
          if (failed.has(id)) continue;
          const input = inputs.get(id)!;
          const r = await page.evaluate(
            async ({ domId, text, config }) =>
              (window as unknown as { __renderMermaid: (i: string, t: string, c: unknown) => Promise<{ svg?: string; error?: string }> }).__renderMermaid(
                domId,
                text,
                config,
              ),
            { domId: `mmd-${id}`, text: input.text, config },
          );
          if (r.error || !r.svg) {
            failures.push({ id, source: rel(root, input.path), message: (r.error ?? 'empty SVG').split('\n').slice(0, 4).join(' | ') });
            failed.add(id);
            continue;
          }
          let svg: string;
          try {
            svg = squareSvg(sizeSequenceNumbers(r.svg));
          } catch (err) {
            failures.push({ id, source: rel(root, input.path), message: err instanceof Error ? err.message : String(err) });
            failed.add(id);
            continue;
          }
          svgs.set(id, { ...svgs.get(id), [mode]: svg });
        }
      }
      if (consoleErrors.length) console.warn(`warning: page errors: ${consoleErrors.join(' | ')}`);
      // A blank page for the checks: the drawing alone, so only its own styles and the theme variables apply.
      const check = await browser.newPage();
      const show = async (svg: string, theme: 'light' | 'dark', css = ''): Promise<void> => {
        await check.setContent(`<!doctype html><html data-theme="${theme}"><head><style>${css}</style></head><body>${svg}</body></html>`);
      };
      const paintOf = async (svg: string, theme: 'light' | 'dark', css = ''): Promise<string[][]> => {
        await show(svg, theme, css);
        return check.evaluate(collectPaint, PAINT_PROPS);
      };
      /**
       * Paint of a written file as a page shows it (MermaidDiagram: natural size, ids suffixed). The suffix is
       * taken off the end of the ids that url() values name (markers, filters), so they compare with the render's.
       */
      const pagePaintOf = async (svg: string, id: string, theme: 'light' | 'dark', css: string): Promise<string[][]> => {
        const suffix = `-${id}`;
        const idEnd = new RegExp(`${suffix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?=["')])`, 'g');
        const table = await paintOf(suffixIds(naturalSvg(svg), suffix), theme, css);
        return table.map((row) => row.map((v) => v.replace(idEnd, '')));
      };
      for (const id of todo) {
        const pair = svgs.get(id);
        if (!pair?.light || !pair.dark) continue;
        const source = rel(root, inputs.get(id)!.path);
        const folded = neutralizeSvg(pair.light, pair.dark);
        let neutral: { svg: string; colors: ColorPair[] } | undefined;
        let reason = 'error' in folded ? folded.error : '';
        if ('svg' in folded) {
          // Drop the style rules that match nothing in this drawing, then require the written file to paint every
          // element as Mermaid's own light and dark renders do. Pruned first, unpruned second, two files last.
          const plan = planStyle(folded.svg);
          let pruned = folded.svg;
          if (plan) {
            await show(folded.svg, 'light');
            pruned = pruneStyle(folded.svg, plan, await check.evaluate(matchSelectors, plan.selectors));
          }
          const css = colorsCss(folded.colors);
          const expected = { light: await paintOf(pair.light, 'light'), dark: await paintOf(pair.dark, 'dark') };
          for (const candidate of pruned === folded.svg ? [folded.svg] : [pruned, folded.svg]) {
            const diffs = [
              ...paintDiff(expected.light, await pagePaintOf(candidate, id, 'light', css)),
              ...paintDiff(expected.dark, await pagePaintOf(candidate, id, 'dark', css)),
            ];
            if (!diffs.length) {
              neutral = { svg: candidate, colors: folded.colors };
              break;
            }
            reason = `the written file would paint differently (${diffs.slice(0, 2).join('; ')})`;
            if (candidate === pruned && pruned !== folded.svg) console.warn(`warning: diagram ${id}: pruning its styles changes paint; keeping every rule`);
          }
        }
        if (neutral) {
          prunedBytes += Buffer.byteLength(('svg' in folded ? folded.svg : '')) - Buffer.byteLength(neutral.svg);
          writeTextIfChanged(join(outDir, `${id}.svg`), `${neutral.svg}\n`);
          removeOutputs(outDir, id, ['.light.svg', '.dark.svg']);
          diagrams[id] = { hash: hashes.get(id)!, source, svg: `${id}.svg`, colors: neutral.colors };
        } else {
          console.warn(`warning: diagram ${id}: ${reason}; keeping a light and a dark SVG`);
          writeTextIfChanged(join(outDir, `${id}.light.svg`), `${pair.light}\n`);
          writeTextIfChanged(join(outDir, `${id}.dark.svg`), `${pair.dark}\n`);
          removeOutputs(outDir, id, ['.svg']);
          diagrams[id] = { hash: hashes.get(id)!, source, light: `${id}.light.svg`, dark: `${id}.dark.svg` };
          split.push(id);
        }
        rendered.push(id);
      }
    } finally {
      await browser?.close();
      server.close();
    }
  }

  // Remove outputs whose inputs are gone (full runs only: the plan lists no orphans under --only).
  const removed: string[] = [];
  for (const id of plan.orphans) {
    delete diagrams[id];
    removeOutputs(outDir, id, OUTPUT_SUFFIXES);
    removed.push(id);
  }
  const sorted = Object.fromEntries(Object.entries(diagrams).sort(([a], [b]) => a.localeCompare(b)));
  writeJsonIfChanged(indexPath, { mermaidVersion, diagrams: sorted } satisfies DiagramIndex);
  writeTextIfChanged(join(outDir, COLORS_FILE), expectedColorsCss(sorted));
  return { rendered, skipped, removed, split, prunedBytes, failures, total: inputs.size };
}

if (isMain(import.meta.url)) {
  const args = parseArgs(process.argv.slice(2));
  const dir = args.values.get('dir');
  const out = args.values.get('out');
  const options: RenderOptions = {
    root: args.values.get('root') ?? ROOT,
    only: args.values.get('only'),
    force: args.flags.has('force'),
    inputDirs: dir ? [resolve(dir)] : undefined,
    outDir: out ? resolve(out) : undefined,
  };
  const printFailures = (failures: RenderResult['failures']): void => {
    for (const f of failures) console.error(`error: diagram ${f.id}${f.source ? ` (${f.source})` : ''}: ${f.message}`);
  };
  if (args.flags.has('check')) {
    try {
      const r = checkDiagrams(options);
      printFailures(r.failures);
      for (const s of r.stale) console.error(`stale: ${s.id}${s.source ? ` (${s.source})` : ''}: ${s.reason}`);
      const bad = r.stale.length + r.failures.length;
      console.log(
        `render-diagrams --check: ${r.total} inputs; ${r.fresh.length} fresh, ${r.stale.length} stale, ${r.failures.length} failed` +
          (bad ? '. Run pnpm diagrams and commit src/generated/diagrams.' : ''),
      );
      process.exit(bad ? 1 : 0);
    } catch (err: unknown) {
      console.error(`render-diagrams --check failed: ${err instanceof Error ? err.message : String(err)}`);
      process.exit(1);
    }
  }
  renderDiagrams(options)
    .then((r) => {
      printFailures(r.failures);
      console.log(
        `render-diagrams: ${r.total} inputs; ${r.rendered.length} rendered, ${r.skipped.length} unchanged, ${r.removed.length} removed, ${r.failures.length} failed` +
          (r.prunedBytes ? `; ${(r.prunedBytes / 1024).toFixed(0)} KB of unused style rules dropped` : '') +
          (r.split.length ? `; ${r.split.length} kept as a light and a dark file (${r.split.join(', ')})` : ''),
      );
      process.exit(r.failures.length ? 1 : 0);
    })
    .catch((err: unknown) => {
      console.error(`render-diagrams failed: ${err instanceof Error ? err.message : String(err)}`);
      process.exit(1);
    });
}
