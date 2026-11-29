/**
 * x402 playground: a 402 handshake simulator (V1 and V2), scheme and payment-flow switchers, a facilitator
 * verify and settle timeline, failure injection, an EIP-712 preview with signature recovery, a spend cap demo
 * and a base64 header codec. Everything runs in this browser with a key generated at mount; nothing is stored
 * and nothing is sent to a network. PlaygroundFrame wraps this component.
 */
import { useEffect, useId, useMemo, useState, type CSSProperties, type ReactNode } from 'react';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import { Address } from '@/components/playground/Address';
import { Bench, ControlSet } from '@/components/playground/Bench';
import { ChoiceCards } from '@/components/playground/ChoiceCards';
import { Breakable, Code, Prose } from '@/components/playground/Code';
import { useRunReport } from '@/components/playground/frame';
import type { IconName } from '@/components/playground/icons';
import { Note } from '@/components/playground/Note';
import { Mark, Outcome, type Tone } from '@/components/playground/Outcome';
import { Segmented } from '@/components/playground/Segmented';
import { Wire } from '@/components/playground/Wire';
import { decodeHeader, encodeJsonText, toJson } from './lib/base64';
import { FIXTURE_PAY_TO, FIXTURE_TOKEN, SIM_NETWORK_V2, illustrativeLabel, networkFor, type PaymentFlow, type Scheme, type Version } from './lib/fixtures';
import { reasonOf, type Check, type ErrorCode } from './lib/facilitator';
import { FLOW_ORDER_TEXT, resolveFlow } from './lib/flows';
import {
  ACTOR_LABEL,
  FAILURES,
  runSimulation,
  type Actor,
  type FailureId,
  type Outcome as SimOutcome,
  type SimResult,
  type Signing,
  type Step,
  type Wire as WireRecord,
} from './lib/simulate';
import { DEFAULT_MAX_AMOUNT_PER_PAYMENT, MAX_WHOLE_UNITS, checkSpendControls, formatAtomic, parseUsdAmount, type AmountParse, type SpendCap } from './lib/spend';
import { recoverSigner, sameAddress, tamperAmount, type TypedDataSigner } from './lib/typed-data';
import './x402.css';

type CapChoice = '$1' | '$0.10' | '$5' | 'off';

interface Options {
  version: Version;
  scheme: Scheme;
  flow: PaymentFlow;
  failure: FailureId;
  price: string;
  metered: string;
  cap: CapChoice;
}

const DEFAULTS: Options = {
  version: 2,
  scheme: 'exact',
  flow: 'authorization',
  failure: 'none',
  price: '0.01',
  metered: '0.004',
  cap: '$1',
};

const ACTORS: Actor[] = ['client', 'server', 'facilitator', 'chain'];
/** The letter that marks each lane in the mini sequences (the lane header spells each one out). */
const LANE_LETTER: Record<Actor, string> = { client: 'C', server: 'R', facilitator: 'F', chain: 'S' };

const VERSION_HINT: Record<'1' | '2', string> = {
  '2': 'PAYMENT-REQUIRED, PAYMENT-SIGNATURE, PAYMENT-RESPONSE',
  '1': 'JSON body, X-PAYMENT, X-PAYMENT-RESPONSE',
};
const SCHEME_HINT: Record<Scheme, string> = {
  exact: 'EIP-3009 transfer of one fixed amount',
  upto: 'Permit2 maximum, metered charge',
};
const FLOW_HINT: Record<PaymentFlow, string> = {
  authorization: 'verify, resource, settle',
  upfront: 'settle, resource',
  escrow: 'settle, resource, settle',
};
const FAILURE_ICON: Record<FailureId, IconName> = {
  none: 'shield',
  expired: 'clock',
  'wrong-payto': 'target',
  replay: 'repeat',
  insufficient: 'wallet',
  'facilitator-down': 'plug',
};

const CAP_OPTIONS: { value: CapChoice; label: string }[] = [
  { value: '$1', label: `${DEFAULT_MAX_AMOUNT_PER_PAYMENT} (SDK default)` },
  { value: '$0.10', label: '$0.10' },
  { value: '$5', label: '$5' },
  { value: 'off', label: 'false (no cap)' },
];

function amountError(label: string, example: string, parsed: AmountParse): string | null {
  if (parsed.ok) return null;
  return parsed.reason === 'format'
    ? `Enter the ${label} as a dollar amount, for example ${example}.`
    : `The ${label} is above the simulation limit of ${MAX_WHOLE_UNITS.toLocaleString('en-US')} whole units.`;
}

function capValue(c: CapChoice): SpendCap {
  return c === 'off' ? false : c;
}

const STATUS_TEXT: Record<Step['status'], string> = { ok: 'OK', fail: 'Failed', info: 'Note' };
const STATUS_TONE: Record<Step['status'], Tone> = { ok: 'ok', fail: 'fail', info: 'info' };

const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/**
 * The simulation's outcome title as a verdict and a code: "Refused: <reason>" keeps "Refused" as the headline
 * and the reason as the pill; "200 OK, paid" becomes "Paid" with "200 OK". Every word of the title is kept.
 */
function outcomeView(o: SimOutcome): { tone: Tone; headline: string; code?: string } {
  const tone: Tone = o.kind === 'paid' ? 'ok' : o.kind === 'unsupported' ? 'warn' : 'fail';
  const reason = /^([^:]+): (\S+)$/.exec(o.title);
  if (reason) return { tone, headline: reason[1]!, code: reason[2]! };
  const http = /^(\d{3} [A-Za-z ]+?), (.+)$/.exec(o.title);
  if (http) return { tone, headline: capitalize(http[2]!), code: http[1]! };
  return { tone, headline: o.title };
}

export default function Playground() {
  // Ephemeral key: created once per mount, held only in memory. Reset in the frame remounts and replaces it.
  const [account] = useState(() => privateKeyToAccount(generatePrivateKey()));
  const signer = useMemo<TypedDataSigner>(
    () => ({ address: account.address, signTypedData: (td) => account.signTypedData(td as Parameters<typeof account.signTypedData>[0]) }),
    [account],
  );
  const [opt, setOpt] = useState<Options>(DEFAULTS);
  const [runId, setRunId] = useState(0);
  const [result, setResult] = useState<SimResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [simError, setSimError] = useState<string | null>(null);

  const priceIn = parseUsdAmount(opt.price);
  const meteredIn = parseUsdAmount(opt.metered);
  const amount = priceIn.ok ? priceIn.atomic : null;
  const metered = meteredIn.ok ? meteredIn.atomic : null;
  const meteredNeeded = opt.scheme === 'upto';
  // One predicate for the error line and the run guard, so a result never outlives the inputs it came from.
  const blocked = amount === null || (meteredNeeded && metered === null);
  const inputError = blocked ? (amountError('price', '0.01', priceIn) ?? amountError('metered charge', '0.004', meteredIn)) : null;

  useEffect(() => {
    if (blocked) return;
    let alive = true;
    setBusy(true);
    runSimulation(
      {
        version: opt.version,
        scheme: opt.scheme,
        flow: opt.flow,
        failure: opt.failure,
        amount,
        // Only the upto paths read metered; exact runs pass the price so the type stays a string.
        metered: metered ?? amount,
        spendCap: capValue(opt.cap),
        now: Math.floor(Date.now() / 1000),
      },
      signer,
    )
      .then((r) => {
        if (!alive) return;
        setResult(r);
        setSimError(null);
      })
      .catch((e: unknown) => {
        if (!alive) return;
        // The previous timeline stays on screen; the outcome reports the error.
        setSimError(e instanceof Error ? e.message : String(e));
      })
      .finally(() => alive && setBusy(false));
    return () => {
      alive = false;
    };
  }, [opt.version, opt.scheme, opt.flow, opt.failure, opt.cap, amount, metered, blocked, signer, runId]);

  const set = <K extends keyof Options>(k: K, v: Options[K]) => setOpt((o) => ({ ...o, [k]: v }));
  const setVersion = (v: Version) =>
    setOpt((o) => (v === 1 ? { ...o, version: 1, scheme: 'exact', flow: 'authorization' } : { ...o, version: 2 }));

  const resolution = resolveFlow(opt.version, opt.scheme, opt.flow);
  const label = illustrativeLabel(opt.version);
  const failureChoice = FAILURES.find((f) => f.id === opt.failure);

  useRunReport(
    result && {
      settings: { version: opt.version, scheme: opt.scheme, paymentFlow: opt.flow, failure: opt.failure, priceUsd: opt.price, ...(meteredNeeded ? { meteredUsd: opt.metered } : {}), spendCap: capValue(opt.cap) },
      payer: account.address,
      network: networkFor(opt.version),
      outcome: result.outcome,
      steps: result.steps.map((s) => ({
        n: s.n,
        from: ACTOR_LABEL[s.from],
        to: ACTOR_LABEL[s.to],
        status: s.status,
        title: s.title,
        detail: s.detail,
        ...(s.code ? { code: reasonOf(s.code) } : {}),
      })),
      headers: result.headers,
      ...(result.balances
        ? { balances: { payerBefore: formatAtomic(result.balances.payerBefore), payerAfter: formatAtomic(result.balances.payerAfter), payToAfter: formatAtomic(result.balances.payToAfter) } }
        : {}),
    },
  );

  const view = result ? outcomeView(result.outcome) : null;
  const outcome = simError ? (
    <Outcome tone="fail" headline="The simulation stopped" detail={simError} />
  ) : busy && !result ? (
    <Outcome tone="busy" headline="Running the handshake" />
  ) : result && view ? (
    <Outcome tone={view.tone} headline={view.headline} code={view.code} detail={result.outcome.detail} stamp={runId} />
  ) : (
    <Outcome tone="idle" headline="Change a setting to run the handshake" />
  );

  const controls = (
    <form className="x4-controls" onSubmit={(e) => e.preventDefault()} aria-label="Simulation settings">
      <ControlSet title="Setup" summary={`V${opt.version}, ${opt.scheme}, ${opt.flow}`}>
        <Segmented
          showLabel
          label="Protocol version"
          value={String(opt.version) as '1' | '2'}
          options={[
            { value: '2', label: 'V2' },
            { value: '1', label: 'V1' },
          ]}
          description={VERSION_HINT[String(opt.version) as '1' | '2']}
          onChange={(v) => setVersion(v === '1' ? 1 : 2)}
        />
        <Segmented<Scheme>
          showLabel
          label="Scheme"
          value={opt.scheme}
          options={[
            { value: 'exact', label: 'exact' },
            { value: 'upto', label: 'upto', disabled: opt.version === 1 },
          ]}
          description={SCHEME_HINT[opt.scheme]}
          onChange={(v) => set('scheme', v)}
          className="x4-seg"
        />
        <Segmented<PaymentFlow>
          showLabel
          label="Payment flow"
          value={opt.flow}
          options={[
            { value: 'authorization', label: 'authorization' },
            { value: 'upfront', label: 'upfront', disabled: opt.version === 1 },
            { value: 'escrow', label: 'escrow', disabled: opt.version === 1 },
          ]}
          description={FLOW_HINT[opt.flow]}
          onChange={(v) => set('flow', v)}
          className="x4-seg"
        />
        {opt.version === 1 && <p className="x4-hint">V1 defines only the exact scheme and has no paymentFlow key.</p>}
      </ControlSet>
      <ControlSet title="Failure injection" summary={failureChoice?.label}>
        <ChoiceCards<FailureId>
          label="Failure injection"
          value={opt.failure}
          options={FAILURES.map((f) => ({ value: f.id, title: f.label, detail: f.hint, icon: FAILURE_ICON[f.id] }))}
          onChange={(v) => set('failure', v)}
        />
      </ControlSet>
      <ControlSet title="Price and spend cap" summary={`${opt.price} USD, cap ${opt.cap === 'off' ? 'false' : opt.cap}`}>
        <div className="x4-amounts">
          <TextField
            label={opt.scheme === 'upto' ? 'Maximum price (USD)' : 'Price (USD)'}
            value={opt.price}
            onChange={(v) => set('price', v)}
            note={amount !== null ? `${amount} atomic units` : undefined}
          />
          {opt.scheme === 'upto' && (
            <TextField
              label="Metered charge (USD)"
              value={opt.metered}
              onChange={(v) => set('metered', v)}
              note={metered !== null ? `${metered} atomic units` : undefined}
            />
          )}
        </div>
        <SelectField
          label={
            <>
              Spend cap (<Code>spendControls.maxAmountPerPayment</Code>)
            </>
          }
          value={opt.cap}
          onChange={(v) => set('cap', v as CapChoice)}
          options={CAP_OPTIONS}
        />
        {inputError && (
          <p className="x4-error" role="alert">
            {inputError}
          </p>
        )}
      </ControlSet>
      <button type="button" className="btn btn--primary x4-run" onClick={() => setRunId((n) => n + 1)} disabled={busy || blocked}>
        Sign again with a new nonce
      </button>
    </form>
  );

  const timeline = (
    <section className="x4-flow" aria-labelledby="x4-flow-h">
      <h3 id="x4-flow-h">Handshake timeline</h3>
      {resolution.supported ? (
        <>
          <p className="x4-order">
            Order for <Code>{opt.flow}</Code>: {FLOW_ORDER_TEXT[opt.flow]}.
          </p>
          <ul className="x4-notes">
            {resolution.notes.map((n) => (
              <li key={n}>{n}</li>
            ))}
            {resolution.simplifications.map((n) => (
              <li key={n}>
                <strong>Teaching simplification:</strong> {n}
              </li>
            ))}
          </ul>
        </>
      ) : (
        <div className="x4-unsupported">
          <p>{resolution.reason}</p>
          {resolution.sdkError && (
            <p>
              The TypeScript SDK throws when a route is configured this way: <Code>{resolution.sdkError}</Code>
            </p>
          )}
        </div>
      )}
      {result && result.steps.length > 0 && (
        <div className="x4-seq">
          <LaneHeader />
          <ol className="x4-steps" key={`${runId}-${result.steps.length}-${result.outcome.title}`}>
            {result.steps.map((s, i) => (
              <StepItem key={s.n} step={s} index={i} />
            ))}
          </ol>
        </div>
      )}
      {result?.balances && result.signing && (
        <p className="x4-balances">
          {/* As the payer's address above: shortened in the middle only where the line is too narrow, with a copy button. */}
          Payer balance {formatAtomic(result.balances.payerBefore)} to {formatAtomic(result.balances.payerAfter)} {FIXTURE_TOKEN.symbol}; payTo{' '}
          <Address value={FIXTURE_PAY_TO} id="x4-payto" what="payTo address" /> holds {formatAtomic(result.balances.payToAfter)} {FIXTURE_TOKEN.symbol}.
        </p>
      )}
    </section>
  );

  return (
    <div className="x4">
      <p className="x4-meta">
        <span className="x4-meta__item">
          Ephemeral payer <Address value={account.address} id="x4-payer" what="Payer address" />
        </span>
        <span className="x4-meta__item">
          Network <Code>{networkFor(opt.version)}</Code> (simulated chain)
        </span>
        <span className="x4-meta__item">
          Token <Code>{FIXTURE_TOKEN.symbol}</Code> fixture, {FIXTURE_TOKEN.decimals} decimals
        </span>
      </p>

      <Bench
        controlsLabel="Simulation settings"
        controls={controls}
        outcome={outcome}
        result={
          <>
            {timeline}
            <SpendPanel price={opt.price} amount={amount} cap={opt.cap} onPrice={(p) => set('price', p)} />
          </>
        }
        run={{ label: 'Sign again', onClick: () => setRunId((n) => n + 1), disabled: busy || blocked }}
        status={simError ? { tone: 'fail', text: 'The simulation stopped' } : view ? { tone: view.tone, text: view.headline } : null}
      />

      <div className="x4-tools">
        <Eip712Panel signing={result?.signing} label={label} />
        <CodecPanel headers={result?.headers ?? []} />
      </div>
    </div>
  );
}

function TextField(props: { label: string; value: string; onChange: (v: string) => void; note?: string }) {
  const id = useId();
  return (
    <div className="x4-field">
      <label htmlFor={id}>{props.label}</label>
      <input id={id} type="text" inputMode="decimal" value={props.value} onChange={(e) => props.onChange(e.target.value)} aria-describedby={props.note ? `${id}-n` : undefined} />
      {props.note && (
        <span id={`${id}-n`} className="x4-field__note">
          {props.note}
        </span>
      )}
    </div>
  );
}

function SelectField(props: { label: ReactNode; value: string; onChange: (v: string) => void; options: { value: string; label: string }[] }) {
  const id = useId();
  return (
    <div className="x4-field">
      <label htmlFor={id}>{props.label}</label>
      <select className="select" id={id} value={props.value} onChange={(e) => props.onChange(e.target.value)}>
        {props.options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </div>
  );
}

/** The lane names over the mini sequences, on the same columns (sticky under the outcome on wide screens). */
function LaneHeader() {
  return (
    <div className="x4-seq__head" aria-hidden="true">
      <span className="x4-seq__lanes">
        {ACTORS.map((a) => (
          <span key={a} className="x4-lane-key">
            {LANE_LETTER[a]}
          </span>
        ))}
      </span>
      <span className="x4-seq__legend">
        {ACTORS.map((a) => (
          <span key={a} className="x4-seq__name">
            <span className="x4-lane-key">{LANE_LETTER[a]}</span>
            {ACTOR_LABEL[a]}
          </span>
        ))}
      </span>
    </div>
  );
}

/** Lane centers in the 96-unit mini sequence: four lanes, 24 units apart. */
const laneX = (a: Actor) => 12 + 24 * ACTORS.indexOf(a);

/** One message of the sequence: 2-unit line, 8-unit nodes, an arrowhead (a cross where the step failed). */
function MiniSequence({ from, to, status }: { from: Actor; to: Actor; status: Step['status'] }) {
  const x1 = laneX(from);
  const x2 = laneX(to);
  const y = 11;
  const fail = status === 'fail';
  if (x1 === x2) {
    // A local step: a loop that leaves the lane and comes back to it.
    return (
      <svg className="x4-mini" viewBox="0 0 96 22" width="96" height="22" data-status={status}>
        <path className="x4-mini__line" d={`M${x1} ${y - 5}h7a5 5 0 0 1 0 10h-7`} />
        <circle className="x4-mini__node" cx={x1} cy={y - 5} r="4" />
        {fail ? <path className="x4-mini__cross" d={`M${x1 - 3.5} ${y + 1.5}l7 7M${x1 + 3.5} ${y + 1.5}l-7 7`} /> : <path className="x4-mini__head" d={`M${x1 + 1} ${y + 5}l6 -3.6v7.2z`} />}
      </svg>
    );
  }
  const dir = x2 > x1 ? 1 : -1;
  const end = x2 - dir * 6;
  return (
    <svg className="x4-mini" viewBox="0 0 96 22" width="96" height="22" data-status={status}>
      <line className="x4-mini__line" x1={x1} y1={y} x2={end} y2={y} />
      <circle className="x4-mini__node" cx={x1} cy={y} r="4" />
      {fail ? (
        <path className="x4-mini__cross" d={`M${x2 - 4} ${y - 4}l8 8M${x2 + 4} ${y - 4}l-8 8`} />
      ) : (
        <path className="x4-mini__head" d={`M${x2} ${y}l${-dir * 7} -4.2v8.4z`} />
      )}
    </svg>
  );
}

function StepItem({ step, index }: { step: Step; index: number }) {
  const hasMore = Boolean(step.wire || step.checks?.length || step.code);
  return (
    <li className={`x4-step x4-step--${step.status}`} style={{ '--i': index } as CSSProperties}>
      <span className="x4-step__seq" aria-hidden="true">
        <MiniSequence from={step.from} to={step.to} status={step.status} />
      </span>
      <div className="x4-step__body">
        <p className="x4-step__title">
          <span className="x4-step__n">{step.n}.</span> <Mark tone={STATUS_TONE[step.status]}>{STATUS_TEXT[step.status]}</Mark>{' '}
          {/* A reason code such as invalid_exact_evm_payload_recipient_mismatch wraps after its underscores. */}
          <strong>
            <Breakable>{step.title}</Breakable>
          </strong>
        </p>
        <p className="x4-step__route">
          {ACTOR_LABEL[step.from]}
          {step.from === step.to ? ' (local step)' : ` to ${ACTOR_LABEL[step.to]}`}
        </p>
        <p className="x4-step__detail">
          <Prose>{step.detail}</Prose>
        </p>
        {step.simplification && (
          <Note kind="simplification" tag={false}>
            {step.simplification}
          </Note>
        )}
        {step.code && <CodeNote code={step.code} />}
        {hasMore && (
          <details className="x4-more disclosure" open={step.status === 'fail'}>
            <summary>{step.wire ? 'Message and checks' : 'Checks'}</summary>
            <div className="x4-more__body">
              {step.checks && step.checks.length > 0 && <CheckList checks={step.checks} />}
              {step.wire && <WireView wire={step.wire} />}
            </div>
          </details>
        )}
      </div>
    </li>
  );
}

function CodeNote({ code }: { code: ErrorCode }) {
  const wire = reasonOf(code);
  return (
    <div className="x4-code">
      <p>
        Error string on the wire: <Code>{wire}</Code>
      </p>
      {code.spec ? (
        <p>
          Spec error list: <Code>{code.spec}</Code>
          {code.sdk !== code.spec && (
            <>
              . The TypeScript SDK returns <Code>{code.sdk}</Code> for the same case.
            </>
          )}
        </p>
      ) : (
        <p>The spec error list has no code for this case; this is the TypeScript SDK constant.</p>
      )}
    </div>
  );
}

function CheckList({ checks }: { checks: Check[] }) {
  return (
    <ul className="x4-checks" aria-label="Facilitator checks in order">
      {checks.map((c, i) => (
        <li key={`${c.label}-${i}`}>
          <Mark tone={c.ok ? 'ok' : 'fail'}>{c.ok ? 'Pass' : 'Fail'}</Mark>
          {/* Addresses and digests in a check may wrap; identifiers wrap between their parts (Code.tsx). */}
          <span>
            <Prose>{`${c.label}: ${c.detail}`}</Prose>
          </span>
        </li>
      ))}
    </ul>
  );
}

function WireView({ wire }: { wire: WireRecord }) {
  const h = wire.header;
  return (
    <Wire
      titleAs="caption"
      title={wire.caption}
      text={wire.text}
      decoded={h ? `${h.name} decoded from base64:\n${toJson(h.decoded, 2)}` : undefined}
      decodedWrap="none"
      decodeLabel={h ? `Decode ${h.name}` : undefined}
      encodedLabel="Show the raw message"
    />
  );
}

function SpendPanel({ price, amount, cap, onPrice }: { price: string; amount: string | null; cap: CapChoice; onPrice: (p: string) => void }) {
  const check = amount === null ? null : checkSpendControls(amount, capValue(cap));
  return (
    <section className="x4-panel" aria-labelledby="x4-spend-h">
      <h3 id="x4-spend-h">Spend cap demo</h3>
      <p>
        The TypeScript SDK client applies <Code>spendControls</Code> before it signs. By default it allows only assets it recognizes and caps each
        payment at <Code>{DEFAULT_MAX_AMOUNT_PER_PAYMENT}</Code> (<Code>DEFAULT_MAX_AMOUNT_PER_PAYMENT</Code> in <Code>x402Client.ts</Code>). Setting
        the cap to <Code>false</Code> removes it.
      </p>
      <Note kind="simplification">the fixture token counts as a recognized default asset, so the USD cap applies to it.</Note>
      <p className="x4-spend">
        Price {price} USD is {amount ?? 'not a valid amount'}
        {amount !== null && ' atomic units'}.{' '}
        {check && (check.allowed ? <Mark tone="ok">Allowed</Mark> : <Mark tone="fail">Rejected</Mark>)}{' '}
        {check && (check.allowed ? check.note : `Cap ${check.capAtomic} atomic units.`)}
      </p>
      {check && !check.allowed && <pre className="pg-pre x4-out">{check.error}</pre>}
      <div className="x4-row">
        <button type="button" className="btn" onClick={() => onPrice('2.50')}>
          Try a price of $2.50
        </button>
        <button type="button" className="btn" onClick={() => onPrice('0.01')}>
          Back to $0.01
        </button>
      </div>
    </section>
  );
}

function Eip712Panel({ signing, label }: { signing?: Signing; label: string }) {
  const [tamper, setTamper] = useState<{ sig: string; recovered: string } | null>(null);
  const [pending, setPending] = useState(false);
  const [tamperError, setTamperError] = useState<string | null>(null);
  const shownTamper = tamper && signing && tamper.sig === signing.signature ? tamper : null;

  const runTamper = () => {
    if (!signing) return;
    setPending(true);
    setTamperError(null);
    recoverSigner(tamperAmount(signing.typedData), signing.signature)
      .then((recovered) => setTamper({ sig: signing.signature, recovered }))
      .catch((e: unknown) => setTamperError(`Recovery failed: ${e instanceof Error ? e.message : String(e)}`))
      .finally(() => setPending(false));
  };

  return (
    <section className="x4-panel x4-712" aria-labelledby="x4-712-h">
      <h3 id="x4-712-h">EIP-712 typed data and recovery</h3>
      {!signing ? (
        <p>No signature in this run. Choose a supported scheme and flow, and keep the price under the spend cap.</p>
      ) : (
        <>
          <p className="x4-712__lead">
            The client signs <Code>{signing.typedData.primaryType}</Code> with a key generated when this playground loaded, on chain id{' '}
            <Code>{String(signing.typedData.domain.chainId)}</Code> ({SIM_NETWORK_V2}). The facilitator runs ecrecover over the same digest and compares the
            result with the payer address.
          </p>
          <div className="x4-712__grid">
            <Wire className="pg-wire--tall" titleAs="caption" title={`${label}. Key and signature are ephemeral.`} label="EIP-712 typed data" text={toJson(signing.display, 2)} wrap="none" />
            <div className="x4-712__side">
              <dl className="x4-dl">
                <dt>EIP-712 digest</dt>
                <dd>
                  <Code blob>{signing.digest}</Code>
                </dd>
                <dt>Signature (65 bytes)</dt>
                <dd>
                  <Code blob>{signing.signature}</Code>
                </dd>
                <dt>Signer</dt>
                <dd>
                  <Code blob>{signing.signer}</Code>
                </dd>
                <dt>Recovered</dt>
                <dd>
                  <Code blob>{signing.recovered}</Code> <Mark tone={signing.matches ? 'ok' : 'fail'}>{signing.matches ? 'Match' : 'No match'}</Mark>
                </dd>
              </dl>
              <div className="x4-row">
                <button type="button" className="btn" onClick={runTamper} disabled={pending}>
                  Recover after adding 1 to the amount
                </button>
              </div>
              {tamperError && (
                <p className="x4-error" role="status">
                  {tamperError}
                </p>
              )}
              {shownTamper && (
                <p aria-live="polite">
                  With the amount changed by one unit the same signature recovers <Code blob>{shownTamper.recovered}</Code>{' '}
                  <Mark tone={sameAddress(shownTamper.recovered, signing.signer) ? 'ok' : 'fail'}>{sameAddress(shownTamper.recovered, signing.signer) ? 'Match' : 'No match'}</Mark>
                  . The facilitator would report an invalid signature, so nobody can edit a signed payment.
                </p>
              )}
            </div>
          </div>
        </>
      )}
    </section>
  );
}

function CodecPanel({ headers }: { headers: { name: string; value: string }[] }) {
  const inputId = useId();
  const loadId = useId();
  const [text, setText] = useState('');
  const [out, setOut] = useState<{ ok: boolean; text: string } | null>(null);

  const decode = () => {
    const r = decodeHeader(text);
    setOut(r.ok ? { ok: true, text: r.json } : { ok: false, text: r.error });
  };
  const encode = () => {
    const r = encodeJsonText(text);
    setOut(r.ok ? { ok: true, text: r.value } : { ok: false, text: r.error });
  };

  return (
    <section className="x4-panel x4-codec" aria-labelledby="x4-codec-h">
      <h3 id="x4-codec-h">Base64 header encoder and decoder</h3>
      <p>
        x402 headers carry JSON encoded as standard base64 (UTF-8 bytes, with padding). Paste a header value to decode it, or paste JSON to encode
        it.
      </p>
      <div className="x4-codec__grid">
        <div className="x4-codec__in">
          {headers.length > 0 && (
            <div className="x4-field">
              <label htmlFor={loadId}>Load a header from this run</label>
              <select
                className="select"
                id={loadId}
                value=""
                onChange={(e) => {
                  const h = headers[Number(e.target.value)];
                  if (h) {
                    setText(h.value);
                    setOut(null);
                  }
                }}
              >
                <option value="">Choose a header</option>
                {headers.map((h, i) => (
                  <option key={`${h.name}-${i}`} value={i}>
                    {h.name}
                  </option>
                ))}
              </select>
            </div>
          )}
          <div className="x4-field">
            <label htmlFor={inputId}>Header value or JSON</label>
            <textarea id={inputId} rows={5} value={text} onChange={(e) => setText(e.target.value)} spellCheck={false} />
          </div>
          <div className="x4-row">
            <button type="button" className="btn" onClick={decode} disabled={text.trim() === ''}>
              Decode base64 to JSON
            </button>
            <button type="button" className="btn" onClick={encode} disabled={text.trim() === ''}>
              Encode JSON to base64
            </button>
          </div>
        </div>
        <div aria-live="polite" className="x4-codec__out">
          {out && (out.ok ? <pre className="pg-pre x4-out">{out.text}</pre> : <p className="x4-error">{out.text}</p>)}
        </div>
      </div>
    </section>
  );
}
