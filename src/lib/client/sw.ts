/**
 * Registers the service worker (/sw.js, written by scripts/build-sw.ts; scripts/sw/worker.js says what it saves) and
 * sends it messages. Production only; failures are silent.
 * - Every page the reader opens is reported once it has settled, so that the worker collects the files the page needs to
 *   work without a connection.
 * - A new worker does not skip waiting: it takes over once every open page is closed. The router makes no full page
 *   loads after the first one, so the browser is asked to look for a new worker on a page load at most once per
 *   UPDATE_INTERVAL_MS.
 */
export const UPDATE_INTERVAL_MS = 10 * 60 * 1000;
/** A worker of an older build does not know every message and then does not answer. */
const ANSWER_TIMEOUT_MS = 60_000;

/** Runs once the browser is idle, so that the page's own loading goes first. */
export function whenSettled(run: () => void): void {
  if (typeof window.requestIdleCallback === 'function') window.requestIdleCallback(() => run(), { timeout: 5000 });
  else window.setTimeout(run, 1000);
}

/** Sends a message to the active worker, waiting for the first one to start, and resolves with its answer. */
export async function askWorker<T = object>(message: { type: string } & Record<string, unknown>, timeoutMs = ANSWER_TIMEOUT_MS): Promise<T> {
  const { active } = await navigator.serviceWorker.ready;
  if (!active) throw new Error('no active service worker');
  return new Promise<T>((resolve, reject) => {
    const { port1, port2 } = new MessageChannel();
    const timer = window.setTimeout(() => {
      port1.close();
      reject(new Error(`the service worker did not answer "${message.type}"`));
    }, timeoutMs);
    port1.onmessage = (event: MessageEvent<{ ok: boolean; error?: string }>) => {
      window.clearTimeout(timer);
      port1.close();
      if (event.data.ok) resolve(event.data as T);
      else reject(new Error(event.data.error));
    };
    active.postMessage(message, [port2]);
  });
}

export function registerServiceWorker(): void {
  try {
    if (!('serviceWorker' in navigator)) return;
  } catch {
    return;
  }
  let registration: ServiceWorkerRegistration | undefined;
  let lastCheck = Date.now();
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').then(
      (reg) => {
        registration = reg;
      },
      () => undefined,
    );
  });
  document.addEventListener('astro:page-load', () => {
    // Read now: the reader may be on another page by the time the browser is idle.
    const path = location.pathname;
    whenSettled(() => void askWorker({ type: 'keep', path }).catch(() => undefined));
    if (!registration || Date.now() - lastCheck < UPDATE_INTERVAL_MS) return;
    lastCheck = Date.now();
    registration.update().catch(() => undefined);
  });
}
