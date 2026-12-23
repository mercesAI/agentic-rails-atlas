import { runInNewContext } from 'node:vm';
import { beforeEach, describe, expect, it } from 'vitest';
import { buildWorker } from '../../../scripts/build-sw';

/**
 * The service worker (scripts/sw/worker.js) in a bare context with fakes of what a browser gives it: caches in memory and
 * a host that serves a small build. tests/e2e/offline.spec.ts runs the real one in a browser.
 */
const ORIGIN = 'https://atlas.test';
const { text: WORKER } = buildWorker(['test']);
const FILES = 'atlas-files-1';
const PAGES = 'atlas-pages-1';
const pathOf = (request: string | { url: string }): string => new URL(typeof request === 'string' ? request : request.url, ORIGIN).pathname;

class FakeCache {
  entries = new Map<string, Response>();
  async match(request: string | { url: string }) {
    return this.entries.get(pathOf(request))?.clone();
  }
  async put(request: string | { url: string }, res: Response) {
    if (res.redirected) throw new Error('a redirected response cannot answer a navigation');
    this.entries.set(pathOf(request), res);
  }
  async delete(request: string | { url: string }) {
    return this.entries.delete(pathOf(request));
  }
  async keys() {
    return [...this.entries.keys()].map((path) => ({ url: `${ORIGIN}${path}` }));
  }
}

const page = (title: string, revision: string, body = ''): string => `<meta charset="utf-8"><meta name="atlas-rev" content="${revision}"><title>${title}</title>${body}`;
/** The first build. */
const BUILD: Record<string, string> = {
  '/': page('Home', 'home1', '<script src="/_astro/app.aaaaaaaa.js"></script>'),
  '/offline/': page('You are offline', 'offline1'),
  '/compare/': page('Compare', 'compare1', '<script src="/_astro/map.cccccccc.js"></script><i data-src="/data/library.0123456789ab.json"></i>'),
  '/library/': page('Library &#38; papers', 'library1', '<script src="/_astro/app.aaaaaaaa.js"></script>'),
  '/_astro/app.aaaaaaaa.js': 'import"./shared.dddddddd.js"',
  '/_astro/shared.dddddddd.js': 'shared',
  '/_astro/map.cccccccc.js': 'import"./shared.dddddddd.js";()=>import("./later.eeeeeeee.js")',
  '/_astro/later.eeeeeeee.js': 'later',
  '/data/library.0123456789ab.json': '[]',
  '/pagefind/index/en_a.pf_index': 'index',
  '/pagefind/pagefind.js': 'runtime',
};
const LIST = {
  bytes: 1000,
  files: Object.keys(BUILD).filter((p) => /^\/(_astro|data|pagefind\/index)\//.test(p)).map((p) => [p, 10]),
  pages: [['/', 10, 'home1'], ['/offline/', 10, 'offline1'], ['/compare/', 10, 'compare1'], ['/library/', 10, 'library1']],
  other: [['/pagefind/pagefind.js', 10, 'pf1']],
};

interface Sent {
  path: string;
  cache?: string;
  accept?: string;
  request?: Record<string, unknown>;
}
/** What the host serves, by path; a missing path is a 404. */
let host: Map<string, string>;
let online: boolean;
let slow: Set<string>;
let sent: Sent[];
let stores: Map<string, FakeCache>;
let saveData: boolean;
const store = (name: string): FakeCache => {
  if (!stores.has(name)) stores.set(name, new FakeCache());
  return stores.get(name)!;
};
const held = (name: string): string[] => [...store(name).entries.keys()].sort();
const note = (path: string, name: string): string | null => store(PAGES).entries.get(path)?.headers.get(name) ?? null;

type Handler = (event: Record<string, unknown>) => void;
/** Starts a worker; it shares the caches with the ones started before it, as in a browser. */
function start(): { install(): Promise<unknown>; activate(): Promise<unknown>; get(path: string, init?: Record<string, unknown>): Promise<Response>; ask(message: Record<string, unknown>): Promise<Record<string, unknown>>; handles(request: Record<string, unknown>): boolean } {
  const handlers: Record<string, Handler> = {};
  class FakeRequest {
    url: string;
    constructor(url: string, init?: Record<string, unknown>) {
      this.url = new URL(url, ORIGIN).href;
      Object.assign(this, init);
    }
  }
  runInNewContext(WORKER, {
    self: {
      addEventListener: (name: string, fn: Handler) => {
        handlers[name] = fn;
      },
      clients: { claim: async () => undefined },
      location: { origin: ORIGIN },
      navigator: { connection: { saveData } },
    },
    caches: {
      open: async (name: string) => store(name),
      keys: async () => [...stores.keys()],
      delete: async (name: string) => stores.delete(name),
      match: async (request: string) => {
        for (const cache of stores.values()) {
          const hit = await cache.match(request);
          if (hit) return hit;
        }
        return undefined;
      },
    },
    fetch: async (request: string | (Record<string, unknown> & { url: string })) => {
      const path = pathOf(request);
      const init: Record<string, unknown> = typeof request === 'string' ? {} : request;
      const headers = init.headers as Headers | Record<string, string> | undefined;
      sent.push({ path, cache: init.cache as string | undefined, accept: headers instanceof Headers ? (headers.get('accept') ?? undefined) : headers?.Accept, request: init });
      if (!online) throw new TypeError('Failed to fetch');
      if (slow.has(path)) await new Promise(() => undefined);
      const body = host.get(path);
      if (body === undefined) return new Response('<h1>Not found</h1>', { status: 404, headers: { 'content-type': 'text/html' } });
      const type = path.endsWith('/') ? 'text/html; charset=utf-8' : path.endsWith('.json') ? 'application/json' : 'text/javascript';
      return new Response(body, { headers: { 'content-type': type, 'content-encoding': 'br', 'content-security-policy': "default-src 'self'" } });
    },
    Request: FakeRequest,
    Response,
    Headers,
    URL,
    // The race against a slow network ends at once.
    setTimeout: (fn: () => void, ms: number) => setTimeout(fn, ms === 4000 ? 0 : ms),
  });

  const lifetime = async (name: string): Promise<unknown> => {
    let pending: unknown;
    handlers[name]!({ waitUntil: (p: unknown) => (pending = p) });
    return pending;
  };
  const dispatch = (request: Record<string, unknown>) => {
    let response: Promise<Response> | undefined;
    const pending: Promise<unknown>[] = [];
    handlers.fetch!({ request, respondWith: (p: Promise<Response>) => (response = p), waitUntil: (p: Promise<unknown>) => pending.push(p) });
    return { response, pending };
  };
  const asRequest = (path: string, init: Record<string, unknown> = {}) => ({ method: 'GET', cache: 'default', mode: 'cors', url: new URL(path, ORIGIN).href, headers: new Headers({ Accept: '*/*' }), ...init });
  return {
    install: () => lifetime('install'),
    activate: () => lifetime('activate'),
    async get(path, init) {
      const { response, pending } = dispatch(asRequest(path, init));
      const res = await response!;
      // Read at once, as a page does: a clone taken after this would fail here as it does in a browser.
      const body = await res.text();
      await Promise.all(pending.filter(() => slow.size === 0));
      return new Response(body, { status: res.status, headers: res.headers });
    },
    ask: (message) =>
      new Promise((resolve) => {
        handlers.message!({ data: message, ports: [{ postMessage: resolve }], waitUntil: () => undefined });
      }),
    handles: (init) => dispatch(asRequest('/', init)).response !== undefined,
  };
}
const NAVIGATE = { mode: 'navigate', headers: new Headers({ Accept: 'text/html,application/xhtml+xml' }) };
const sentPaths = (): string[] => sent.map((s) => s.path);

/** A reader who has visited the site before: a worker is in place. */
async function visited(): Promise<ReturnType<typeof start>> {
  const worker = start();
  await worker.install();
  await worker.activate();
  sent = [];
  return worker;
}
async function saveSite(worker: ReturnType<typeof start>): Promise<void> {
  const { steps } = (await worker.ask({ type: 'plan' })) as { steps: [string, number, string?][][] };
  for (const step of steps) for (const [path, , revision] of step) expect(await worker.ask({ type: 'save', path, revision })).toMatchObject({ ok: true });
  await worker.ask({ type: 'done' });
}

beforeEach(() => {
  host = new Map([...Object.entries(BUILD), ['/offline-files.json', JSON.stringify(LIST)]]);
  online = true;
  slow = new Set();
  sent = [];
  stores = new Map();
  saveData = false;
});

describe('install and activate', () => {
  it('saves the core pages with every file they lead to, and nothing else', async () => {
    await start().install();
    expect(held(PAGES)).toEqual(['/', '/offline/']);
    expect(held(FILES)).toEqual(['/_astro/app.aaaaaaaa.js', '/_astro/shared.dddddddd.js']);
    // Pages are asked for as a browser does, past its own cache, so that they come new and with the beacon tag.
    for (const s of sent.filter((x) => x.path.endsWith('/'))) expect(s).toMatchObject({ cache: 'reload', accept: expect.stringContaining('text/html') as unknown });
  });

  it('fails when a file of a core page cannot be fetched, and then leaves that page out', async () => {
    host.delete('/_astro/shared.dddddddd.js');
    await expect(start().install()).rejects.toThrow('/_astro/shared.dddddddd.js: HTTP 404');
    expect(held(PAGES)).not.toContain('/');
  });

  it('takes files that have not changed from the cache of the worker before it, and removes that cache once it is in charge', async () => {
    await store('atlas-1a2b3c4d5e6f').put('/_astro/shared.dddddddd.js', new Response(BUILD['/_astro/shared.dddddddd.js']));
    store('somebody-elses');
    const worker = start();
    await worker.install();
    expect(sentPaths()).not.toContain('/_astro/shared.dddddddd.js');
    expect(held(FILES)).toContain('/_astro/shared.dddddddd.js');
    await worker.activate();
    expect([...stores.keys()].sort()).toEqual([FILES, PAGES, 'somebody-elses']);
  });
});

describe('pages', () => {
  it('come from the network, asked for past the browser cache with the headers of the navigation, and are saved with their revision and title', async () => {
    const worker = await visited();
    const res = await worker.get('/library/?q=1', { ...NAVIGATE, credentials: 'include', referrer: `${ORIGIN}/`, referrerPolicy: 'same-origin' });
    expect(await res.text()).toBe(BUILD['/library/']);
    expect(sent[0]).toMatchObject({
      path: '/library/',
      cache: 'reload',
      accept: expect.stringContaining('text/html') as unknown,
      request: { mode: 'same-origin', redirect: 'manual', credentials: 'include', referrer: `${ORIGIN}/`, referrerPolicy: 'same-origin' },
    });
    expect([note('/library/', 'x-atlas-rev'), note('/library/', 'x-atlas-title'), note('/library/', 'x-atlas-opened')]).toEqual(['library1', encodeURIComponent('Library &#38; papers'), '1']);
    // The copy keeps the page's policy; its body is no longer compressed.
    expect([note('/library/', 'content-security-policy'), note('/library/', 'content-encoding')]).toEqual(["default-src 'self'", null]);
  });

  it('fetched by the router go to the network as they are; the answer replaces a saved copy only when the page has changed', async () => {
    const worker = await visited();
    const tagged = `${BUILD['/library/']}<script data-cf-beacon></script>`;
    host.set('/library/', tagged);
    await worker.get('/library/', NAVIGATE);
    host.set('/library/', BUILD['/library/']!);
    sent = [];
    await worker.get('/library/');
    expect(sent[0]).toMatchObject({ cache: 'default', accept: '*/*', request: { mode: 'cors' } });
    expect(await store(PAGES).entries.get('/library/')!.clone().text()).toBe(tagged);

    host.set('/library/', page('Library', 'library2'));
    await worker.get('/library/');
    expect(note('/library/', 'x-atlas-rev')).toBe('library2');
  });

  it('come from the device when the network fails or is slow, and the offline page stands in for a page that is not saved', async () => {
    const worker = await visited();
    await worker.get('/library/', NAVIGATE);
    slow.add('/library/');
    expect(await (await worker.get('/library/', NAVIGATE)).text()).toBe(BUILD['/library/']);
    slow.clear();
    online = false;
    expect(await (await worker.get('/library/', NAVIGATE)).text()).toBe(BUILD['/library/']);
    expect(await (await worker.get('/library', NAVIGATE)).text()).toBe(BUILD['/library/']);
    expect(await (await worker.get('/compare/', NAVIGATE)).text()).toBe(BUILD['/offline/']);
    expect(await (await worker.get('/compare/')).text()).toBe(BUILD['/offline/']);
  });

  it('are not saved when they are errors', async () => {
    const worker = await visited();
    expect((await worker.get('/nowhere/', NAVIGATE)).status).toBe(404);
    expect(held(PAGES)).toEqual(['/', '/offline/']);
  });
});

describe('keep', () => {
  const compareFiles = ['/_astro/later.eeeeeeee.js', '/_astro/map.cccccccc.js', '/data/library.0123456789ab.json'];

  it('collects every file of an opened page once, also the ones it has not loaded yet', async () => {
    const worker = await visited();
    await worker.get('/compare/', NAVIGATE);
    sent = [];
    await worker.ask({ type: 'keep', path: '/compare/' });
    expect(sentPaths().sort()).toEqual(compareFiles);
    expect(held(FILES)).toEqual(expect.arrayContaining(compareFiles));
    await worker.ask({ type: 'keep', path: '/compare/' });
    expect(sent).toHaveLength(compareFiles.length);
  });

  it('takes the page that was open before the worker from the browser cache', async () => {
    const worker = await visited();
    await worker.ask({ type: 'keep', path: '/compare/' });
    expect(sent[0]).toMatchObject({ path: '/compare/', cache: 'force-cache', accept: expect.stringContaining('text/html') as unknown });
    expect(held(PAGES)).toContain('/compare/');
  });

  it('keeps the rest when a file is missing, and fetches nothing extra with the data saver on', async () => {
    const worker = await visited();
    host.delete('/_astro/later.eeeeeeee.js');
    expect(await worker.ask({ type: 'keep', path: '/compare/' })).toMatchObject({ ok: true });
    expect(held(FILES)).toContain('/_astro/map.cccccccc.js');

    saveData = true;
    stores = new Map();
    const frugal = await visited();
    await frugal.ask({ type: 'keep', path: '/compare/' });
    expect(sentPaths()).toEqual(['/compare/']);
  });
});

describe('files', () => {
  it('with a hash in the name come from the device, and from the network the first time', async () => {
    const worker = await visited();
    expect(await (await worker.get('/_astro/map.cccccccc.js')).text()).toBe(BUILD['/_astro/map.cccccccc.js']);
    online = false;
    expect(await (await worker.get('/_astro/map.cccccccc.js')).text()).toBe(BUILD['/_astro/map.cccccccc.js']);
    expect(sentPaths()).toEqual(['/_astro/map.cccccccc.js']);
  });

  it('with a fixed name always come from the network and are not saved on the way', async () => {
    const worker = await visited();
    for (const ts of [1, 2]) await worker.get(`/pagefind/pagefind.js?ts=${ts}`);
    expect(sentPaths()).toEqual(['/pagefind/pagefind.js', '/pagefind/pagefind.js']);
    expect(held(PAGES)).toEqual(['/', '/offline/']);
    online = false;
    await expect(worker.get('/pagefind/pagefind.js')).rejects.toThrow('Failed to fetch');
  });
});

describe('the whole site', () => {
  it('is saved from a plan, works without a network, and a new plan then asks for nothing', async () => {
    const worker = await visited();
    expect(await worker.ask({ type: 'state' })).toMatchObject({ ok: true, saved: 'no' });
    const { steps } = (await worker.ask({ type: 'plan' })) as { steps: [string][][] };
    // What the core pages brought is not on the plan.
    expect(steps.map((step) => step.map(([path]) => path))).toEqual([
      ['/_astro/map.cccccccc.js', '/_astro/later.eeeeeeee.js', '/data/library.0123456789ab.json', '/pagefind/index/en_a.pf_index'],
      ['/compare/', '/library/'],
      ['/pagefind/pagefind.js'],
    ]);
    expect(await worker.ask({ type: 'state' })).toMatchObject({ saved: 'part' });
    await saveSite(worker);
    expect(await worker.ask({ type: 'state' })).toMatchObject({ saved: 'all' });
    expect(((await worker.ask({ type: 'plan' })) as { steps: unknown[][] }).steps.flat()).toEqual([]);

    online = false;
    expect(await (await worker.get('/compare/', NAVIGATE)).text()).toBe(BUILD['/compare/']);
    expect(await (await worker.get('/pagefind/pagefind.js?ts=3')).text()).toBe('runtime');
    expect(await (await worker.get('/pagefind/index/en_a.pf_index')).text()).toBe('index');
  });

  it('is brought up to date with only what has changed, and loses pages that have left the site', async () => {
    const worker = await visited();
    await saveSite(worker);
    host.set('/compare/', page('Compare', 'compare2', '<script src="/_astro/map.NEWNEW00.js"></script>'));
    host.set('/_astro/map.NEWNEW00.js', 'new');
    host.set('/offline-files.json', JSON.stringify({ ...LIST, files: [...LIST.files, ['/_astro/map.NEWNEW00.js', 10]], pages: [['/', 10, 'home1'], ['/offline/', 10, 'offline1'], ['/compare/', 10, 'compare2']] }));
    sent = [];
    await saveSite(worker);
    expect(sentPaths()).toEqual(['/offline-files.json', '/_astro/map.NEWNEW00.js', '/compare/']);
    expect(held(PAGES)).toEqual(['/', '/compare/', '/offline-files.json', '/offline/', '/pagefind/pagefind.js']);
  });

  it('takes no page of another revision than the list names: a deploy came in between', async () => {
    const worker = await visited();
    await worker.ask({ type: 'plan' });
    host.set('/compare/', page('Compare', 'compare2'));
    expect(await worker.ask({ type: 'save', path: '/compare/', revision: 'compare1' })).toMatchObject({ ok: false, error: expect.stringContaining('not the revision on the list') as unknown });
    expect(held(PAGES)).not.toContain('/compare/');
  });

  it('is removed again, except for the core pages and the pages the reader has opened', async () => {
    const worker = await visited();
    await worker.get('/library/', NAVIGATE);
    await saveSite(worker);
    await worker.ask({ type: 'remove' });
    expect(held(PAGES)).toEqual(['/', '/library/', '/offline/']);
    expect(held(FILES)).toEqual(['/_astro/app.aaaaaaaa.js', '/_astro/shared.dddddddd.js']);
    expect(await worker.ask({ type: 'state' })).toMatchObject({ saved: 'no' });
  });

  it('tells the offline page which pages are saved', async () => {
    const worker = await visited();
    await worker.get('/library/', NAVIGATE);
    expect(await worker.ask({ type: 'pages' })).toMatchObject({ pages: [{ path: '/', title: 'Home' }, { path: '/library/', title: 'Library &#38; papers' }] });
  });
});

describe('after a deploy', () => {
  it('a new worker fetches only what is new, and files go once no saved page needs them', async () => {
    const old = await visited();
    await old.get('/compare/', NAVIGATE);
    await old.ask({ type: 'keep', path: '/compare/' });
    // The new build: another script for the home page, and Compare with a new map.
    host = new Map(Object.entries({
      ...BUILD,
      '/': page('Home', 'home2', '<script src="/_astro/app.NEWNEW00.js"></script>'),
      '/_astro/app.NEWNEW00.js': 'import"./shared.dddddddd.js"',
      '/compare/': page('Compare', 'compare2', '<script src="/_astro/map.NEWNEW00.js"></script>'),
      '/_astro/map.NEWNEW00.js': 'new map',
    }));
    sent = [];
    const next = start();
    await next.install();
    expect(sentPaths()).toEqual(['/', '/_astro/app.NEWNEW00.js', '/offline/']);
    await next.activate();
    expect(held(FILES)).toContain('/_astro/app.aaaaaaaa.js');

    // Library is opened: the old home page's script goes; the older copy of Compare still has its own files.
    await next.get('/library/', NAVIGATE);
    host.set('/library/', page('Library', 'library2'));
    await next.get('/library/', NAVIGATE);
    await next.ask({ type: 'keep', path: '/library/' });
    expect(held(FILES)).toEqual(['/_astro/app.NEWNEW00.js', '/_astro/later.eeeeeeee.js', '/_astro/map.cccccccc.js', '/_astro/shared.dddddddd.js', '/data/library.0123456789ab.json']);
    online = false;
    expect(await (await next.get('/compare/', NAVIGATE)).text()).toBe(BUILD['/compare/']);
    expect(await (await next.get('/_astro/map.cccccccc.js')).text()).toBe(BUILD['/_astro/map.cccccccc.js']);
  });
});

describe('what the worker leaves to the browser', () => {
  it('other methods, other hosts, its own file, and requests that only a page may answer', async () => {
    const worker = await visited();
    expect(worker.handles({})).toBe(true);
    expect(worker.handles({ method: 'POST' })).toBe(false);
    expect(worker.handles({ url: 'https://static.cloudflareinsights.com/beacon.min.js' })).toBe(false);
    expect(worker.handles({ url: `${ORIGIN}/sw.js` })).toBe(false);
    expect(worker.handles({ cache: 'only-if-cached', mode: 'no-cors' })).toBe(false);
  });
});
