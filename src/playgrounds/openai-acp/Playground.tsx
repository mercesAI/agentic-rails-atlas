import { useMemo, useRef, useState, type ReactNode } from 'react';
import './acp.css';
import { Bench, ControlSet } from '@/components/playground/Bench';
import { Check } from '@/components/playground/Check';
import { ChoiceCards, type ChoiceOption } from '@/components/playground/ChoiceCards';
import { Code } from '@/components/playground/Code';
import { useRunReport } from '@/components/playground/frame';
import { Icon } from '@/components/playground/icons';
import { Note } from '@/components/playground/Note';
import { NumberField } from '@/components/playground/NumberField';
import { Mark, Outcome, type Tone } from '@/components/playground/Outcome';
import { Segmented } from '@/components/playground/Segmented';
import { ScrollRegion } from '@/components/playground/ScrollRegion';
import { StatusTrail } from '@/components/playground/StatusTrail';
import { TabList } from '@/components/playground/Tabs';
import { Wire } from '@/components/playground/Wire';
import { bytesToHex } from '@/lib/playground/bytes';
import { pretty } from '@/lib/playground/util';
import { TRANSITIONS, computeTotals, transitionsFor, type Basis, type Session } from './lib/checkout';
import { NO_CODE_NOTE, buildDelegateRequest, type TokenRecord } from './lib/delegate';
import { ADDRESS, CATALOG, DISCOVERY, HANDLERS, MERCHANT_ID, OTHER_MERCHANT_ID, SESSION_TTL_MS, SHIPPING, T0, BUYER } from './lib/fixtures';
import { DISCOVERY_PATH, discoveryFor, selectHandlers, validateDiscovery } from './lib/handlers';
import { RETENTION_MS } from './lib/idempotency';
import {
  DELEGATE_PATH,
  buildRequest,
  cancelBody,
  completeBody,
  createBody,
  updateBody,
  type CartLine,
  type Op,
  type Req,
} from './lib/requests';
import {
  applyEvent,
  handle,
  holdInFlight,
  newServer,
  tick,
  type CompleteMode,
  type ServerState,
} from './lib/server';
import { LATEST, SPEC_VERSIONS, STATUSES, exampleLabel, type Exchange, type SpecVersion } from './lib/types';
import {
  WEBHOOK_PATH,
  TOLERANCE_SECONDS,
  generateSecret,
  orderEvent,
  signWebhook,
  signedPayload,
  verifyWebhook,
  type VerifyResult,
} from './lib/webhook';

type Tab = 'checkout' | 'delegate' | 'webhook' | 'idempotency' | 'handlers';
const TABS: { id: Tab; label: string }[] = [
  { id: 'checkout', label: '1. Checkout session' },
  { id: 'delegate', label: '2. Delegate payment allowance' },
  { id: 'webhook', label: '3. Webhook signature' },
  { id: 'idempotency', label: '4. Idempotency' },
  { id: 'handlers', label: '5. Discovery and handlers' },
];

const BASIS_TEXT: Record<Basis, string> = {
  spec: 'stated in the spec',
  implied: 'implied by the RFC text',
  inferred: 'inferred from the status name or schema, not stated',
};

interface LogEntry {
  n: number;
  version: SpecVersion;
  exchange?: Exchange;
  event?: string;
}

function renderHeaders(h: Record<string, string>): string {
  return Object.entries(h)
    .map(([k, v]) => `${k}: ${v}`)
    .join('\n');
}

function renderRequest(ex: Exchange): string {
  const head = `${ex.method} ${ex.path} HTTP/1.1\n${renderHeaders(ex.requestHeaders)}`;
  return ex.requestBody === undefined ? head : `${head}\n\n${pretty(ex.requestBody)}`;
}

function renderResponse(ex: Exchange): string {
  const status = ex.status === '4XX' ? '4XX (the spec names a status class, not one code)' : String(ex.status);
  const head = `HTTP/1.1 ${status}\n${renderHeaders(ex.responseHeaders)}`;
  return ex.responseBody === undefined || ex.responseBody === null ? head : `${head}\n\n${pretty(ex.responseBody)}`;
}

type WebhookFault = 'none' | 'tamper' | 'wrong_secret' | 'no_header' | 'malformed';
const WEBHOOK_FAULTS: ChoiceOption<WebhookFault>[] = [
  { value: 'none', title: 'Nothing, send it as signed', icon: 'shield' },
  { value: 'tamper', title: 'Tamper with the body after signing', icon: 'edit' },
  { value: 'wrong_secret', title: 'Receiver holds a different secret', icon: 'key' },
  { value: 'no_header', title: 'Leave out Merchant-Signature', icon: 'plug' },
  { value: 'malformed', title: 'Send a malformed header', icon: 'bolt' },
];

/** What the last action did, for the outcome plate and the live line. */
interface Said {
  text: string;
  tone: Tone;
  headline: string;
  code?: string;
}

/** The outcome of a request: its HTTP status as the code, accepted under 400. */
function saidFor(ex: Exchange | undefined, text: string): Said {
  if (!ex) return { text, tone: 'info', headline: 'Done' };
  const ok = typeof ex.status === 'number' && ex.status < 400;
  return { text, tone: ok ? 'ok' : 'fail', headline: ok ? 'Accepted' : 'Refused', code: String(ex.status) };
}

const fmtTime = (ms: number) => new Date(ms).toISOString().replace('.000Z', 'Z');
const orderIdOf = (s?: Session) => (s?.order?.id as string | undefined) ?? 'none';

export default function OpenAiAcpPlayground() {
  const [tab, setTab] = useState<Tab>('checkout');
  const [version, setVersion] = useState<SpecVersion>(LATEST);
  const [server, setServer] = useState<ServerState>(() => newServer(LATEST));
  const [now, setNow] = useState(T0);
  const [log, setLog] = useState<LogEntry[]>([]);
  const [currentId, setCurrentId] = useState<string | null>(null);
  const [tokenId, setTokenId] = useState<string | null>(null);
  const [said, say] = useState<Said>({ text: 'Create a checkout session to start.', tone: 'idle', headline: 'Simulation ready' });
  const seq = useRef(1);

  const [cart, setCart] = useState<Record<string, number>>({ item_trail_mug: 1 });
  const [mode, setMode] = useState<CompleteMode>('immediate');
  const [handlerId, setHandlerId] = useState('card_tokenized');
  const [withAuth, setWithAuth] = useState(false);
  const [cancelReason, setCancelReason] = useState('');
  const [agentNames, setAgentNames] = useState<string[]>(['dev.acp.tokenized.card', 'dev.acp.seller_backed.saved_card']);
  const [discoveryText, setDiscoveryText] = useState(() => pretty(DISCOVERY));

  const [dMax, setDMax] = useState<number | null>(null);
  const [dMerchant, setDMerchant] = useState<'self' | 'other'>('self');
  const [dSession, setDSession] = useState<'current' | 'other'>('current');
  const [dLife, setDLife] = useState(15);

  const [secret] = useState(() => generateSecret());
  const [wKind, setWKind] = useState<'order_create' | 'order_update'>('order_create');
  const [wStatus, setWStatus] = useState('created');
  const [wInject, setWInject] = useState<WebhookFault>('none');
  const [wDelay, setWDelay] = useState(0);
  const [wResult, setWResult] = useState<{
    header?: string;
    sent: string;
    received: string;
    t: number;
    receiverNow: number;
    result: VerifyResult;
  } | null>(null);

  const [iKey, setIKey] = useState('idem_demo_001');
  const [iRuns, setIRuns] = useState<{ label: string; status: string; code: string; replayed: boolean }[]>([]);

  const session: Session | undefined = currentId ? server.sessions[currentId] : undefined;
  const total = session ? computeTotals(session).total : 2484;
  const newer = version === '2026-04-17';
  const token: TokenRecord | undefined = tokenId ? server.tokens[tokenId] : undefined;
  const selection = useMemo(() => selectHandlers(agentNames), [agentNames]);
  const discoveryCheck = useMemo(() => {
    try {
      return validateDiscovery(JSON.parse(discoveryText));
    } catch {
      return ['The text is not valid JSON.'];
    }
  }, [discoveryText]);

  const cartLines = (): CartLine[] =>
    CATALOG.filter((c) => (cart[c.id] ?? 0) > 0).map((c) => ({ id: c.id, quantity: newer ? 1 : (cart[c.id] ?? 1) }));
  const otherItems = (): CartLine[] => {
    const only = cartLines();
    const socksOnly = only.length === 1 && only[0]!.id === 'item_wool_socks';
    return [{ id: socksOnly ? 'item_trail_mug' : 'item_wool_socks', quantity: 1 }];
  };
  const nextKey = () => `idem_${String(seq.current++).padStart(3, '0')}`;
  const reqId = () => `req_${String(seq.current).padStart(3, '0')}`;

  /** Run several requests in order against local state, then commit once. */
  function run(steps: (Req | ((st: ServerState) => Req | null))[], summary?: (last: Exchange, st: ServerState) => string) {
    let st = server;
    const entries: LogEntry[] = [];
    let last: Exchange | undefined;
    let id = currentId;
    let tok = tokenId;
    for (const step of steps) {
      const req = typeof step === 'function' ? step(st) : step;
      if (!req) continue;
      const r = handle(st, req, now);
      st = r.state;
      last = r.exchange;
      entries.push({ n: 0, version, exchange: r.exchange });
      const body = r.exchange.responseBody as { id?: string } | undefined;
      if (r.exchange.status === 201 && body?.id) {
        if (req.path === DELEGATE_PATH) tok = body.id;
        else if (req.path === '/checkout_sessions') id = body.id;
      }
    }
    commit(st, entries, last ? (summary ? summary(last, st) : describe(last)) : '', id, tok);
    return { st, last };
  }

  function commit(st: ServerState, entries: LogEntry[], msg: string, id = currentId, tok = tokenId) {
    setServer(st);
    setCurrentId(id);
    setTokenId(tok);
    setLog((l) => {
      let n = l.length ? l[0]!.n : 0;
      const added = entries.map((e) => ({ ...e, n: ++n })).reverse();
      return [...added, ...l].slice(0, 40);
    });
    if (msg) say(saidFor(entries.length ? entries[entries.length - 1]!.exchange : undefined, msg));
  }

  function describe(ex: Exchange): string {
    const body = ex.responseBody as { status?: string; code?: string } | undefined;
    const tail = body?.status ? ` Session status ${body.status}.` : body?.code ? ` Error code ${body.code}.` : '';
    return `${ex.method} ${ex.path} returned ${ex.status}.${tail}`;
  }

  function event(text: string, headline = 'Event') {
    setLog((l) => [{ n: (l[0]?.n ?? 0) + 1, version, event: text }, ...l].slice(0, 40));
    say({ text, tone: 'info', headline });
  }

  function switchVersion(v: SpecVersion) {
    setVersion(v);
    setServer(newServer(v));
    setCurrentId(null);
    setTokenId(null);
    setLog([]);
    setIRuns([]);
    setMode('immediate');
    setWResult(null);
    setNow(T0);
    say({ text: `Switched to spec version ${v}. The merchant, log and clock were reset.`, tone: 'idle', headline: `Spec version ${v}` });
  }

  function advance(ms: number, label: string) {
    const to = now + ms;
    setNow(to);
    const r = tick(server, to);
    setServer(r.state);
    const text = `Clock moved ${label}. ${r.expired.length ? `Session ${r.expired.join(', ')} expired (inferred transition, no API call).` : 'No session expired.'}`;
    event(text, 'Clock moved');
  }

  // Operations.
  const op = (o: Op, body?: unknown, key = true) =>
    buildRequest(version, o, { sessionId: currentId ?? undefined, key: key && o !== 'get' ? nextKey() : undefined, requestId: reqId(), body });
  const completeReq = (tok: string | null) =>
    op('complete', completeBody(version, { token: tok ?? 'vt_fixture_missing', handlerId, authOutcome: withAuth && newer ? 'authenticated' : undefined }));
  const delegateReq = (over?: { maxAmount?: number; merchantId?: string; sessionId?: string; lifeMin?: number }) =>
    op(
      'delegate',
      buildDelegateRequest({
        maxAmount: over?.maxAmount ?? dMax ?? total,
        currency: 'usd',
        checkoutSessionId: over?.sessionId ?? (dSession === 'current' ? (currentId ?? 'cs_fixture_none') : 'cs_fixture_other'),
        merchantId: over?.merchantId ?? (dMerchant === 'self' ? MERCHANT_ID : OTHER_MERCHANT_ID),
        expiresAtMs: now + (over?.lifeMin ?? dLife) * 60_000,
      }),
    );
  const addDetails = () =>
    op('update', updateBody(version, { buyer: { first_name: BUYER.first_name, last_name: BUYER.last_name, email: BUYER.email }, address: ADDRESS, optionId: SHIPPING.id }));

  function setMode_(m: CompleteMode) {
    setMode(m);
    setServer((s) => ({ ...s, completeMode: m }));
  }

  async function sendWebhook() {
    const sessionId = currentId ?? 'cs_fixture_demo';
    const sent = JSON.stringify(orderEvent(wKind, sessionId, wStatus));
    const t = Math.floor(now / 1000);
    let header: string | undefined = await signWebhook(secret, sent, t);
    let received = sent;
    let key = secret;
    if (wInject === 'tamper') received = sent.replace(`"status":"${wStatus}"`, `"status":"${wStatus === 'canceled' ? 'completed' : 'canceled'}"`);
    if (wInject === 'wrong_secret') key = generateSecret();
    if (wInject === 'no_header') header = undefined;
    if (wInject === 'malformed') header = `v1=${header?.split('v1=')[1] ?? ''}`;
    const receiverNow = t + wDelay;
    const result = await verifyWebhook({ header, rawBody: received, secret: key, nowSeconds: receiverNow, requestId: 'req_wh_001' });
    setWResult({ header, sent, received, t, receiverNow, result });
    say(
      result.ok
        ? { text: 'Receiver accepted the webhook with 200.', tone: 'ok', headline: 'Webhook verified', code: '200' }
        : { text: `Receiver rejected the webhook with 401, reason ${result.reason}.`, tone: 'fail', headline: 'Webhook rejected', code: '401' },
    );
  }

  function idemSend(label: string, o: { key?: string; items?: CartLine[]; hold?: boolean; later?: number }) {
    const items = o.items ?? cartLines();
    const req = buildRequest(version, 'create', { key: o.key, requestId: reqId(), body: createBody(version, items) });
    let st = server;
    const at = now + (o.later ?? 0);
    if (o.later) setNow(at);
    if (o.hold) st = holdInFlight(st, req, at);
    const r = handle(st, req, at);
    const body = r.exchange.responseBody as { id?: string; code?: string } | undefined;
    const id = r.exchange.status === 201 && body?.id ? body.id : currentId;
    commit(r.state, [{ n: 0, version, exchange: r.exchange }], describe(r.exchange), id);
    setIRuns((x) => [...x, { label, status: String(r.exchange.status), code: body?.code ?? (r.exchange.responseHeaders['Idempotent-Replayed'] ? 'replayed response' : 'new request'), replayed: r.exchange.responseHeaders['Idempotent-Replayed'] === 'true' }]);
  }

  const status = session?.status;
  const outgoing = status ? transitionsFor(version, status) : [];
  const usableHandlers = selection.usable;
  const injectLabel = WEBHOOK_FAULTS.find((f) => f.value === wInject)?.title ?? wInject;

  useRunReport(
    log.length > 0 && {
      specVersion: version,
      clock: fmtTime(now),
      session: session ? { id: session.id, status: session.status, total, order: orderIdOf(session) } : null,
      token: token ? { id: token.id, used: token.used, allowance: token.allowance } : null,
      log: log.map((e) => (e.exchange ? { n: e.n, request: `${e.exchange.method} ${e.exchange.path}`, status: String(e.exchange.status), response: e.exchange.responseBody ?? null } : { n: e.n, event: e.event })),
    },
  );

  const versionSet = (
    <ControlSet title="Spec version and clock" summary={`${version}, ${fmtTime(now)}`} defaultOpen>
      <Segmented label="Spec version" value={version} onChange={switchVersion} options={SPEC_VERSIONS.map((v) => ({ value: v, label: `${v} (${STATUSES[v].length} statuses)` }))} />
      <p className="acp-label">
        Simulated clock: <Code>{fmtTime(now)}</Code>
      </p>
      <div className="acp-row">
        <button type="button" className="btn btn--sm" onClick={() => advance(5 * 60_000, 'forward 5 minutes')}>
          Clock +5 min
        </button>
        <button type="button" className="btn btn--sm" onClick={() => advance(20 * 60_000, 'forward 20 minutes')}>
          Clock +20 min
        </button>
        <button type="button" className="btn btn--sm" onClick={() => advance(RETENTION_MS, 'forward 24 hours')}>
          Clock +24 h
        </button>
      </div>
    </ControlSet>
  );

  const controls: Record<Tab, ReactNode> = {
    checkout: (
      <>
        <ControlSet title="Cart" summary={`${cartLines().length} item(s)`}>
          <div className="acp-cart">
            {CATALOG.map((c) => (
              <div key={c.id} className="acp-cart__row">
                <Check label={`${c.name} (${(c.unit_amount / 100).toFixed(2)} usd)`} checked={(cart[c.id] ?? 0) > 0} onChange={(on) => setCart({ ...cart, [c.id]: on ? 1 : 0 })} />
                {!newer && (cart[c.id] ?? 0) > 0 && (
                  <NumberField stepper label="Quantity" name={`quantity of ${c.name}`} min={1} max={5} value={cart[c.id]} onChange={(v) => setCart({ ...cart, [c.id]: Math.max(1, v ?? 1) })} />
                )}
              </div>
            ))}
          </div>
          {newer && <Note kind="simplification">In 2026-04-17 the create request holds Item objects, and the schema Item has no quantity property. The fixture merchant uses quantity 1.</Note>}
        </ControlSet>
        <ControlSet title="Merchant behavior" summary={mode}>
          <label className="acp-field">
            <span className="acp-field__label">When complete succeeds, the merchant answers with</span>
            <select className="select" value={mode} onChange={(e) => setMode_(e.target.value as CompleteMode)}>
              <option value="immediate">completed with an order</option>
              {newer && <option value="complete_in_progress">complete_in_progress (inferred)</option>}
              {newer && <option value="pending_approval">pending_approval (inferred)</option>}
              <option value="in_progress">in_progress (inferred)</option>
            </select>
          </label>
          {newer && (
            <label className="acp-field">
              <span className="acp-field__label">
                Payment handler (<Code>handler_id</Code>)
              </span>
              <select className="select" value={handlerId} onChange={(e) => setHandlerId(e.target.value)}>
                {HANDLERS.map((h) => (
                  <option key={h.id} value={h.id}>
                    {h.id}
                    {usableHandlers.some((u) => u.id === h.id) ? '' : ' (agent did not declare it)'}
                  </option>
                ))}
              </select>
            </label>
          )}
          {newer && <Check label="Send" code="authentication_result" hint="(authenticated) on complete" checked={withAuth} onChange={setWithAuth} />}
          {newer && (
            <label className="acp-field">
              <span className="acp-field__label">
                Cancel reason (<Code>intent_trace.reason_code</Code>)
              </span>
              <select className="select" value={cancelReason} onChange={(e) => setCancelReason(e.target.value)}>
                <option value="">none</option>
                <option value="price_sensitivity">price_sensitivity</option>
                <option value="shipping_cost">shipping_cost</option>
                <option value="other">other</option>
              </select>
            </label>
          )}
        </ControlSet>
        <ControlSet title="Operations" fold={false}>
          <div className="acp-ops" role="group" aria-label="Checkout operations">
            <button type="button" className="btn btn--primary" onClick={() => run([op('create', createBody(version, cartLines()))])}>
              Create session
            </button>
            <button type="button" className="btn" disabled={!session} onClick={() => run([addDetails()])}>
              Update: buyer, address, shipping
            </button>
            <button type="button" className="btn" disabled={!session} onClick={() => run([op('update', updateBody(version, { items: cartLines() }))])}>
              Update: use the cart items
            </button>
            <button type="button" className="btn" disabled={!session} onClick={() => run([op('get')])}>
              Get session
            </button>
            <button type="button" className="btn" disabled={!session} onClick={() => run([delegateReq({ maxAmount: total, merchantId: MERCHANT_ID, sessionId: currentId ?? undefined, lifeMin: 15 })])}>
              Delegate payment (valid allowance)
            </button>
            <button type="button" className="btn" disabled={!session} onClick={() => run([completeReq(tokenId)])}>
              Complete with the last token
            </button>
            <button type="button" className="btn" disabled={!session} onClick={() => run([op('cancel', cancelBody(version, cancelReason || undefined))])}>
              Cancel
            </button>
          </div>
        </ControlSet>
      </>
    ),
    delegate: (
      <>
        <ControlSet title="Allowance to request" summary={`max ${dMax ?? total}, ${dMerchant === 'self' ? 'this merchant' : 'other merchant'}`}>
          <p className="acp-label">
            <Code>reason</Code> is always <Code>one_time</Code>, the only value the schema allows. <Code>currency</Code> is <Code>usd</Code>.
          </p>
          <NumberField className="acp-field" label={`max_amount (minor units${session ? `; session total is ${total}` : ''})`} min={0} value={dMax ?? total} onChange={setDMax} />
          <label className="acp-field">
            <span className="acp-field__label">merchant_id</span>
            <select className="select" value={dMerchant} onChange={(e) => setDMerchant(e.target.value as 'self' | 'other')}>
              <option value="self">{MERCHANT_ID} (this merchant)</option>
              <option value="other">{OTHER_MERCHANT_ID} (a different merchant)</option>
            </select>
          </label>
          <label className="acp-field">
            <span className="acp-field__label">checkout_session_id</span>
            <select className="select" value={dSession} onChange={(e) => setDSession(e.target.value as 'current' | 'other')}>
              <option value="current">the current session</option>
              <option value="other">cs_fixture_other (a different session)</option>
            </select>
          </label>
          <NumberField stepper className="acp-field" label="Lifetime in minutes (sets expires_at)" name="the lifetime in minutes" min={1} value={dLife} onChange={(v) => setDLife(Math.max(1, v ?? 1))} />
          <div className="acp-presets" role="group" aria-label="Allowance presets">
            <button type="button" className="btn btn--sm" onClick={() => { setDMax(Math.max(0, total - 1)); setDMerchant('self'); setDSession('current'); setDLife(15); }}>
              Preset: exceed max_amount
            </button>
            <button type="button" className="btn btn--sm" onClick={() => { setDMax(null); setDMerchant('other'); setDSession('current'); setDLife(15); }}>
              Preset: wrong merchant
            </button>
            <button type="button" className="btn btn--sm" onClick={() => { setDMax(null); setDMerchant('self'); setDSession('other'); setDLife(15); }}>
              Preset: wrong session
            </button>
            <button type="button" className="btn btn--sm" onClick={() => { setDMax(null); setDMerchant('self'); setDSession('current'); setDLife(5); }}>
              Preset: short life (then move the clock +20 min)
            </button>
            <button type="button" className="btn btn--sm" onClick={() => { setDMax(null); setDMerchant('self'); setDSession('current'); setDLife(15); }}>
              Preset: valid allowance
            </button>
          </div>
        </ControlSet>
        <ControlSet title="Steps" fold={false}>
          <div className="acp-ops" role="group" aria-label="Delegated token steps">
            <button type="button" className="btn btn--primary" onClick={() => run([delegateReq()])}>
              1. Create the delegated token
            </button>
            <button type="button" className="btn" disabled={!session || !tokenId} onClick={() => run([completeReq(tokenId)])}>
              2. Present it at complete
            </button>
            <button
              type="button"
              className="btn"
              disabled={!tokenId}
              onClick={() =>
                run([
                  op('create', createBody(version, cartLines())),
                  (st) => {
                    const ids = Object.keys(st.sessions);
                    const id = ids[ids.length - 1];
                    return id ? buildRequest(version, 'update', { sessionId: id, key: nextKey(), body: updateBody(version, { buyer: BUYER, address: ADDRESS, optionId: SHIPPING.id }) }) : null;
                  },
                  (st) => {
                    const ids = Object.keys(st.sessions);
                    const id = ids[ids.length - 1];
                    return id ? buildRequest(version, 'complete', { sessionId: id, key: nextKey(), body: completeBody(version, { token: tokenId ?? '', handlerId, authOutcome: withAuth && newer ? 'authenticated' : undefined }) }) : null;
                  },
                ])
              }
            >
              3. Present it again on a new session
            </button>
          </div>
          <p className="acp-label">Step 3 shows reuse of a one_time token. It is also a different session, so both rules can fire.</p>
        </ControlSet>
      </>
    ),
    webhook: (
      <>
        <ControlSet title="Event to sign" summary={`${wKind}, ${wStatus}`}>
          <label className="acp-field">
            <span className="acp-field__label">type</span>
            <select
              className="select"
              value={wKind}
              onChange={(e) => {
                const k = e.target.value as 'order_create' | 'order_update';
                setWKind(k);
                setWStatus(k === 'order_create' ? 'created' : 'shipped');
              }}
            >
              <option value="order_create">order_create</option>
              <option value="order_update">order_update</option>
            </select>
          </label>
          <label className="acp-field">
            <span className="acp-field__label">data.status</span>
            <select className="select" value={wStatus} onChange={(e) => setWStatus(e.target.value)}>
              {['created', 'confirmed', 'manual_review', 'processing', 'shipped', 'completed', 'canceled'].map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </label>
        </ControlSet>
        <ControlSet title="Failure injection" summary={injectLabel}>
          <ChoiceCards<typeof wInject> label="What goes wrong" value={wInject} options={WEBHOOK_FAULTS} onChange={setWInject} />
          <NumberField className="acp-field" label={`Receiver clock is this many seconds after t (window is ${TOLERANCE_SECONDS})`} value={wDelay} onChange={(v) => setWDelay(v ?? 0)} />
          <div className="acp-row">
            <button type="button" className="btn btn--sm" onClick={() => setWDelay(5)}>
              Fresh, 5 s
            </button>
            <button type="button" className="btn btn--sm" onClick={() => setWDelay(TOLERANCE_SECONDS + 1)}>
              Replay, 301 s
            </button>
          </div>
        </ControlSet>
        <button type="button" className="btn btn--primary acp-go" onClick={() => void sendWebhook()}>
          Sign, send and verify
        </button>
      </>
    ),
    idempotency: (
      <ControlSet title="Requests with one key" fold={false}>
        <label className="acp-field">
          <span className="acp-field__label">Idempotency-Key</span>
          <input type="text" value={iKey} onChange={(e) => setIKey(e.target.value)} />
        </label>
        <div className="acp-ops" role="group" aria-label="Idempotency steps">
          <button type="button" className="btn" onClick={() => idemSend('First send', { key: iKey })}>
            1. Send create
          </button>
          <button type="button" className="btn" onClick={() => idemSend('Same key, same body', { key: iKey })}>
            2. Resend same body
          </button>
          <button type="button" className="btn" onClick={() => idemSend('Same key, different body', { key: iKey, items: otherItems() })}>
            3. Resend with a different body
          </button>
          <button type="button" className="btn" onClick={() => idemSend('Duplicate while running', { key: `${iKey}_running`, hold: true })}>
            4. Duplicate while first is running
          </button>
          <button type="button" className="btn" onClick={() => idemSend('No key', {})}>
            5. Send without a key
          </button>
          <button type="button" className="btn" onClick={() => idemSend('Same key after 24 hours', { key: iKey, later: RETENTION_MS })}>
            6. Resend after 24 hours
          </button>
        </div>
        <p className="acp-label">Step 3 swaps the cart for a different item. Keys are kept at least 24 hours, so step 6 is treated as a new request.</p>
      </ControlSet>
    ),
    handlers: newer ? (
      <>
        <ControlSet title="Discovery document" summary={discoveryCheck.length === 0 ? 'All required keys present' : `${discoveryCheck.length} problem(s)`}>
          <label className="acp-editor">
            <span className="acp-field__label">Discovery document (editable)</span>
            <textarea spellCheck={false} wrap="off" value={discoveryText} onChange={(e) => setDiscoveryText(e.target.value)} />
          </label>
          {discoveryCheck.length === 0 ? (
            <p className="acp-item">
              <Mark tone="ok">All required keys present.</Mark>
            </p>
          ) : (
            <ul className="acp-list acp-alert">
              {discoveryCheck.map((p) => (
                <li key={p} className="acp-item">
                  <Icon name="cross" className="acp-bad-icon" />
                  <span>{p}</span>
                </li>
              ))}
            </ul>
          )}
          <button type="button" className="btn btn--sm" onClick={() => setDiscoveryText(pretty(discoveryFor(version)))}>
            Reset document
          </button>
        </ControlSet>
        <ControlSet title="Handlers the agent supports" summary={`${agentNames.length} declared`}>
          <div className="acp-checks" role="group" aria-label="Handlers the agent supports">
            {HANDLERS.map((h) => (
              <Check key={h.id} label={<Code>{h.name}</Code>} checked={agentNames.includes(h.name)} onChange={(on) => setAgentNames(on ? [...agentNames, h.name] : agentNames.filter((n) => n !== h.name))} />
            ))}
          </div>
        </ControlSet>
      </>
    ) : (
      <p className="acp-label">2025-09-29 has no discovery document and no payment handlers. Switch to 2026-04-17 to explore them.</p>
    ),
  };

  const results: Record<Tab, ReactNode> = {
    checkout: (
      <>
        <p>
          Statuses in <Code>{version}</Code>: {STATUSES[version].length}.{' '}
          {newer ? 'The newer statuses (incomplete, requires_escalation, authentication_required, pending_approval, complete_in_progress, expired) exist only in this version.' : 'Statuses added after 2025-09-29 are not available in this version.'}
        </p>
        <StatusTrail label="Checkout session statuses" steps={STATUSES[version].map((s) => ({ id: s, label: s, code: true, state: s === status ? 'current' : undefined }))} />
        {session ? (
          <p>
            Session <Code>{session.id}</Code>, status <strong>{session.status}</strong>, total {(total / 100).toFixed(2)} usd, order {orderIdOf(session)}. Token: <Code>{tokenId ?? 'none yet'}</Code>.
          </p>
        ) : (
          <p>No session yet.</p>
        )}
        <h3>Transitions out of {status ?? 'no session'}</h3>
        {!session && <p>Create a session to see its transitions.</p>}
        {session && outgoing.length === 0 && <p>No transition leaves {status} in this spec version (terminal or not listed).</p>}
        {outgoing.length > 0 && (
          <ScrollRegion label="Status transitions table">
            <table className="acp-table">
              <caption className="acp-label">Edges from the status state file. Inferred edges are labeled, not hidden.</caption>
              <thead>
                <tr>
                  <th scope="col">To</th>
                  <th scope="col">Trigger</th>
                  <th scope="col">Call</th>
                  <th scope="col">Basis</th>
                  <th scope="col">Action</th>
                </tr>
              </thead>
              <tbody>
                {outgoing.map((t) => (
                  <tr key={`${t.from}-${t.to}`}>
                    <td>
                      <Code>{t.to}</Code>
                    </td>
                    <td>{t.trigger}</td>
                    <td>{t.api}</td>
                    <td>
                      <Mark tone={t.basis === 'inferred' ? 'warn' : 'ok'}>{t.basis === 'inferred' ? 'Inferred' : t.basis === 'implied' ? 'Implied' : 'Spec'}</Mark>: {BASIS_TEXT[t.basis]}
                    </td>
                    <td>
                      {t.kind === 'event' && (
                        <button
                          type="button"
                          className="btn btn--sm"
                          onClick={() => {
                            const r = applyEvent(server, session!.id, t.to);
                            if ('error' in r) return say({ text: r.error, tone: 'fail', headline: 'Not applied' });
                            setServer(r.state);
                            event(r.text, 'Merchant event');
                          }}
                        >
                          Merchant event: {t.to}
                        </button>
                      )}
                      {t.kind === 'clock' && (
                        <button type="button" className="btn btn--sm" onClick={() => advance(SESSION_TTL_MS + 60_000, 'forward 31 minutes')}>
                          Clock +31 min
                        </button>
                      )}
                      {(t.kind === 'update' || t.kind === 'complete' || t.kind === 'cancel') && `Use the ${t.kind} button`}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </ScrollRegion>
        )}
        <Note kind="simplification">
          The state file marks {TRANSITIONS.filter((t) => t.basis === 'inferred').length} of {TRANSITIONS.length} edges as inferred. The spec lists the status values but gives no transition rules for them, so the table above is the Atlas
          reading, not the spec.
        </Note>
        <Note kind="simplification">
          The spec names no error code for a call that does not fit the current status (for example update after cancel), so the fixture uses <Code>invalid_state</Code> and the log says so. Spec-defined outcomes keep their codes: 405 on
          cancel of a finished session, <Code>requires_3ds</Code> without <Code>authentication_result</Code>, and the idempotency codes.
        </Note>
      </>
    ),
    delegate: (
      <>
        <p>
          <Code>{`POST ${DELEGATE_PATH}`}</Code> returns a vault token tied to an <Code>allowance</Code>. The spec says the token must only work within the allowance and must become invalid at or after <Code>expires_at</Code>. The card here is a
          fixture string, never a card number.
        </p>
        {token ? (
          <>
            <p>
              Token <Code>{token.id}</Code> {token.used ? 'was used' : 'is unused'}; allowance {Date.parse(token.allowance.expires_at) <= now ? 'has expired' : 'is still open'} at the simulated clock.
            </p>
            <Wire wrap="none" title="Allowance on the token" text={pretty(token.allowance)} />
          </>
        ) : (
          <p>No token yet.</p>
        )}
        <h3>Outcome of the last charge</h3>
        {!server.lastCharge && <p>No charge attempted yet.</p>}
        {server.lastCharge && (
          <div className={server.lastCharge.outcome === 'accepted' ? 'acp-card' : 'acp-card acp-alert'}>
            <p>
              <Mark tone={server.lastCharge.outcome === 'accepted' ? 'ok' : 'fail'}>{server.lastCharge.outcome === 'accepted' ? 'Charge accepted' : 'Charge refused'}</Mark> for {server.lastCharge.amount} minor units.
            </p>
            {server.lastCharge.note && <p>{server.lastCharge.note}</p>}
            {server.lastCharge.violations.length > 0 && (
              <>
                <ul className="acp-list">
                  {server.lastCharge.violations.map((v) => (
                    <li key={v.kind}>
                      <Code>{v.field}</Code>: {v.rule} Spec error code for this case: none defined.
                    </li>
                  ))}
                </ul>
                <Note kind="simplification">{NO_CODE_NOTE}</Note>
              </>
            )}
          </div>
        )}
      </>
    ),
    webhook: (
      <>
        <p>
          The merchant signs each order event with HMAC-SHA256 and sends it to <Code>{WEBHOOK_PATH}</Code> in the <Code>Merchant-Signature</Code> header, as <Code>{'t=<unix_seconds>,v1=<64_hex>'}</Code>. The signed string is the timestamp, a
          dot and the raw body. The receiver answers 401 if the header is missing, malformed, outside the window (300 seconds recommended) or does not verify.
        </p>
        {!newer && (
          <Note kind="simplification">
            The 2025-09-29 webhook file says only that requests carry an HMAC signature over the raw body in <Code>Merchant-Signature</Code>. It defines no header format and no time window. This tab shows the 2026-04-17 scheme in both versions.
          </Note>
        )}
        <p className="acp-label">
          Ephemeral shared secret, kept in memory only: <Code blob>{bytesToHex(secret)}</Code>
        </p>
        {wResult && (
          <div className="acp-pair">
            <div className="acp-side">
              <h4>Sender</h4>
              <p className="acp-label">{exampleLabel(version)}</p>
              <Wire wrap="none" title="Merchant request" text={`POST ${WEBHOOK_PATH}\nMerchant-Signature: ${wResult.header ?? '(header left out)'}\nRequest-Id: req_wh_001\n\n${wResult.received}`} />
              <Wire wrap="none" title="String that was signed" text={signedPayload(wResult.t, wResult.sent)} />
            </div>
            <div className="acp-side">
              <h4>Receiver</h4>
              <p>
                <Mark tone={wResult.result.ok ? 'ok' : 'fail'}>{wResult.result.ok ? 'Verified, 200' : `Rejected, 401, reason: ${wResult.result.reason}`}</Mark>. Receiver clock t+{wResult.receiverNow - wResult.t} s.
              </p>
              <Wire wrap="none" title="Receiver response" text={`HTTP/1.1 ${wResult.result.status}\n\n${pretty(wResult.result.body)}`} />
              {wResult.sent !== wResult.received && (
                <p>
                  <Mark tone="warn">Changed</Mark> The body changed after signing, so the HMAC no longer matches.
                </p>
              )}
            </div>
          </div>
        )}
        <Note kind="simplification">
          HMAC runs with WebCrypto in your browser and the comparison uses <Code>crypto.subtle.verify</Code>. The spec&apos;s window check is a timestamp test only; it describes no store of seen events, so the same signed request inside the window
          also verifies.
        </Note>
      </>
    ),
    idempotency: (
      <>
        <p>
          {newer
            ? 'In 2026-04-17 every POST needs an Idempotency-Key. The same key with the same body replays the first response; the same key with a different body is 422 idempotency_conflict; a duplicate while the first request runs is 409 idempotency_in_flight with Retry-After.'
            : 'In 2025-09-29 the Idempotency-Key header is optional and the OpenAPI file defines no idempotency errors.'}
        </p>
        {!newer && <Note kind="simplification">The replay and conflict behavior below follows the RFC section 6 text for 2026-04-17. The 2025-09-29 files define neither.</Note>}
        {iRuns.length > 0 && (
          <ScrollRegion label="Idempotency attempts table">
            <table className="acp-table acp-table--narrow">
              <caption className="acp-label">Attempts in this tab</caption>
              <thead>
                <tr>
                  <th scope="col">Attempt</th>
                  <th scope="col">HTTP status</th>
                  <th scope="col">Result</th>
                </tr>
              </thead>
              <tbody>
                {iRuns.map((r, i) => (
                  <tr key={i}>
                    <td>{r.label}</td>
                    <td>{r.status}</td>
                    <td>
                      {r.code}
                      {r.replayed ? ' (Idempotent-Replayed: true)' : ''}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </ScrollRegion>
        )}
        <Note kind="simplification">
          Body equality is semantic JSON equality of the body only: key order does not matter, array order does, and null differs from absent. Keys are scoped to the fixture identity plus the endpoint path.
        </Note>
      </>
    ),
    handlers: !newer ? (
      <>
        <p>
          2025-09-29 has no discovery document and no payment handlers. A session carries <Code>payment_provider</Code> and the complete request carries <Code>payment_data.token</Code> and <Code>payment_data.provider</Code>, where the only provider
          value is <Code>stripe</Code>.
        </p>
        <Wire wrap="none" title="payment_provider in a 2025-09-29 session" text={pretty({ provider: 'stripe', supported_payment_methods: ['card'] })} />
        <p>Switch to 2026-04-17 to explore discovery and handler selection.</p>
      </>
    ) : (
      <>
        <p>
          A seller publishes <Code>{`GET ${DISCOVERY_PATH}`}</Code> with stable facts. Payment handlers are not in that file: they are negotiated per session in <Code>capabilities.payment.handlers</Code> on <Code>POST /checkout_sessions</Code>.
        </p>
        <ScrollRegion label="Seller payment handlers table">
          <table className="acp-table">
            <caption className="acp-label">Seller handlers on the session, in display_order</caption>
            <thead>
              <tr>
                <th scope="col">id</th>
                <th scope="col">Usable</th>
                <th scope="col">requires_delegate_payment</th>
                <th scope="col">requires_pci_compliance</th>
                <th scope="col">psp</th>
              </tr>
            </thead>
            <tbody>
              {selection.offered.map((h) => {
                const skip = selection.skipped.find((sk) => sk.handler.id === h.id);
                return (
                  <tr key={h.id}>
                    <td>
                      <Code>{h.id}</Code>
                    </td>
                    <td>{skip ? <Mark tone="fail">{`No: ${skip.reason}`}</Mark> : <Mark tone="ok">Yes</Mark>}</td>
                    <td>{String(h.requires_delegate_payment)}</td>
                    <td>{String(h.requires_pci_compliance)}</td>
                    <td>{h.psp}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </ScrollRegion>
        <p>
          In the checkout tab, pick a <Code>handler_id</Code> and complete. A handler with <Code>requires_delegate_payment: true</Code> needs a token from step 2; the bank transfer fixture does not, so no allowance applies to it.
        </p>
        <Note kind="simplification">
          The spec states no algorithm for matching agent and seller handlers. This match compares the reverse-DNS <Code>name</Code> only. Handler names other than <Code>dev.acp.*</Code> and all <Code>psp</Code> values are fixtures.
        </Note>
      </>
    ),
  };

  const runAction: Record<Tab, { label: string; onClick: () => void; disabled?: boolean } | undefined> = {
    checkout: { label: session ? 'Get session' : 'Create session', onClick: () => run([session ? op('get') : op('create', createBody(version, cartLines()))]) },
    delegate: { label: 'Create token', onClick: () => run([delegateReq()]) },
    webhook: { label: 'Send', onClick: () => void sendWebhook() },
    idempotency: { label: 'Send create', onClick: () => idemSend('First send', { key: iKey }) },
    handlers: undefined,
  };

  return (
    <div className="acp">
      <p className="sr-only" role="status" aria-live="polite">
        {said.text}
      </p>
      <p className="acp-label">
        {exampleLabel(version)}. Merchant fixture: Juniper Goods at <Code>juniper-goods.example</Code>. No network calls.
      </p>
      <TabList label="OpenAI ACP playground parts" idPrefix="acp" tabs={TABS} value={tab} onChange={setTab} />
      <section id={`acp-panel-${tab}`} role="tabpanel" aria-labelledby={`acp-tab-${tab}`} className="acp-panel">
        <Bench
          controlsLabel="Settings and requests"
          run={runAction[tab]}
          status={{ tone: said.tone, text: said.headline }}
          controls={
            <>
              {versionSet}
              {controls[tab]}
            </>
          }
          outcome={<Outcome live={false} tone={said.tone} headline={said.headline} code={said.code} detail={said.text} />}
          result={
            <>
              {results[tab]}
              <section className="acp-logsec" aria-labelledby="acp-log-title">
                <h3 id="acp-log-title">Request and response log</h3>
                <p className="acp-label">{exampleLabel(version)}. Newest first. Only the newest entry is open.</p>
                {log.length === 0 && <p>No requests yet.</p>}
                <ul className="acp-log">
                  {log.map((e, i) => (
                    <li key={e.n}>
                      {e.exchange ? (
                        <details open={i === 0} className="disclosure acp-entry">
                          <summary>
                            {e.n}. {e.exchange.method} {e.exchange.path} returned {String(e.exchange.status)}
                          </summary>
                          <div className="acp-entry__body">
                            <Wire wrap="none" title={`Request ${e.n}`} text={renderRequest(e.exchange)} />
                            <Wire wrap="none" title={`Response ${e.n}`} text={renderResponse(e.exchange)} />
                            {e.exchange.note && <Note kind="simplification" tag={false}>{e.exchange.note}</Note>}
                          </div>
                        </details>
                      ) : (
                        <p>
                          {e.n}. {e.event}
                        </p>
                      )}
                    </li>
                  ))}
                </ul>
              </section>
            </>
          }
        />
      </section>
    </div>
  );
}
