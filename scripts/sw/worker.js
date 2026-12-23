/* global references */
/**
 * The service worker. scripts/build-sw.ts writes it to dist/sw.js: it fills in VERSION and puts the function of
 * references.js in place of the marker below. Plain JavaScript, because browsers run this text as it is.
 *
 * What a reader's device holds:
 * - from the first visit, the home page and the offline page with every file they need;
 * - every page the reader opens, with every file it needs, collected once the page has settled (message "keep");
 * - the whole site, only when the reader asks for it in the footer (messages "plan", "save", "done" and "remove", sent
 *   by src/lib/client/offline.ts).
 *
 * Two caches, which outlive a deploy:
 * - FILES holds content-hashed files (/_astro/, /data/, the Pagefind index). A name never changes its content, so a file
 *   is fetched once and served from here, and after a deploy a reader downloads only the files that are new.
 * - PAGES holds HTML and the few other files with fixed names, each with the revision the build gave it.
 * A saved page names the files it was built with, so copies from two builds can sit side by side, each with its own files.
 * Pages of the core and of the whole site are stored after their files, so an interrupted download never leaves one of
 * them incomplete; a page the reader opens is stored at once, and the files it has not loaded itself follow. Files that no
 * saved page names any more go after a new worker has taken over ("prune").
 *
 * The worker does not skip waiting: a new one takes over once every page of the old one is closed, and only then are
 * files removed, so an open page always finds the islands it has yet to load.
 *
 * Cloudflare's Web Analytics beacon: the edge adds its tag only to HTML that is asked for with text/html in Accept, and
 * sends that answer without an ETag. HTML asked for otherwise (the router's page fetches) comes without the tag and with
 * an ETag. A reader who opens a page without the tag is not counted. Hence:
 * - pages are saved with a browser's Accept header;
 * - a navigation is fetched with cache "reload", because a copy from the router in the browser's own cache would be
 *   confirmed by a 304 and shown without the tag;
 * - an answer to the router replaces a saved page only when the page has changed (another revision).
 */
const VERSION = '__VERSION__';
const CORE = ['/', '/offline/'];
const OFFLINE_PAGE = '/offline/';
/** What the whole site consists of (scripts/build-sw.ts). Its copy in PAGES says that the reader saved the whole site. */
const LIST = '/offline-files.json';
const PREFIX = 'atlas-';
const FILES = 'atlas-files-1';
const PAGES = 'atlas-pages-1';
const HASHED = /^\/(?:_astro|data|pagefind\/(?:index|fragment|filter))\/|^\/pagefind\/pagefind\.[\w-]+\.pf_meta$/;
const NETWORK_TIMEOUT_MS = 4000;
/** Downloads in flight at once. */
const CONCURRENCY = 6;
const PAGE_ACCEPT = 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8';
/** Copies are stored under the path alone: Pagefind asks for its entry file with a new ?ts= each time. */
const MATCH = { ignoreSearch: true, ignoreVary: true };
/** What a saved copy says about itself, as headers: its revision, its title, and whether the reader has opened it. */
const REVISION = 'x-atlas-rev';
const TITLE = 'x-atlas-title';
const OPENED = 'x-atlas-opened';

/* references.js */

/** Runs a task for every item, CONCURRENCY at a time. The first failure stops the rest. */
async function each(items, task) {
  const queue = [...items];
  const run = async () => {
    for (let item = queue.shift(); item !== undefined; item = queue.shift()) await task(item);
  };
  try {
    await Promise.all(Array.from({ length: Math.min(CONCURRENCY, queue.length) }, run));
  } catch (error) {
    queue.length = 0;
    throw error;
  }
}

const pathOf = (request) => new URL(request.url).pathname;
const revisionOf = (html) => /<meta name="atlas-rev" content="([\w-]+)">/.exec(html)?.[1] ?? '';
const titleOf = (html) => /<title>([^<]*)<\/title>/.exec(html)?.[1] ?? '';
const isPage = (res) => res.ok && (res.headers.get('content-type') ?? '').includes('text/html');

// ------------------------------------------------------------------ hashed files

/** Downloads under way, by path, so that two requests for one file share one download. */
const downloads = new Map();

/** Makes sure that a hashed file is on the device. */
function ensureFile(path) {
  let pending = downloads.get(path);
  if (!pending) {
    pending = (async () => {
      const files = await caches.open(FILES);
      if (await files.match(path, MATCH)) return;
      // The first worker of this kind still finds the cache of the one before it, with most of these files.
      const res = (await caches.match(path, MATCH)) ?? (await fetch(path));
      if (!res.ok) throw new Error(`${path}: HTTP ${res.status}`);
      await files.put(path, res);
    })().finally(() => downloads.delete(path));
    downloads.set(path, pending);
  }
  return pending;
}

/** What a saved script or style names, remembered because a hashed file never changes. */
const namedBy = new Map();

async function namesIn(path) {
  if (!/\.(?:js|css)$/.test(path)) return [];
  if (!namedBy.has(path)) {
    const res = await (await caches.open(FILES)).match(path, MATCH);
    if (!res) return [];
    namedBy.set(path, references(await res.text(), path.endsWith('.js')));
  }
  return namedBy.get(path);
}

/** The files a page leads to: the ones it names, the ones those name, and so on. Each goes through `visit` first. */
async function follow(names, visit = async () => undefined) {
  const seen = new Set(names);
  for (let layer = [...seen]; layer.length; ) {
    const next = new Set();
    await each(layer, async (path) => {
      await visit(path);
      for (const name of await namesIn(path)) if (!seen.has(name)) next.add(name);
    });
    layer = [...next];
    layer.forEach((name) => seen.add(name));
  }
  return seen;
}

// ------------------------------------------------------------------ pages

/** The saved copy of a page; an address without its closing slash finds it too. */
async function savedPage(path) {
  const pages = await caches.open(PAGES);
  return (await pages.match(path, MATCH)) ?? (path.endsWith('/') || path.includes('.') ? undefined : await pages.match(`${path}/`, MATCH));
}

/** Stores a file with a fixed name. The body arrives decoded, and a new response never counts as redirected. */
async function put(path, body, source, notes) {
  const headers = new Headers(source.headers);
  headers.delete('content-encoding');
  headers.delete('content-length');
  for (const [name, value] of Object.entries(notes)) headers.set(name, value);
  await (await caches.open(PAGES)).put(path, new Response(body, { status: 200, headers }));
}

const putPage = (path, html, source, opened) =>
  put(path, html, source, { [REVISION]: revisionOf(html), [TITLE]: encodeURIComponent(titleOf(html)), ...(opened ? { [OPENED]: '1' } : {}) });

const askForPage = (path, cache) => fetch(new Request(path, { cache, headers: { Accept: PAGE_ACCEPT } }));

/** Page copies being stored, by path: "keep" waits for the one it is about to read. */
const storing = new Map();

/** Keeps the page a reader has just been given. */
function remember(path, res, navigates) {
  const pending = (async () => {
    if (!isPage(res)) return;
    const html = await res.text();
    const at = res.redirected && res.url ? new URL(res.url).pathname : path;
    // The router's answer has no beacon tag, so it does not replace a copy of the same revision, which may have it.
    if (!navigates && (await savedPage(at))?.headers.get(REVISION) === revisionOf(html)) return;
    await putPage(at, html, res, true);
  })()
    .catch(() => undefined)
    .finally(() => storing.get(path) === pending && storing.delete(path));
  storing.set(path, pending);
  return pending;
}

/** The home page and the offline page, new, with every file they need. Any failure fails the install, and the browser tries again later. */
async function saveCore() {
  for (const path of CORE) {
    const res = await askForPage(path, 'reload');
    if (!isPage(res)) throw new Error(`${path}: HTTP ${res.status}`);
    const html = await res.text();
    await follow(references(html), ensureFile);
    await putPage(path, html, res, (await savedPage(path))?.headers.has(OPENED));
  }
}

// ------------------------------------------------------------------ messages from the page

let pruneDue = false;

/** Collects the files of a page the reader has opened, so that the page works without a connection. */
async function keep({ path }) {
  await storing.get(path);
  // The page that was open before this worker took over is not saved yet; the browser's own cache still has it.
  if (!(await savedPage(path))) await remember(path, await askForPage(path, 'force-cache'), true);
  const page = await savedPage(path);
  if (page) {
    const html = await page.text();
    if (!page.headers.has(OPENED)) await putPage(path, html, page, true);
    // With the browser's data saver on, a page keeps only the files it loads by itself.
    if (!self.navigator.connection?.saveData) await follow(references(html), (file) => ensureFile(file).catch(() => undefined));
  }
  if (pruneDue) {
    pruneDue = false;
    await prune();
  }
}

/**
 * Removes what nothing calls for any more: pages that are neither core, nor opened by the reader, nor on the list of the
 * saved site; then the hashed files that no remaining page leads to and the list does not name.
 */
async function prune() {
  const files = await caches.open(FILES);
  const pages = await caches.open(PAGES);
  // The files first: one that arrives from here on is not up for removal.
  const held = await files.keys();
  const list = await savedList();
  const listed = new Set(list ? [LIST, ...list.pages.map(([path]) => path), ...list.other.map(([path]) => path)] : []);
  const named = new Set(list?.files.map(([path]) => path));
  for (const request of await pages.keys()) {
    const path = pathOf(request);
    const copy = await pages.match(request, MATCH);
    if (!copy) continue;
    if (!CORE.includes(path) && !listed.has(path) && !copy.headers.has(OPENED)) await pages.delete(request);
    else if (path.endsWith('/')) references(await copy.text()).forEach((name) => named.add(name));
  }
  const needed = await follow(named);
  await each(held.filter((request) => !needed.has(pathOf(request))), (request) => files.delete(request));
}

async function savedList() {
  const res = await (await caches.open(PAGES)).match(LIST, MATCH);
  return res ? await res.json() : null;
}

const saveList = async (list) => (await caches.open(PAGES)).put(LIST, new Response(JSON.stringify(list), { headers: { 'content-type': 'application/json' } }));

/** Whether the whole site is saved: "no", "part" (a download that has not finished) or "all". */
async function state() {
  const list = await savedList();
  return { version: VERSION, saved: !list ? 'no' : list.complete ? 'all' : 'part' };
}

/**
 * Starts or refreshes the copy of the whole site: reads what the site consists of now and answers with what is missing or
 * out of date, in the order to save it: files, then the pages that use them, then the search runtime that uses the index.
 */
async function plan() {
  const res = await fetch(LIST, { cache: 'no-cache' });
  if (!res.ok) throw new Error(`${LIST}: HTTP ${res.status}`);
  const list = await res.json();
  const pages = await caches.open(PAGES);
  const held = new Set((await (await caches.open(FILES)).keys()).map(pathOf));
  const outdated = async (items) => {
    const revisions = await Promise.all(items.map(async ([path]) => (await pages.match(path, MATCH))?.headers.get(REVISION)));
    return items.filter(([, , revision], i) => revisions[i] !== revision);
  };
  const steps = [list.files.filter(([path]) => !held.has(path)), await outdated(list.pages), await outdated(list.other)];
  await saveList({ ...list, complete: steps.every((step) => step.length === 0) });
  return { bytes: list.bytes, steps };
}

/** Saves one item of the plan. */
async function save({ path, revision }) {
  if (HASHED.test(path)) return ensureFile(path);
  if (path.endsWith('/')) {
    const res = await askForPage(path, 'reload');
    const html = isPage(res) ? await res.text() : '';
    // Another revision means that a deploy came in between: its files are not on the list, so the plan starts over.
    if (revisionOf(html) !== revision) throw new Error(`${path}: not the revision on the list`);
    return putPage(path, html, res, (await savedPage(path))?.headers.has(OPENED));
  }
  const res = await fetch(path, { cache: 'reload' });
  if (!res.ok) throw new Error(`${path}: HTTP ${res.status}`);
  return put(path, await res.blob(), res, { [REVISION]: revision });
}

/** Everything on the list is saved: notes that, and drops pages that have left the site. */
async function done() {
  const list = await savedList();
  if (!list) return;
  await saveList({ ...list, complete: true });
  const pages = await caches.open(PAGES);
  const current = new Set([LIST, ...list.pages.map(([path]) => path), ...list.other.map(([path]) => path)]);
  await each((await pages.keys()).filter((request) => !current.has(pathOf(request))), (request) => pages.delete(request));
}

/** Removes the copy of the whole site, also one that has not finished. The core pages and the pages the reader opened stay. */
async function remove() {
  await (await caches.open(PAGES)).delete(LIST);
  await prune();
}

/** The saved pages, for the offline page to list. */
async function pages() {
  const cache = await caches.open(PAGES);
  const list = [];
  for (const request of await cache.keys()) {
    const path = pathOf(request);
    if (!path.endsWith('/') || path === OFFLINE_PAGE) continue;
    const title = (await cache.match(request, MATCH))?.headers.get(TITLE);
    list.push({ path, title: title ? decodeURIComponent(title) : path });
  }
  return { pages: list };
}

const TASKS = { keep, state, plan, save, done, remove, pages };

self.addEventListener('message', (event) => {
  const task = Object.hasOwn(TASKS, event.data?.type) ? TASKS[event.data.type] : undefined;
  if (!task) return;
  const reply = (answer) => event.ports[0]?.postMessage(answer);
  event.waitUntil(task(event.data).then((answer) => reply({ ok: true, ...answer }), (error) => reply({ ok: false, error: String(error) })));
});

// ------------------------------------------------------------------ install and activate

self.addEventListener('install', (event) => event.waitUntil(saveCore()));

self.addEventListener('activate', (event) => {
  pruneDue = true;
  event.waitUntil(
    (async () => {
      const names = await caches.keys();
      await Promise.all(names.filter((name) => name.startsWith(PREFIX) && name !== FILES && name !== PAGES).map((name) => caches.delete(name)));
      await self.clients.claim();
    })(),
  );
});

// ------------------------------------------------------------------ requests

const timeout = (ms) => new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), ms));

/**
 * A navigation as a request that asks the network itself (cache "reload", see the beacon above). Any setting turns a
 * navigation into a same-origin request and resets its referrer (Fetch, Request constructor), so the request is rebuilt
 * from its address with what matters: its headers (Accept included), credentials, the manual redirect mode (a redirect
 * goes back to the browser to follow), and its referrer and policy. A referrer from another site cannot be kept: the
 * constructor replaces it with the worker's own address, so the host sees this site as Referer for such a reader.
 * document.referrer, which the beacon reports, keeps the original.
 */
const asNavigation = (request) =>
  new Request(request.url, {
    method: 'GET',
    headers: request.headers,
    mode: 'same-origin',
    credentials: request.credentials,
    redirect: 'manual',
    cache: 'reload',
    referrer: request.referrer,
    referrerPolicy: request.referrerPolicy,
  });

/** Pages come from the network; a saved copy steps in when the network fails or takes longer than NETWORK_TIMEOUT_MS. */
async function servePage(event, path) {
  const { request } = event;
  const navigates = request.mode === 'navigate';
  const saved = await savedPage(path);
  const network = fetch(navigates ? asNavigation(request) : request);
  // Runs whenever the network answers, also after the race below gave up on it. Cloned before the page reads the body.
  event.waitUntil(network.then((res) => remember(path, res.clone(), navigates)).catch(() => undefined));
  try {
    return saved ? await Promise.race([network, timeout(NETWORK_TIMEOUT_MS)]) : await network;
  } catch (error) {
    const page = saved ?? (await savedPage(OFFLINE_PAGE));
    if (page) return page;
    throw error;
  }
}

/** Hashed files come from the device, and from the network the first time. */
async function serveFile(event, path) {
  const files = await caches.open(FILES);
  const saved = await files.match(path, MATCH);
  if (saved) return saved;
  const res = await fetch(event.request);
  // Cloned before it is returned: the page starts to read the body at once, and a clone after that throws.
  if (res.ok) event.waitUntil(files.put(path, res.clone()).catch(() => undefined));
  return res;
}

/** The other files have fixed names: always the current one, or the copy that came with the whole site. */
async function serveOther(event, path) {
  try {
    return await fetch(event.request);
  } catch (error) {
    const saved = await (await caches.open(PAGES)).match(path, MATCH);
    if (saved) return saved;
    throw error;
  }
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  // DevTools "only-if-cached" requests from another origin cannot be answered by a worker.
  if (request.cache === 'only-if-cached' && request.mode !== 'same-origin') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin || url.pathname === '/sw.js') return;
  const path = url.pathname;
  const wantsPage = request.mode === 'navigate' || path.endsWith('/') || path.endsWith('.html') || (request.headers.get('accept') ?? '').includes('text/html');
  if (wantsPage) event.respondWith(servePage(event, path));
  else if (HASHED.test(path)) event.respondWith(serveFile(event, path));
  else event.respondWith(serveOther(event, path));
});
