/**
 * watch.ts (`pnpm watch`). Lists what changed in the sources of research/watch.json since a date: commits, releases
 * and security advisories of the watched repositories; versions on npm, PyPI, crates.io, the Go module proxy and
 * RubyGems; IETF draft revisions; ERC status changes; and official feed items. No AI and no page edits: it only
 * reads public APIs and writes a report, so a refresh round starts from a short list of changes instead of a search.
 *
 *   pnpm watch [--since YYYY-MM-DD] [--out DIR] [--only key,key]
 *
 * --since defaults to the day of the last run recorded in DIR/state.json, else seven days ago. DIR (default .watch,
 * gitignored) receives report-<today>.md, report-<today>.json and state.json. GitHub is read through the GitHub CLI
 * when it is signed in, else with GITHUB_TOKEN, else unauthenticated (60 requests an hour, too few for a full run).
 * Never fails: a check that fails is listed under its area, and the command exits 0.
 */
import { execFile } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { promisify } from 'node:util';
import { ROOT, isMain, today } from './lib/io.ts';
import { fetchJson } from './lib/net.ts';
import {
  type AreaResult,
  type WatchArea,
  type WatchItem,
  defaultSince,
  ercStatus,
  feedItems,
  parseFeed,
  renderReport,
  validateWatchList,
  versionList,
  versionsSince,
} from './lib/watch.ts';

const run = promisify(execFile);
const UA = 'agentic-rails-atlas-watch';

interface Options {
  since?: string;
  out: string;
  only: string[];
}

function parseArgs(argv: string[]): Options {
  const opts: Options = { out: join(ROOT, '.watch'), only: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const next = argv[i + 1];
    if (a === '--since' && next) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(next)) throw new Error('--since takes YYYY-MM-DD');
      opts.since = next;
      i++;
    } else if (a === '--out' && next) {
      opts.out = resolve(next);
      i++;
    } else if (a === '--only' && next) {
      opts.only = next.split(',').map((s) => s.trim()).filter(Boolean);
      i++;
    }
  }
  return opts;
}

let ghAvailable: boolean | undefined;
async function github<T>(path: string): Promise<{ ok: boolean; data: T | null; error?: string }> {
  if (ghAvailable !== false) {
    try {
      const { stdout } = await run('gh', ['api', path], { maxBuffer: 32 * 1024 * 1024 });
      ghAvailable = true;
      return { ok: true, data: JSON.parse(stdout) as T };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (ghAvailable === undefined && /ENOENT|not logged|auth login/i.test(msg)) ghAvailable = false;
      else return { ok: false, data: null, error: msg.split('\n').find((l) => /HTTP \d{3}/.test(l)) ?? msg.split('\n')[0] };
    }
  }
  const token = process.env.GITHUB_TOKEN;
  const r = await fetchJson<T>(`https://api.github.com/${path}`, {
    headers: { 'user-agent': UA, accept: 'application/vnd.github+json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
  });
  return r.ok ? { ok: true, data: r.json } : { ok: false, data: null, error: `HTTP ${r.status}` };
}

async function checkRepo(repo: string, since: string, items: WatchItem[], errors: string[]): Promise<void> {
  const iso = `${since}T00:00:00Z`;
  const commits = await github<{ sha: string; commit: { message: string; committer: { date: string } } }[]>(`repos/${repo}/commits?since=${iso}&per_page=100`);
  if (!commits.ok) errors.push(`${repo} commits: ${commits.error}`);
  else if (commits.data?.length) {
    const subjects = commits.data.slice(0, 8).map((c) => `${c.sha.slice(0, 7)} ${c.commit.message.split('\n')[0]}`);
    const n = commits.data.length === 100 ? '100 or more' : String(commits.data.length);
    items.push({ kind: 'commits', what: `${repo}: ${n} commits on the default branch`, date: commits.data[0]?.commit.committer.date.slice(0, 10), url: `https://github.com/${repo}/commits`, detail: `newest: ${subjects.join('; ')}` });
  }
  const releases = await github<{ tag_name: string; name: string | null; published_at: string | null; html_url: string; prerelease: boolean }[]>(`repos/${repo}/releases?per_page=30`);
  if (!releases.ok) errors.push(`${repo} releases: ${releases.error}`);
  const fresh = (releases.data ?? []).filter((r) => r.published_at && r.published_at.slice(0, 10) >= since);
  if (fresh.length > 3) {
    // A busy repository releases many times a week: one line names the newest tags instead of one line each.
    const tags = fresh.slice(0, 6).map((r) => r.tag_name);
    const more = fresh.length === 30 ? ' (30 or more in all)' : fresh.length > 6 ? ` and ${fresh.length - 6} more` : '';
    items.push({ kind: 'release', what: `${repo}: ${fresh.length} releases, newest ${tags.join(', ')}${more}`, date: fresh[0]?.published_at?.slice(0, 10), url: `https://github.com/${repo}/releases` });
  } else {
    for (const r of fresh) {
      items.push({ kind: 'release', what: `${repo} ${r.tag_name}${r.prerelease ? ' (pre-release)' : ''}`, date: r.published_at?.slice(0, 10), url: r.html_url });
    }
  }
  const advisories = await github<{ ghsa_id: string; summary: string; severity: string; published_at: string | null; updated_at: string | null; html_url: string }[]>(`repos/${repo}/security-advisories?per_page=30`);
  // A repository without private vulnerability reporting answers 404: that is no advisory, not a failed check.
  if (!advisories.ok && !/404/.test(advisories.error ?? '')) errors.push(`${repo} advisories: ${advisories.error}`);
  for (const a of advisories.data ?? []) {
    const d = (a.published_at ?? '').slice(0, 10);
    const u = (a.updated_at ?? '').slice(0, 10);
    if (d >= since || u >= since) {
      items.push({ kind: 'advisory', what: `${repo} ${a.ghsa_id} (${a.severity}): ${a.summary}`, date: d >= since ? d : u, url: a.html_url, detail: d >= since ? undefined : `updated ${u}, published ${d}` });
    }
  }
}

async function checkNpm(name: string, since: string, items: WatchItem[], errors: string[]): Promise<void> {
  const r = await fetchJson<{ time?: Record<string, string>; 'dist-tags'?: { latest?: string } }>(`https://registry.npmjs.org/${name.replace('/', '%2F')}`, { headers: { 'user-agent': UA } });
  if (!r.ok || !r.json) return void errors.push(`npm ${name}: HTTP ${r.status}`);
  const versions = versionsSince(r.json.time ?? {}, since);
  if (versions.length) {
    items.push({ kind: 'version', what: `npm ${name}: ${versionList(versions)} (latest ${r.json['dist-tags']?.latest ?? 'unknown'})`, date: versions[0]?.date, url: `https://www.npmjs.com/package/${name}` });
  }
}

async function checkPypi(name: string, since: string, items: WatchItem[], errors: string[]): Promise<void> {
  const r = await fetchJson<{ info: { version: string }; releases: Record<string, { upload_time_iso_8601: string }[]> }>(`https://pypi.org/pypi/${name}/json`, { headers: { 'user-agent': UA } });
  if (!r.ok || !r.json) return void errors.push(`PyPI ${name}: HTTP ${r.status}`);
  const times: Record<string, string> = {};
  for (const [v, files] of Object.entries(r.json.releases)) if (files[0]) times[v] = files[0].upload_time_iso_8601;
  const versions = versionsSince(times, since);
  if (versions.length) items.push({ kind: 'version', what: `PyPI ${name}: ${versionList(versions)} (latest ${r.json.info.version})`, date: versions[0]?.date, url: `https://pypi.org/project/${name}/` });
}

async function checkCrate(name: string, since: string, items: WatchItem[], errors: string[]): Promise<void> {
  const r = await fetchJson<{ versions: { num: string; created_at: string }[] }>(`https://crates.io/api/v1/crates/${name}/versions`, { headers: { 'user-agent': UA } });
  if (!r.ok || !r.json) return void errors.push(`crates.io ${name}: HTTP ${r.status}`);
  const versions = versionsSince(Object.fromEntries(r.json.versions.map((v) => [v.num, v.created_at])), since);
  if (versions.length) items.push({ kind: 'version', what: `crates.io ${name}: ${versionList(versions)}`, date: versions[0]?.date, url: `https://crates.io/crates/${name}` });
}

async function checkGo(mod: string, since: string, items: WatchItem[], errors: string[]): Promise<void> {
  const r = await fetchJson<{ Version: string; Time: string }>(`https://proxy.golang.org/${mod}/@latest`, { headers: { 'user-agent': UA } });
  if (!r.ok || !r.json) return void errors.push(`Go ${mod}: HTTP ${r.status}`);
  if (r.json.Time.slice(0, 10) >= since) items.push({ kind: 'version', what: `Go ${mod}: latest ${r.json.Version}`, date: r.json.Time.slice(0, 10), url: `https://pkg.go.dev/${mod}` });
}

async function checkGem(name: string, since: string, items: WatchItem[], errors: string[]): Promise<void> {
  const r = await fetchJson<{ number: string; created_at: string }[]>(`https://rubygems.org/api/v1/versions/${name}.json`, { headers: { 'user-agent': UA } });
  if (!r.ok || !r.json) return void errors.push(`RubyGems ${name}: HTTP ${r.status}`);
  const versions = versionsSince(Object.fromEntries(r.json.map((v) => [v.number, v.created_at])), since);
  if (versions.length) items.push({ kind: 'version', what: `RubyGems ${name}: ${versionList(versions)}`, date: versions[0]?.date, url: `https://rubygems.org/gems/${name}` });
}

async function checkDraft(name: string, since: string, items: WatchItem[], errors: string[]): Promise<void> {
  const r = await fetchJson<{ rev: string; time: string; state?: string; title?: string }>(`https://datatracker.ietf.org/doc/${name}/doc.json`, { headers: { 'user-agent': UA } });
  if (!r.ok || !r.json) return void errors.push(`IETF ${name}: HTTP ${r.status}`);
  if (r.json.time.slice(0, 10) >= since) items.push({ kind: 'draft', what: `${name}-${r.json.rev}${r.json.state ? ` (${r.json.state})` : ''}`, date: r.json.time.slice(0, 10), url: `https://datatracker.ietf.org/doc/${name}/` });
}

async function checkErc(n: number, since: string, items: WatchItem[], errors: string[]): Promise<void> {
  const path = `ERCS/erc-${n}.md`;
  const commits = await github<{ sha: string; commit: { message: string; committer: { date: string } } }[]>(`repos/ethereum/ERCs/commits?path=${path}&since=${since}T00:00:00Z&per_page=20`);
  if (!commits.ok) return void errors.push(`ERC-${n}: ${commits.error}`);
  if (!commits.data?.length) return;
  const file = await fetchJson(`https://raw.githubusercontent.com/ethereum/ERCs/master/${path}`, { headers: { 'user-agent': UA, accept: 'text/plain' } });
  const status = file.ok ? ercStatus(file.text) || 'unknown' : `unread (HTTP ${file.status})`;
  items.push({ kind: 'erc', what: `ERC-${n}: ${commits.data.length} commits, status now ${status}`, date: commits.data[0]?.commit.committer.date.slice(0, 10), url: `https://github.com/ethereum/ERCs/commits/master/${path}`, detail: commits.data.slice(0, 5).map((c) => c.commit.message.split('\n')[0]).join('; ') });
}

async function checkArea(area: WatchArea, since: string): Promise<AreaResult> {
  const items: WatchItem[] = [];
  const errors: string[] = [];
  const jobs: Promise<void>[] = [];
  for (const r of area.repos ?? []) jobs.push(checkRepo(r, since, items, errors));
  for (const p of area.npm ?? []) jobs.push(checkNpm(p, since, items, errors));
  for (const p of area.pypi ?? []) jobs.push(checkPypi(p, since, items, errors));
  for (const p of area.crates ?? []) jobs.push(checkCrate(p, since, items, errors));
  for (const p of area.go ?? []) jobs.push(checkGo(p, since, items, errors));
  for (const p of area.gems ?? []) jobs.push(checkGem(p, since, items, errors));
  for (const d of area.drafts ?? []) jobs.push(checkDraft(d, since, items, errors));
  for (const n of area.ercs ?? []) jobs.push(checkErc(n, since, items, errors));
  for (const f of area.feeds ?? []) {
    jobs.push(
      fetchJson(f.url, { headers: { 'user-agent': UA, accept: 'application/rss+xml, application/atom+xml, application/xml, text/xml' } }).then((r) => {
        if (!r.ok) errors.push(`feed ${f.label}: HTTP ${r.status}`);
        else items.push(...feedItems(parseFeed(r.text), f, since));
      }),
    );
  }
  await Promise.all(jobs);
  return { key: area.key, label: area.label, items, errors: errors.sort(), manual: area.manual ?? [] };
}

export async function watch(argv: string[]): Promise<AreaResult[]> {
  const opts = parseArgs(argv);
  const list = validateWatchList(JSON.parse(readFileSync(join(ROOT, 'research', 'watch.json'), 'utf8')));
  const statePath = join(opts.out, 'state.json');
  const state = existsSync(statePath) ? (JSON.parse(readFileSync(statePath, 'utf8')) as { lastRun?: string }) : {};
  const day = today();
  const since = opts.since ?? defaultSince(day, state.lastRun);
  const areas = list.areas.filter((a) => !opts.only.length || opts.only.includes(a.key));
  console.log(`watch: ${areas.length} areas, changes dated ${since} to ${day}`);
  const results: AreaResult[] = [];
  for (const area of areas) {
    const r = await checkArea(area, since);
    console.log(`  ${area.key}: ${r.items.length} items${r.errors.length ? `, ${r.errors.length} checks failed` : ''}`);
    results.push(r);
  }
  mkdirSync(opts.out, { recursive: true });
  const md = join(opts.out, `report-${day}.md`);
  writeFileSync(md, renderReport(results, since, day), 'utf8');
  writeFileSync(join(opts.out, `report-${day}.json`), `${JSON.stringify({ since, today: day, results }, null, 2)}\n`, 'utf8');
  if (!opts.only.length) writeFileSync(statePath, `${JSON.stringify({ lastRun: new Date().toISOString() }, null, 2)}\n`, 'utf8');
  console.log(`watch: report written to ${md}`);
  return results;
}

if (isMain(import.meta.url)) {
  watch(process.argv.slice(2)).catch((err: unknown) => {
    console.error(`watch: ${err instanceof Error ? err.message : String(err)}`);
  });
}
