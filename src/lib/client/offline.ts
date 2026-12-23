/**
 * "Save for offline" in the footer (Footer.astro): keeps a copy of the whole site on the reader's device, only when they
 * ask for it. The service worker does the saving (scripts/sw/worker.js); this script asks it for a plan, has it save one
 * file after another and shows how far it is, so each request to the worker stays short and the reader can stop.
 *
 * The state lives in this module, not in the page: the router replaces the footer on every navigation, and the saving
 * goes on. A download that was cut off by closing the page goes on at the next visit. A finished copy is brought up to
 * date in the background, at most once per UPDATE_INTERVAL_MS: only pages and files that have changed are fetched.
 */
import { UPDATE_INTERVAL_MS, askWorker, whenSettled } from './sw';

/** A file on the plan: its path, its size on the way here and, for a name without a hash, its revision. */
type Item = [path: string, bytes: number, revision?: string];
interface Plan {
  /** The size of the whole site. */
  bytes: number;
  /** What is missing or out of date, in steps that must finish one before the other. */
  steps: Item[][];
}
interface Run {
  stopped: boolean;
  /** Settles when the run has let go of the worker. */
  finished: Promise<void>;
}
/** none: no worker that can save the site, so there is nothing to show. */
type View = 'none' | 'offer' | 'saving' | 'saved' | 'failed';

const AT_ONCE = 6;
/** The second click of a double click must not press the button that has just taken the place of the first. */
const SETTLE_MS = 500;

/** Each view: the note before the button, the button, and its full name for a screen reader. */
const WORDS: Record<Exclude<View, 'none'>, { note: string; button: string; name: string }> = {
  offer: { note: '', button: 'Save for offline', name: 'Save for offline' },
  saving: { note: 'Saving', button: 'Stop', name: 'Stop saving' },
  saved: { note: 'Saved for offline', button: 'Remove', name: 'Remove the offline copy' },
  failed: { note: 'Not everything is saved', button: 'Try again', name: 'Try again to save for offline' },
};

let view: View = 'none';
let savedBytes = 0;
let totalBytes = 0;
let changedAt = 0;
let checkedAt = 0;
let run: Run | null = null;
/** A removal under way: a new download waits for it. */
let removing: Promise<unknown> = Promise.resolve();

const savesData = (): boolean => (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData === true;

function render(): void {
  const host = document.querySelector<HTMLElement>('[data-offline]');
  if (!host) return;
  host.hidden = view === 'none';
  if (view === 'none') return;
  const { note, button, name } = WORDS[view];
  const noteEl = host.querySelector('[data-offline-note]');
  const buttonEl = host.querySelector('[data-offline-button]');
  const sizeEl = host.querySelector<HTMLElement>('[data-offline-size]');
  // The size is known once the plan is in.
  const progress = view === 'saving' && totalBytes ? ` ${Math.floor(savedBytes / 1e6)} of ${Math.round(totalBytes / 1e6)} MB` : '';
  if (noteEl) noteEl.textContent = note + progress;
  if (buttonEl) {
    buttonEl.textContent = button;
    buttonEl.setAttribute('aria-label', name);
  }
  if (sizeEl) sizeEl.hidden = view !== 'offer';
}

/** Shows a view; `say` is what a screen reader hears. */
function show(next: View, say = ''): void {
  if (view !== 'none' && view !== next) changedAt = Date.now();
  view = next;
  render();
  const live = document.querySelector('[data-offline-live]');
  if (live && say) live.textContent = say;
}

/** Saves the items, AT_ONCE at a time, each with one more try. The rest goes on after a failure, so that a new start has less to do. */
async function saveAll(items: Item[], current: Run): Promise<void> {
  const queue = [...items];
  const work = async (): Promise<void> => {
    for (let item = queue.shift(); item && !current.stopped; item = queue.shift()) {
      const [path, bytes, revision] = item;
      const save = () => askWorker({ type: 'save', path, revision });
      await save().catch(save);
      savedBytes += bytes;
      if (run === current && view === 'saving') render();
    }
  };
  const results = await Promise.allSettled(Array.from({ length: Math.min(AT_ONCE, queue.length) }, work));
  const failure = results.find((r) => r.status === 'rejected');
  if (failure) throw failure.reason;
}

/** Saves what is missing. `quiet` brings a finished copy up to date without a word: if that fails, the copy still works as it was. */
function save(quiet = false): void {
  if (run) return;
  const current: Run = { stopped: false, finished: Promise.resolve() };
  run = current;
  checkedAt = Date.now();
  if (!quiet) {
    savedBytes = totalBytes = 0;
    show('saving', 'Saving the whole atlas on this device.');
  }
  current.finished = (async () => {
    try {
      await removing;
      const plan = await askWorker<Plan>({ type: 'plan' });
      totalBytes = plan.bytes;
      savedBytes = plan.bytes - plan.steps.flat().reduce((sum, [, bytes]) => sum + bytes, 0);
      if (!quiet) render();
      for (const step of plan.steps) await saveAll(step, current);
      if (current.stopped) return;
      await askWorker({ type: 'done' });
      if (!quiet && !current.stopped) show('saved', 'The whole atlas is saved on this device.');
    } catch {
      if (!quiet && !current.stopped) show('failed', 'Saving did not finish. Check the connection and try again.');
    } finally {
      if (run === current) run = null;
    }
  })();
}

/** Stops a download or removes the finished copy: either way only the pages the reader has opened stay saved. */
function remove(): void {
  const current = run;
  run = null;
  if (current) current.stopped = true;
  show('offer', view === 'saving' ? 'Saving stopped.' : 'The offline copy is removed.');
  removing = Promise.resolve(current?.finished).then(() => askWorker({ type: 'remove' }).catch(() => undefined));
}

function onClick(event: MouseEvent): void {
  if (!(event.target as Element | null)?.closest('[data-offline-button]') || Date.now() - changedAt < SETTLE_MS) return;
  if (view === 'saving' || view === 'saved') return remove();
  // Asks the browser not to clear the copy when the device runs short of space.
  void navigator.storage?.persist?.().catch(() => undefined);
  save();
}

/** On every page load: shows the control as it stands, and looks after the copy of the site when there is one. */
export function initOffline(): void {
  if (view !== 'none') {
    render();
    if (view === 'saved' && !savesData() && Date.now() - checkedAt > UPDATE_INTERVAL_MS) whenSettled(() => save(true));
    return;
  }
  if (!('serviceWorker' in navigator)) return;
  whenSettled(() => {
    askWorker<{ saved: 'no' | 'part' | 'all' }>({ type: 'state' }, 10_000).then(
      ({ saved }) => {
        if (view !== 'none') return;
        document.addEventListener('click', onClick);
        if (saved === 'no') return show('offer');
        if (saved === 'part') return savesData() ? show('failed') : save();
        show('saved');
        if (!savesData()) save(true);
      },
      () => undefined,
    );
  });
}
