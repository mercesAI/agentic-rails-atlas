/**
 * Counts, groups and text helpers for protocol sections H to L (security, controls, compliance, observability,
 * ecosystem). Every figure those sections show is computed here from the section's own data file, so a figure and
 * the records it counts always come from the same array. Build time only: client code imports none of this.
 */
import {
  ComplianceTopic,
  ControlSupport,
  Jurisdiction,
  type ComplianceFile,
  type ControlsFile,
  type EcosystemFile,
  type Metric,
  type SecurityFile,
} from '../../../lib/schemas';
import { STRIDE_LABELS } from '../labels';

export type Threat = SecurityFile['threats'][number];
export type Stride = Threat['stride'];
export type Mitigation = Threat['mitigatedBySpec'];
export type Support = ControlsFile['native'][number]['support'];
export type Rule = ComplianceFile['rows'][number];
export type Topic = Rule['topic'];
export type JurisdictionId = Rule['jurisdiction'];
export type ImplementerStatus = EcosystemFile['implementers'][number]['status'];

/** The STRIDE categories in the model's own order. */
export const STRIDE_ORDER: readonly Stride[] = ['S', 'T', 'R', 'I', 'D', 'E'];
/** Strongest first: what the specification itself prevents, then what it partly covers, then what it leaves open. */
export const MITIGATION_ORDER: readonly Mitigation[] = ['yes', 'partial', 'no'];
/** How a threat's mitigation reads next to its title, where no column header explains a single word. */
export const MITIGATION_TEXT: Record<Mitigation, string> = {
  yes: 'Mitigated by spec',
  partial: 'Partly mitigated',
  no: 'Left to implementers',
};
export const SUPPORT_ORDER: readonly Support[] = ControlSupport.options;
export const IMPLEMENTER_STATUS_ORDER: readonly ImplementerStatus[] = ['live', 'beta', 'pilot', 'announced', 'unknown'];
export const IMPLEMENTER_STATUS_TEXT: Record<ImplementerStatus, string> = {
  live: 'Live',
  beta: 'Beta',
  pilot: 'Pilot',
  announced: 'Announced',
  unknown: 'Unknown',
};

// ---------------------------------------------------------------- the section opener (SectionStats.astro)

export type MarkKind = 'mitig' | 'support';

export interface Figure {
  value: number | string;
  label: string;
  /** The mark the section's records use for this value (mitigation or support), so the opener is also their legend. */
  mark?: { kind: MarkKind; value: string };
  /** A short line under the label ("13 live, 3 beta"). */
  note?: string;
  /** The section's headline figure: larger and in the family hue. */
  lead?: boolean;
}

export interface MarkRow {
  label: string;
  /** A coordinate shown before the label (the STRIDE letter). */
  letter?: string;
  href?: string;
  count: number;
  marks: { kind: MarkKind; value: string }[];
  /** Read after the count by screen readers, in place of the marks ("threats: 1 mitigated by spec, ..."). */
  description: string;
}

/** Counts of `items` by `key`, with every key of `order` present (zero when absent), in that order. */
export function countBy<T, K extends string>(items: readonly T[], key: (item: T) => K, order: readonly K[]): Record<K, number> {
  const out = Object.fromEntries(order.map((k) => [k, 0])) as Record<K, number>;
  for (const item of items) {
    const k = key(item);
    if (k in out) out[k] += 1;
  }
  return out;
}

/** "1 threat", "4 threats". */
export function plural(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`;
}

// ---------------------------------------------------------------- section H: threats

export interface ThreatGroup {
  stride: Stride;
  label: string;
  /** Anchor of the group's header row: h-security-spoofing, h-security-denial-of-service. */
  id: string;
  threats: Threat[];
  byMitigation: Record<Mitigation, number>;
}

export function strideGroupId(stride: Stride): string {
  return `h-security-${STRIDE_LABELS[stride]!.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
}

/** All six STRIDE categories in order (an empty one keeps its place), each with its threats in data order. */
export function groupThreats(threats: readonly Threat[]): ThreatGroup[] {
  return STRIDE_ORDER.map((stride) => {
    const list = threats.filter((t) => t.stride === stride);
    return {
      stride,
      label: STRIDE_LABELS[stride]!,
      id: strideGroupId(stride),
      threats: list,
      byMitigation: countBy(list, (t) => t.mitigatedBySpec, MITIGATION_ORDER),
    };
  });
}

/** One mark per threat of a group, strongest mitigation first: the row of dots in the section's opener. */
export function mitigationMarks(group: ThreatGroup): Mitigation[] {
  return MITIGATION_ORDER.flatMap((m) => Array<Mitigation>(group.byMitigation[m]).fill(m));
}

// ---------------------------------------------------------------- section J: compliance

export interface RuleGroup {
  topic: Topic;
  /** Anchor of the topic heading: j-compliance-aml, j-compliance-data-protection. */
  id: string;
  rules: Rule[];
}

/** Topics in the schema's order (only those with rules), each with its rules ordered by jurisdiction. */
export function groupRules(rows: readonly Rule[]): RuleGroup[] {
  const jurisdictions = Jurisdiction.options;
  return ComplianceTopic.options
    .map((topic) => ({
      topic,
      id: `j-compliance-${topic}`,
      rules: rows
        .filter((r) => r.topic === topic)
        .map((r, i) => ({ r, i }))
        .sort((a, b) => jurisdictions.indexOf(a.r.jurisdiction) - jurisdictions.indexOf(b.r.jurisdiction) || a.i - b.i)
        .map(({ r }) => r),
    }))
    .filter((g) => g.rules.length > 0);
}

/** Rules per jurisdiction in the schema's order, leaving out jurisdictions with none. */
export function jurisdictionCounts(rows: readonly Rule[]): { jurisdiction: JurisdictionId; count: number }[] {
  const counts = countBy(rows, (r) => r.jurisdiction, Jurisdiction.options);
  return Jurisdiction.options.filter((j) => counts[j] > 0).map((j) => ({ jurisdiction: j, count: counts[j] }));
}

// ---------------------------------------------------------------- section L: metrics

const NUMBER = new Intl.NumberFormat('en-US');

/**
 * The figure of a metric and its unit, kept apart. A number is formatted ("2,597,642"); a text value stays as the
 * data writes it, often with its unit already inside ("$15.0M across 109.6M transactions"), so the unit is never
 * glued after it. The unit "n/a" means there is none.
 */
export function metricFigure(m: Pick<Metric, 'value' | 'unit'>): { value: string; numeric: boolean; unit: string | null } {
  const numeric = typeof m.value === 'number';
  const value = numeric ? NUMBER.format(m.value as number) : String(m.value);
  const unit = m.unit.trim();
  return { value, numeric, unit: unit && unit.toLowerCase() !== 'n/a' ? unit : null };
}

// ---------------------------------------------------------------- section H: advisories

/** A CVE id (CVE-2026-34209) or a GitHub advisory id (GHSA-8x4m-qw58-3pcx). Anything else is not an advisory id. */
export function isAdvisoryId(id: string): boolean {
  return /^CVE-\d{4}-\d{4,}$/i.test(id) || /^GHSA(-[0-9a-z]{4}){3}$/i.test(id);
}

/** A one-word severity ("high", "critical") reads as a badge; a longer note stays a sentence. */
export function severityWord(severity: string | undefined): string | null {
  if (!severity) return null;
  const s = severity.trim().toLowerCase();
  return /^(critical|high|medium|moderate|low)$/.test(s) ? s : null;
}

// ---------------------------------------------------------------- identifiers inside text

export interface Segment {
  text: string;
  code?: boolean;
}

/** Mixed-case words that are names, not identifiers, although they look like PascalCase. */
const NAMES = new Set(['GitHub', 'PayPal', 'LinkedIn', 'YouTube', 'WooCommerce', 'BigCommerce', 'CoinGecko', 'DefiLlama', 'DeepMind', 'WhatsApp', 'JavaScript', 'TypeScript', 'OpenAPI', 'tRPC']);
const HTTP_METHODS = new Set(['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD']);

/** Whether a whitespace-free token (without the punctuation around it) is an identifier rather than a word. */
export function isIdentifier(token: string): boolean {
  if (token.length < 2) return false;
  if (NAMES.has(token)) return false;
  if (/^[a-z][a-z0-9+.-]*:\/\/\S*$/i.test(token)) return true; // a URL, or a bare scheme such as ipfs://
  if (/^\/[^\s/]/.test(token) && token.length > 2) return true; // a path: /supported, /.well-known/ucp
  if (/^0x[0-9a-f]{6,}$/i.test(token)) return true; // an address or a hash
  if (/^@[\w.-]+\/[\w.-]+/.test(token)) return true; // a scoped package: @x402/core
  if (/\[\]/.test(token)) return true; // keys[], services[].name
  if (/^[A-Za-z_$][\w$.]*\([^()\s]*\)$/.test(token)) return true; // a call: owner(), tokenURI(agentId)
  if (/^[a-z0-9]+(_[a-z0-9]+)+$/i.test(token) && /[a-z]/i.test(token)) return true; // snake_case
  if (/^[a-z][a-z0-9]*[A-Z][A-Za-z0-9]*$/.test(token)) return true; // camelCase: payTo, x402ExactPermit2Proxy
  if (/^[A-Z][a-z0-9]+([A-Z][a-z0-9]+)+$/.test(token)) return true; // PascalCase: NewFeedback, AuthorizationUsed
  if (token !== 'and/or' && /^[\w-]+(\/[\w.-]+)+$/.test(token) && /[a-z]/i.test(token)) return true; // owner/repo
  // A dotted name or a host (8004scan.io, ucp.version, chatgpt.com/merchants): parts of two or more characters,
  // at least one letter in the last part, and not a version number (2.0.0, v0.2.0).
  if (/^[\w-]+(\.[\w-]+)+(\/\S*)?$/.test(token)) {
    const host = token.split('/')[0]!;
    const parts = host.split('.');
    const last = parts[parts.length - 1]!;
    if (parts.every((p) => p.length >= 2) && /[a-z]/i.test(last) && !/^v?\d+(\.\d+)+$/.test(host)) return true;
  }
  return false;
}

/**
 * Splits text into runs of plain words and identifiers, so only identifier-like tokens are set as code ("GET
 * /supported", "0x8004...", "payTo") and sentences stay text. Punctuation around a token stays outside its code; an
 * HTTP method joins the path after it, and identifiers next to each other form one run. Joining every segment's
 * text gives the input back unchanged.
 */
export function identifierSegments(text: string): Segment[] {
  const tokens = text.split(/(\s+)/);
  const out: Segment[] = [];
  const push = (t: string, code: boolean) => {
    if (!t) return;
    const last = out[out.length - 1];
    if (last && Boolean(last.code) === code) last.text += t;
    else out.push(code ? { text: t, code: true } : { text: t });
  };
  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i]!;
    if (i % 2 === 1) {
      // Whitespace joins two code runs when the next word is code too; otherwise it is plain text.
      const prev = out[out.length - 1];
      const next = tokens[i + 1] ? splitToken(tokens[i + 1]!, tokens[i + 3]) : null;
      push(tok, Boolean(prev?.code && next && !next.lead && next.code));
      continue;
    }
    const parts = splitToken(tok, tokens[i + 2]);
    push(parts.lead, false);
    push(parts.core, parts.code);
    push(parts.tail, false);
  }
  return out;
}

/** A token's leading punctuation, its core and its trailing punctuation, and whether the core is code. */
function splitToken(tok: string, nextWord: string | undefined): { lead: string; core: string; tail: string; code: boolean } {
  const lead = /^["'([]*/.exec(tok)![0];
  let rest = tok.slice(lead.length);
  // Trailing sentence punctuation, keeping the closing parenthesis of a call such as owner() or tokenURI(agentId).
  let tail = '';
  for (;;) {
    const m = /[,;:.!?"')\]]$/.exec(rest);
    if (!m) break;
    const ch = m[0];
    if (ch === ')' && /\([^()]*\)$/.test(rest)) break;
    if (ch === ']' && /\[\]$/.test(rest)) break;
    tail = ch + tail;
    rest = rest.slice(0, -1);
  }
  const nextCore = nextWord ? nextWord.replace(/^["'([]*/, '').replace(/[,;:.!?"')\]]+$/, '') : '';
  const code = isIdentifier(rest) || (HTTP_METHODS.has(rest) && !tail && isIdentifier(nextCore) && /^[/h]/.test(nextCore));
  return { lead, core: rest, tail, code };
}

// ---------------------------------------------------------------- section I: checklist

/** A stable key for a checklist item, from its text (a changed item starts unchecked). */
export function checkKey(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48)
    .replace(/-+$/, '');
}
