/**
 * ERC-8004 playground: a registration file builder with a local schema derived from the spec text, a global id
 * composer, a reputation aggregator that mirrors the contract's getSummary math, and an EIP-712 setAgentWallet
 * preview with the deadline checks. The new wallet key is generated at mount and held in memory only; no RPC,
 * no wallet connection. PlaygroundFrame wraps this component.
 */
import { useId, useMemo, useState, type ReactNode } from 'react';
import type { Address, Hex } from 'viem';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import { Bench, ControlSet } from '@/components/playground/Bench';
import { Check } from '@/components/playground/Check';
import { ChoiceCards } from '@/components/playground/ChoiceCards';
import { Code } from '@/components/playground/Code';
import { useRunReport } from '@/components/playground/frame';
import type { IconName } from '@/components/playground/icons';
import { Note } from '@/components/playground/Note';
import { Outcome } from '@/components/playground/Outcome';
import { ScrollRegion } from '@/components/playground/ScrollRegion';
import { Segmented } from '@/components/playground/Segmented';
import { Tabs } from '@/components/playground/Tabs';
import {
  FIXTURE_IDENTITY_REGISTRY,
  ILLUSTRATIVE,
  LISTED_ADDRESSES,
  MAX_DEADLINE_DELAY_SECONDS,
  REGISTRATION_TYPE,
  SIM_CHAIN_ID,
  SIM_NAMESPACE,
  TRUST_EXAMPLES,
} from './lib/fixtures';
import {
  REGISTRATION_SCHEMA,
  SCHEMA_LABEL,
  classifyAgentUri,
  composeGlobalId,
  fromDataUri,
  toDataUri,
  validateRegistrationText,
  type Issue,
} from './lib/registration';
import {
  DEFAULT_SCENARIO,
  buildScenario,
  fixtureAddress,
  formatFixed,
  getSummary,
  giveFeedback,
  hasMatchingProof,
  revokeFeedback,
  weightedSummary,
  type RegistryState,
  type Reviewer,
  type ScenarioOptions,
} from './lib/reputation';
import { AGENT_WALLET_TYPE_STRING, agentWalletTypedData, checkSetAgentWallet, type SetWalletResult } from './lib/wallet';
import './erc-8004.css';

/** Lets a scrollable <pre> take keyboard focus (axe: scrollable-region-focusable). */
const SCROLL_TAB = 0;

type Tab = 'registration' | 'reputation' | 'wallet';
const TABS: [Tab, string][] = [
  ['registration', 'Registration file and global id'],
  ['reputation', 'Reputation aggregator'],
  ['wallet', 'Agent wallet signature'],
];

interface Service {
  name: string;
  endpoint: string;
  version: string;
}

interface RegForm {
  name: string;
  description: string;
  image: string;
  x402Support: boolean;
  active: boolean;
  services: Service[];
  trust: string[];
}

const REG_DEFAULTS: RegForm = {
  name: 'Sim Weather Agent',
  description: 'Answers weather questions for a fixed price per call. Fixture agent for this simulation.',
  image: 'https://agent.example/sim-weather.png',
  x402Support: true,
  active: true,
  services: [
    { name: 'web', endpoint: 'https://agent.example/', version: '' },
    { name: 'A2A', endpoint: 'https://agent.example/.well-known/agent-card.json', version: '0.3.0' },
    { name: 'MCP', endpoint: 'https://mcp.agent.example/', version: '2025-06-18' },
  ],
  trust: ['reputation'],
};

type Breakage = 'none' | 'type' | 'x402' | 'registry' | 'endpoint';
const BREAKAGES: [Breakage, string][] = [
  ['none', 'No change'],
  ['type', 'Wrong type value'],
  ['x402', 'x402Support as a string'],
  ['registry', 'agentRegistry without the address'],
  ['endpoint', 'Service without an endpoint'],
];

const BREAKAGE_ICON: Record<Breakage, IconName> = { none: 'shield', type: 'edit', x402: 'edit', registry: 'target', endpoint: 'plug' };

function buildFile(f: RegForm, entry: { agentId: number; agentRegistry: string } | null, breakage: Breakage): Record<string, unknown> {
  const services = f.services.map((s, i) => {
    const out: Record<string, string> = { name: s.name };
    if (!(breakage === 'endpoint' && i === 0)) out.endpoint = s.endpoint;
    if (s.version) out.version = s.version;
    return out;
  });
  const registrations = entry
    ? [{ agentId: entry.agentId, agentRegistry: breakage === 'registry' ? `${SIM_NAMESPACE}:${SIM_CHAIN_ID}` : entry.agentRegistry }]
    : [];
  return {
    type: breakage === 'type' ? 'registration-v1' : REGISTRATION_TYPE,
    name: f.name,
    description: f.description,
    image: f.image,
    services,
    x402Support: breakage === 'x402' ? String(f.x402Support) : f.x402Support,
    active: f.active,
    registrations,
    ...(f.trust.length ? { supportedTrust: f.trust } : {}),
  };
}

function Field({ label, children, note }: { label: string; children: (id: string) => ReactNode; note?: string }) {
  const id = useId();
  return (
    <div className="e8-field">
      <label htmlFor={id}>{label}</label>
      {children(id)}
      {note && <span className="e8-tag">{note}</span>}
    </div>
  );
}

function Issues({ issues }: { issues: Issue[] }) {
  if (!issues.length) return <p className="e8-out e8-out--ok">Valid against the derived schema. No warnings.</p>;
  return (
    <ul className="e8-issues">
      {issues.map((i, n) => (
        <li key={n} className={`e8-out e8-out--${i.level === 'error' ? 'fail' : 'warn'}`}>
          <strong>{i.level === 'error' ? 'Error' : i.level === 'warning' ? 'Warning' : 'Note'}</strong> <Code>{i.path}</Code>: {i.message}
        </li>
      ))}
    </ul>
  );
}

function RegistrationPanel({ say, active }: { say: (s: string) => void; active: boolean }) {
  const [form, setForm] = useState<RegForm>(REG_DEFAULTS);
  const [gid, setGid] = useState({ namespace: SIM_NAMESPACE, chainId: String(SIM_CHAIN_ID), identityRegistry: FIXTURE_IDENTITY_REGISTRY as string, agentId: '7' });
  const [breakage, setBreakage] = useState<Breakage>('none');
  const [override, setOverride] = useState<string | null>(null);
  const [scheme, setScheme] = useState<'data' | 'ipfs' | 'https'>('data');
  const [decoded, setDecoded] = useState(false);

  const global = composeGlobalId(gid);
  const file = useMemo(() => buildFile(form, global.registrationEntry, breakage), [form, global.registrationEntry, breakage]);
  const generated = JSON.stringify(file, null, 2);
  const text = override ?? generated;
  const validation = validateRegistrationText(text);
  const errors = validation.issues.filter((i) => i.level === 'error').length;

  const parsedForUri = ((): unknown => {
    try {
      return JSON.parse(text);
    } catch {
      return null;
    }
  })();
  const agentUri =
    scheme === 'data'
      ? parsedForUri === null
        ? ''
        : toDataUri(parsedForUri)
      : scheme === 'ipfs'
        ? 'ipfs://bafy-sim-registration-file'
        : 'https://agent.example/agent-registration.json';
  const uriCheck = agentUri ? classifyAgentUri(agentUri) : null;

  const set = <K extends keyof RegForm>(k: K, v: RegForm[K]) => {
    setOverride(null);
    setForm((f) => ({ ...f, [k]: v }));
  };
  const setService = (i: number, k: keyof Service, v: string) =>
    set(
      'services',
      form.services.map((s, n) => (n === i ? { ...s, [k]: v } : s)),
    );

  const breakageLabel = BREAKAGES.find(([v]) => v === breakage)?.[1] ?? breakage;
  useRunReport(
    { globalId: global.ok ? { agentRegistry: global.agentRegistry, agentId: global.agentId } : null, breakage, valid: validation.ok, issues: validation.issues, agentURI: agentUri },
    active,
  );

  return (
    <Bench
      controlsLabel="Global id, registration file and agentURI"
      status={{ tone: validation.ok ? 'ok' : 'fail', text: validation.ok ? 'Valid' : `${errors} error${errors === 1 ? '' : 's'}` }}
      controls={
        <>
          <ControlSet title="Global id composer" summary={global.ok ? `agentId ${global.agentId}` : 'Not valid'}>
            <p className="e8-note">
              An agent is identified by its registry string <Code>{'{namespace}:{chainId}:{identityRegistry}'}</Code> plus its <Code>agentId</Code>, the ERC-721 tokenId. The registry hands out ids in order, so you cannot pick one on a real
              chain.
            </p>
            <div className="e8-grid2">
              <Field label="Namespace">{(id) => <input id={id} type="text" value={gid.namespace} onChange={(e) => setGid({ ...gid, namespace: e.target.value })} />}</Field>
              <Field label="Chain id" note="Simulated chain id">
                {(id) => <input id={id} type="text" value={gid.chainId} onChange={(e) => setGid({ ...gid, chainId: e.target.value })} />}
              </Field>
            </div>
            <Field label="Identity Registry address" note="Fixture address">
              {(id) => <input id={id} type="text" value={gid.identityRegistry} onChange={(e) => setGid({ ...gid, identityRegistry: e.target.value })} />}
            </Field>
            <Field label="agentId">{(id) => <input id={id} type="text" value={gid.agentId} onChange={(e) => setGid({ ...gid, agentId: e.target.value })} />}</Field>
          </ControlSet>
          <ControlSet title="Registration file builder" summary={`${form.services.length} services`}>
            <Field label="name">{(id) => <input id={id} type="text" value={form.name} onChange={(e) => set('name', e.target.value)} />}</Field>
            <Field label="image">{(id) => <input id={id} type="text" value={form.image} onChange={(e) => set('image', e.target.value)} />}</Field>
            <div className="e8-checks">
              <Check label={<Code>x402Support</Code>} checked={form.x402Support} onChange={(on) => set('x402Support', on)} />
              <Check label={<Code>active</Code>} checked={form.active} onChange={(on) => set('active', on)} />
            </div>
            <Field label="description">{(id) => <textarea id={id} rows={2} value={form.description} onChange={(e) => set('description', e.target.value)} />}</Field>
            <fieldset className="e8-group">
              <legend>services</legend>
              {form.services.map((s, i) => (
                <div className="e8-service" key={i}>
                  <Field label={`Service ${i + 1} name`}>{(id) => <input id={id} type="text" value={s.name} onChange={(e) => setService(i, 'name', e.target.value)} />}</Field>
                  <Field label="endpoint">{(id) => <input id={id} type="text" value={s.endpoint} onChange={(e) => setService(i, 'endpoint', e.target.value)} />}</Field>
                  <Field label="version (optional)">{(id) => <input id={id} type="text" value={s.version} onChange={(e) => setService(i, 'version', e.target.value)} />}</Field>
                  <button type="button" className="btn btn--ghost btn--sm" onClick={() => set('services', form.services.filter((_, n) => n !== i))}>
                    Remove service {i + 1}
                  </button>
                </div>
              ))}
              <button type="button" className="btn btn--sm" onClick={() => set('services', [...form.services, { name: 'email', endpoint: 'agent@agent.example', version: '' }])}>
                Add a service
              </button>
            </fieldset>
            <fieldset className="e8-group">
              <legend>
                <Code>supportedTrust</Code> (optional)
              </legend>
              {TRUST_EXAMPLES.map((t) => (
                <Check key={t} label={t} checked={form.trust.includes(t)} onChange={(on) => set('trust', on ? [...form.trust, t] : form.trust.filter((x) => x !== t))} />
              ))}
            </fieldset>
          </ControlSet>
          <ControlSet title="Break the file on purpose" summary={breakageLabel}>
            <ChoiceCards<Breakage>
              label="Break the file on purpose"
              value={breakage}
              options={BREAKAGES.map(([v, l]) => ({ value: v, title: l, icon: BREAKAGE_ICON[v] }))}
              onChange={(v) => {
                setOverride(null);
                setBreakage(v);
                say(`File changed: ${BREAKAGES.find(([b]) => b === v)?.[1] ?? v}.`);
              }}
            />
          </ControlSet>
          <ControlSet title="Where the file lives" summary={scheme}>
            <Segmented<'data' | 'ipfs' | 'https'>
              label="agentURI scheme"
              value={scheme}
              options={[
                { value: 'data', label: 'Data URI' },
                { value: 'ipfs', label: 'IPFS' },
                { value: 'https', label: 'HTTPS' },
              ]}
              description={scheme === 'data' ? 'Fully on-chain base64 data URI' : undefined}
              onChange={setScheme}
            />
          </ControlSet>
        </>
      }
      outcome={
        <Outcome tone={validation.ok ? 'ok' : 'fail'} headline={validation.ok ? 'Valid' : `${errors} error${errors === 1 ? '' : 's'}`} detail={`Against a local schema (${SCHEMA_LABEL}).`} />
      }
      result={
        <>
          {global.ok ? (
            <p className="e8-out e8-out--ok">
              agentRegistry <Code>{global.agentRegistry}</Code>, agentId <Code>{String(global.agentId)}</Code>
            </p>
          ) : (
            <ul className="e8-issues">
              {global.errors.map((e) => (
                <li key={e} className="e8-out e8-out--fail">
                  {e}
                </li>
              ))}
            </ul>
          )}
          <details className="disclosure e8-more">
            <summary>Listed deployment addresses (text only, never called)</summary>
            <p>
              From the contracts README as of {LISTED_ADDRESSES.asOf}: every listed mainnet uses Identity <Code blob>{LISTED_ADDRESSES.mainnetIdentity}</Code> and Reputation <Code blob>{LISTED_ADDRESSES.mainnetReputation}</Code>; testnets use
              Identity <Code blob>{LISTED_ADDRESSES.testnetIdentity}</Code> and Reputation <Code blob>{LISTED_ADDRESSES.testnetReputation}</Code>. This simulation never sends anything to them.
            </p>
          </details>
          <Field label="Registration file JSON (you can edit it)" note={ILLUSTRATIVE}>
            {(id) => (
              <textarea
                id={id}
                className="e8-json"
                rows={14}
                wrap="off"
                value={text}
                spellCheck={false}
                onChange={(e) => setOverride(e.target.value)}
                onBlur={() => say(validation.ok ? 'Registration file is valid against the local schema.' : `Registration file has ${errors} error${errors === 1 ? '' : 's'} against the local schema.`)}
              />
            )}
          </Field>
          {override !== null && (
            <button type="button" className="btn btn--sm" onClick={() => setOverride(null)}>
              Discard edits and rebuild from the form
            </button>
          )}
          <Issues issues={validation.issues} />
          <Note kind="simplification">
            the text gives the structure as an example. This page treats x402Support and active as required, as the protocol page does; the best-practices guide treats active as optional.
          </Note>
          <details className="disclosure e8-more">
            <summary>Show the derived JSON Schema</summary>
            <pre tabIndex={SCROLL_TAB} aria-label="Derived JSON Schema">
              {JSON.stringify(REGISTRATION_SCHEMA, null, 2)}
            </pre>
          </details>
          <h3>agentURI</h3>
          {agentUri ? (
            <>
              <p className="e8-tag">{ILLUSTRATIVE}</p>
              <pre tabIndex={SCROLL_TAB} className={scheme === 'data' && !decoded ? 'e8-blob' : undefined} aria-label={scheme === 'data' && decoded ? 'agentURI, decoded' : 'agentURI'}>
                {scheme === 'data' && decoded ? JSON.stringify(fromDataUri(agentUri), null, 2) : agentUri}
              </pre>
              {scheme === 'data' && (
                <button type="button" className="btn btn--sm" aria-pressed={decoded} onClick={() => setDecoded((d) => !d)}>
                  {decoded ? 'Show the encoded URI' : 'Decode the data URI'}
                </button>
              )}
              {uriCheck?.issue && <Issues issues={[uriCheck.issue]} />}
              {scheme !== 'data' && (
                <Note kind="simplification">
                  the IPFS and HTTPS URIs are placeholders; nothing is uploaded or fetched. With HTTPS, a service domain can be proven by serving a matching registrations entry at /.well-known/agent-registration.json.
                </Note>
              )}
            </>
          ) : (
            <p className="e8-out e8-out--fail">Fix the JSON to build a data URI.</p>
          )}
        </>
      }
    />
  );
}

type Trust = 'all' | 'honest' | 'custom' | 'none';

function proofLabel(state: RegistryState, e: RegistryState['entries'][number]): string {
  if (!e.file?.proofOfPayment) return 'None';
  return hasMatchingProof(e, state.agentWallet) ? 'Paid the agent wallet' : 'Paid another address';
}

function ReputationPanel({ say, active }: { say: (s: string) => void; active: boolean }) {
  const [opt, setOptRaw] = useState<ScenarioOptions>(DEFAULT_SCENARIO);
  const [scenario, setScenario] = useState(() => buildScenario(DEFAULT_SCENARIO));
  const [current, setState] = useState<RegistryState>(scenario.state);
  const [trust, setTrust] = useState<Trust>('honest');
  const [custom, setCustom] = useState<Address[]>([]);
  const [tag1, setTag1] = useState('starred');
  const [unpaidWeight, setUnpaidWeight] = useState(0.2);
  const [log, setLog] = useState<string[]>([]);

  // A new scenario rebuilds the registry from scratch.
  const setOpt = (o: ScenarioOptions) => {
    const next = buildScenario(o);
    setOptRaw(o);
    setScenario(next);
    setState(next.state);
    setCustom([]);
    say(`Scenario rebuilt: ${o.honest} honest client${o.honest === 1 ? '' : 's'}, ${o.sybils} sybil reviewer${o.sybils === 1 ? '' : 's'}, ${next.state.entries.length} feedback entries.`);
  };
  const reviewers: Reviewer[] = scenario.reviewers;
  const byAddr = new Map(reviewers.map((r) => [r.address, r]));
  const all = reviewers.map((r) => r.address);
  const list: Address[] =
    trust === 'all' ? all : trust === 'honest' ? reviewers.filter((r) => r.kind === 'honest').map((r) => r.address) : trust === 'custom' ? custom : [];

  const trusted = getSummary(current, list, tag1);
  const everyone = getSummary(current, all, tag1);
  const weighted = weightedSummary(current, trust === 'none' ? null : list, tag1, { paid: 1, unpaid: unpaidWeight });

  const note = (s: string) => {
    setLog((l) => [s, ...l].slice(0, 6));
    say(s);
  };
  const revoke = (client: Address, idx: number) => {
    const r = revokeFeedback(current, client, idx);
    if (r.ok) setState(r.value);
    note(r.ok ? `${byAddr.get(client)?.label ?? client} revoked feedback ${idx}.` : `revokeFeedback reverted: "${r.revert}".`);
  };
  const selfFeedback = (who: 'owner' | 'operator') => {
    const sender = who === 'owner' ? current.owner : current.operators[0]!;
    const r = giveFeedback(current, { sender, value: 100n, valueDecimals: 0, tag1: 'starred' });
    note(r.ok ? 'Feedback stored.' : `giveFeedback from the ${who} reverted: "${r.revert}".`);
  };
  const fmt = (r: ReturnType<typeof getSummary>) =>
    r.ok ? (
      <>
        count <Code>{r.value.count.toString()}</Code>, summaryValue <Code>{r.value.summaryValue.toString()}</Code>, summaryValueDecimals <Code>{String(r.value.summaryValueDecimals)}</Code> (reads as{' '}
        {formatFixed(r.value.summaryValue, r.value.summaryValueDecimals)})
      </>
    ) : (
      <>
        reverted with <Code>{`"${r.revert}"`}</Code>
      </>
    );
  const trustLabel = { honest: 'Trusted clients only', all: 'Every client', custom: 'Custom list', none: 'Empty list' }[trust];
  useRunReport(
    {
    scenario: opt,
    clientAddresses: trust,
    tag1,
    getSummary: trusted.ok ? { count: trusted.value.count.toString(), summaryValue: trusted.value.summaryValue.toString(), summaryValueDecimals: trusted.value.summaryValueDecimals } : { reverted: trusted.revert },
    log,
    },
    active,
  );

  return (
    <>
      <p className="e8-lead">
        Agent {current.agentId} on the simulated chain collects feedback. Honest clients paid the agent wallet and attach a proofOfPayment to their feedback file. Sybil reviewers are free addresses run by one person. Pick whose feedback{' '}
        <Code>getSummary</Code> may count.
      </p>
      <Bench
        controlsLabel="Scenario and getSummary inputs"
        status={{ tone: trusted.ok ? 'ok' : 'fail', text: trusted.ok ? `Mean ${formatFixed(trusted.value.summaryValue, trusted.value.summaryValueDecimals)}` : 'Reverted' }}
        controls={
          <>
            <ControlSet title="Scenario" summary={`${opt.honest} honest, ${opt.sybils} sybil`}>
              <Field label={`Honest clients: ${opt.honest}`}>{(id) => <input id={id} type="range" min={0} max={8} value={opt.honest} onChange={(e) => setOpt({ ...opt, honest: Number(e.target.value) })} />}</Field>
              <Field label={`Sybil reviewers: ${opt.sybils}`}>{(id) => <input id={id} type="range" min={0} max={20} value={opt.sybils} onChange={(e) => setOpt({ ...opt, sybils: Number(e.target.value) })} />}</Field>
              <Field label="Sybil goal">
                {(id) => (
                  <select className="select" id={id} value={opt.sybilMode} onChange={(e) => setOpt({ ...opt, sybilMode: e.target.value as ScenarioOptions['sybilMode'] })}>
                    <option value="boost">Boost: post 100</option>
                    <option value="smear">Smear: post 0</option>
                  </select>
                )}
              </Field>
              <Check label="Sybils attach a proof of payment to their own address" checked={opt.sybilFakeProof} onChange={(on) => setOpt({ ...opt, sybilFakeProof: on })} />
              <Check label="Add a watchtower reachable ping" checked={opt.watchtower} onChange={(on) => setOpt({ ...opt, watchtower: on })} />
            </ControlSet>
            <ControlSet title="getSummary inputs" summary={`${trustLabel}, ${tag1 || 'no filter'}`} defaultOpen>
              <Field label="clientAddresses passed to getSummary">
                {(id) => (
                  <select className="select" id={id} value={trust} onChange={(e) => setTrust(e.target.value as Trust)}>
                    <option value="honest">Trusted clients only (the honest ones)</option>
                    <option value="all">Every client from getClients</option>
                    <option value="custom">Custom (tick rows below)</option>
                    <option value="none">Empty list</option>
                  </select>
                )}
              </Field>
              <Field label="tag1 filter">
                {(id) => (
                  <select className="select" id={id} value={tag1} onChange={(e) => setTag1(e.target.value)}>
                    <option value="starred">starred</option>
                    <option value="reachable">reachable</option>
                    <option value="">No filter (empty string)</option>
                  </select>
                )}
              </Field>
              <Field label={`Off-chain weight of feedback without a matching proof: ${unpaidWeight}`}>
                {(id) => (
                  <input
                    id={id}
                    type="range"
                    min={0}
                    max={1}
                    step={0.1}
                    value={unpaidWeight}
                    onChange={(e) => {
                      const w = Number(e.target.value);
                      setUnpaidWeight(w);
                      const m = weightedSummary(current, trust === 'none' ? null : list, tag1, { paid: 1, unpaid: w });
                      say(`Unpaid weight ${w}: weighted mean ${m.mean === null ? 'has no entries' : m.mean.toFixed(2)}.`);
                    }}
                  />
                )}
              </Field>
            </ControlSet>
            <ControlSet title="Feedback the registry refuses" fold={false}>
              <div className="e8-ops">
                <button type="button" className="btn" onClick={() => selfFeedback('owner')}>
                  Try feedback from the agent owner
                </button>
                <button type="button" className="btn" onClick={() => selfFeedback('operator')}>
                  Try feedback from an operator
                </button>
              </div>
            </ControlSet>
          </>
        }
        outcome={
          <Outcome
            tone={trusted.ok ? 'ok' : 'fail'}
            headline={trusted.ok ? `Mean ${formatFixed(trusted.value.summaryValue, trusted.value.summaryValueDecimals)}` : 'getSummary reverted'}
            code={trusted.ok ? `count ${trusted.value.count.toString()}` : `"${trusted.revert}"`}
            detail="getSummary over the clients in your list."
            live={false}
          />
        }
        result={
          <>
            <div className="e8-results">
              <p className={`e8-out e8-out--${trusted.ok ? 'ok' : 'fail'}`}>
                <strong>getSummary with your list:</strong> {fmt(trusted)}
              </p>
              <p className="e8-out e8-out--warn">
                <strong>getSummary with every client:</strong> {fmt(everyone)}
              </p>
              <p className="e8-out">
                <strong>Off-chain weighted mean:</strong>{' '}
                {weighted.mean === null ? 'no entries count' : `${weighted.mean.toFixed(2)} over ${weighted.count} entries (weight total ${weighted.weightTotal.toFixed(1)})`}
                {trust === 'none' ? ', over every client' : ', over your list'}
              </p>
              <Note kind="simplification">
                the weighting runs off chain. The registry stores only value, valueDecimals, tag1, tag2 and the revoked flag; the proofOfPayment lives in the feedback file and nothing checks it. A real indexer would look the transaction up on the
                chain.
              </Note>
            </div>
            {!tag1 && opt.watchtower && <p className="e8-out e8-out--warn">With no tag filter, a reachable ping of 1 is averaged together with 0 to 100 star ratings. Tags carry the meaning of a value.</p>}
            <ScrollRegion label="Feedback entries table">
              <table>
                <caption className="e8-tag">Feedback entries ({ILLUSTRATIVE})</caption>
                <thead>
                  <tr>
                    {trust === 'custom' && <th scope="col">In list</th>}
                    <th scope="col">Client</th>
                    <th scope="col">feedbackIndex</th>
                    <th scope="col">value</th>
                    <th scope="col">valueDecimals</th>
                    <th scope="col">tag1</th>
                    <th scope="col">Revoked</th>
                    <th scope="col">proofOfPayment (off chain)</th>
                    <th scope="col">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {current.entries.map((e) => {
                    const r = byAddr.get(e.client);
                    const label = r?.label ?? e.client;
                    return (
                      <tr key={`${e.client}-${e.feedbackIndex}`}>
                        {trust === 'custom' && (
                          <td>
                            <input
                              type="checkbox"
                              aria-label={`Include ${label}`}
                              checked={custom.includes(e.client)}
                              onChange={(ev) => setCustom((c) => (ev.target.checked ? [...c, e.client] : c.filter((x) => x !== e.client)))}
                            />
                          </td>
                        )}
                        <td className="e8-nowrap">
                          {label} <code title={e.client}>{`${e.client.slice(0, 6)}..${e.client.slice(-4)}`}</code>
                        </td>
                        <td>{e.feedbackIndex}</td>
                        <td>{e.value.toString()}</td>
                        <td>{e.valueDecimals}</td>
                        <td>{e.tag1 || '(empty)'}</td>
                        <td>{e.isRevoked ? 'Yes' : 'No'}</td>
                        <td>{proofLabel(current, e)}</td>
                        <td>
                          <button type="button" className="btn btn--sm" onClick={() => revoke(e.client, e.feedbackIndex)}>
                            Revoke as {label}
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </ScrollRegion>
            {log.length > 0 && (
              <ul className="e8-log">
                {log.map((l, i) => (
                  <li key={i}>{l}</li>
                ))}
              </ul>
            )}
            <details className="disclosure e8-more">
              <summary>How getSummary computes the numbers</summary>
              <p>
                The contract loops over your client list in order (a repeated address is counted twice), skips revoked entries and entries whose tag differs from a non-empty filter, scales each value to 18 decimals, divides the sum by the count
                (dropping the remainder toward zero) and scales the result to the valueDecimals used most often, the lowest on a tie. An empty list reverts.
              </p>
            </details>
          </>
        }
      />
    </>
  );
}

type Caller = 'owner' | 'operator' | 'stranger';

function WalletPanel({ say, active }: { say: (s: string) => void; active: boolean }) {
  // Ephemeral key for the new agent wallet: created once per mount, held only in memory.
  const [wallet] = useState(() => privateKeyToAccount(generatePrivateKey()));
  const owner = fixtureAddress('owner');
  const [deadlineIn, setDeadlineIn] = useState(120);
  const [delay, setDelay] = useState(10);
  const [caller, setCaller] = useState<Caller>('owner');
  const [transferred, setTransferred] = useState(false);
  const [signed, setSigned] = useState<{ signature: Hex; deadline: bigint; signedAt: bigint } | null>(null);
  const [result, setResult] = useState<SetWalletResult | null>(null);
  const [showDecoded, setShowDecoded] = useState(true);

  const sign = async () => {
    const signedAt = BigInt(Math.floor(Date.now() / 1000));
    const deadline = signedAt + BigInt(deadlineIn);
    const signature = await wallet.signTypedData(agentWalletTypedData({ agentId: 7n, newWallet: wallet.address, owner, deadline }));
    setSigned({ signature, deadline, signedAt });
    setResult(null);
    say('Signed AgentWalletSet with the new wallet key.');
  };
  const submit = async () => {
    if (!signed) return;
    const currentOwner = transferred ? fixtureAddress('owner', 2) : owner;
    const sender = caller === 'owner' ? currentOwner : caller === 'operator' ? fixtureAddress('operator') : fixtureAddress('honest', 9);
    const r = await checkSetAgentWallet({
      sender,
      owner: currentOwner,
      // A transfer clears the token approval, and setApprovalForAll is keyed by the old owner,
      // so the old owner's operator is not authorized for the new owner.
      operators: transferred ? [] : [fixtureAddress('operator')],
      agentId: 7n,
      newWallet: wallet.address,
      deadline: signed.deadline,
      signature: signed.signature,
      now: signed.signedAt + BigInt(delay),
    });
    setResult(r);
    say(r.ok ? 'setAgentWallet succeeded.' : `setAgentWallet reverted: "${r.revert}".`);
  };
  const td = signed ? agentWalletTypedData({ agentId: 7n, newWallet: wallet.address, owner, deadline: signed.deadline }) : null;
  useRunReport(signed && { deadlineSeconds: deadlineIn, delaySeconds: delay, caller, transferred, signature: signed.signature, result: result && (result.ok ? { ok: true } : { ok: false, revert: result.revert }) }, active);

  return (
    <>
      <p className="e8-lead">
        At registration, agentWallet is the owner&apos;s address. To point it at another wallet, that wallet signs EIP-712 typed data <Code>{AGENT_WALLET_TYPE_STRING}</Code> under the domain ERC8004IdentityRegistry version 1, and the owner or an
        operator submits the signature with a deadline at most {MAX_DEADLINE_DELAY_SECONDS / 60} minutes ahead.
      </p>
      <Bench
        controlsLabel="Sign and submit"
        run={signed ? { label: 'Submit', onClick: () => void submit() } : { label: 'Sign', onClick: () => void sign() }}
        status={result ? { tone: result.ok ? 'ok' : 'fail', text: result.ok ? 'Accepted' : 'Reverted' } : signed ? { tone: 'info', text: 'Signed' } : null}
        controls={
          <>
            <ControlSet title="1. Sign with the new wallet" summary={`deadline ${deadlineIn} s`} defaultOpen>
              <Field label="Deadline, seconds after signing">
                {(id) => (
                  <select className="select" id={id} value={deadlineIn} onChange={(e) => setDeadlineIn(Number(e.target.value))}>
                    <option value={120}>120 (within the limit)</option>
                    <option value={300}>300 (the limit)</option>
                    <option value={900}>900 (too far)</option>
                  </select>
                )}
              </Field>
              <button type="button" className="btn btn--primary" onClick={() => void sign()}>
                Sign with the new wallet
              </button>
            </ControlSet>
            {signed && (
              <ControlSet title="2. Submit setAgentWallet" summary={`${caller}, ${delay} s`} defaultOpen>
                <Field label={`Seconds until the transaction is mined: ${delay}`}>{(id) => <input id={id} type="range" min={0} max={1200} step={10} value={delay} onChange={(e) => setDelay(Number(e.target.value))} />}</Field>
                <Field label="Who calls setAgentWallet">
                  {(id) => (
                    <select className="select" id={id} value={caller} onChange={(e) => setCaller(e.target.value as Caller)}>
                      <option value="owner">The owner</option>
                      <option value="operator">An approved operator</option>
                      <option value="stranger">Someone else</option>
                    </select>
                  )}
                </Field>
                <Check label="Transfer the agent to a new owner before submitting" checked={transferred} onChange={setTransferred} />
                <button type="button" className="btn btn--primary" onClick={() => void submit()}>
                  Submit setAgentWallet
                </button>
              </ControlSet>
            )}
          </>
        }
        outcome={
          result ? (
            <Outcome tone={result.ok ? 'ok' : 'fail'} headline={result.ok ? 'Accepted' : 'Reverted'} code={result.ok ? undefined : `"${result.revert}"`} detail={result.ok ? `agentWallet is now ${wallet.address}.` : undefined} />
          ) : signed ? (
            <Outcome tone="info" headline="Signed, not submitted" detail="Choose who submits it and when, then submit setAgentWallet." />
          ) : (
            <Outcome tone="idle" headline="Not signed yet" />
          )
        }
        result={
          <>
            <p>
              New wallet (key generated in this browser): <Code blob>{wallet.address}</Code>. Owner (fixture): <Code blob>{owner}</Code>.
            </p>
            {td && signed && (
              <>
                <p className="e8-tag">{ILLUSTRATIVE}</p>
                <pre tabIndex={SCROLL_TAB} className={showDecoded ? undefined : 'e8-blob'} aria-label={showDecoded ? 'AgentWalletSet typed data' : 'Signature bytes'}>
                  {showDecoded ? JSON.stringify(td, (_k, v: unknown) => (typeof v === 'bigint' ? v.toString() : v), 2) : signed.signature}
                </pre>
                <button type="button" className="btn btn--sm" aria-pressed={!showDecoded} onClick={() => setShowDecoded((d) => !d)}>
                  {showDecoded ? 'Show the signature bytes' : 'Show the typed data'}
                </button>
              </>
            )}
            {result && (
              <div>
                <p className={`e8-out e8-out--${result.ok ? 'ok' : 'fail'}`}>
                  {result.ok ? (
                    <>Accepted. agentWallet is now {wallet.address}.</>
                  ) : (
                    <>
                      Reverted with <Code>{`"${result.revert}"`}</Code>.
                    </>
                  )}
                  {result.recovered && (
                    <>
                      {' '}
                      Recovered signer <Code blob>{result.recovered}</Code>.
                    </>
                  )}
                </p>
                {transferred && !result.ok && result.revert === 'invalid wallet sig' && (
                  <p className="e8-tag">The digest includes the current owner, so a signature made for the old owner no longer matches. A transfer also clears agentWallet.</p>
                )}
              </div>
            )}
            <Note kind="simplification">
              the clock is simulated from your device time plus the delay above. There is no smart contract wallet, so the ERC-1271 fallback is skipped and a failed recovery ends in &quot;invalid wallet sig&quot;. Nothing is broadcast.
            </Note>
          </>
        }
      />
    </>
  );
}

export default function Playground() {
  const [tab, setTab] = useState<Tab>('registration');
  const [announce, setAnnounce] = useState('');
  const panels: Record<Tab, ReactNode> = {
    registration: <RegistrationPanel say={setAnnounce} active={tab === 'registration'} />,
    reputation: <ReputationPanel say={setAnnounce} active={tab === 'reputation'} />,
    wallet: <WalletPanel say={setAnnounce} active={tab === 'wallet'} />,
  };
  return (
    <div className="e8">
      {/* Every panel stays mounted; a hidden panel keeps its edited JSON, scenario and generated key. */}
      <Tabs<Tab> label="Simulator" idPrefix="e8" value={tab} onChange={setTab} tabs={TABS.map(([id, label]) => ({ id, label, content: panels[id] }))} panelClassName="e8-panel" />
      <p className="e8-sr" aria-live="polite">
        {announce}
      </p>
    </div>
  );
}
