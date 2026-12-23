import { Component, useCallback, useEffect, useMemo, useState, type ComponentType, type CSSProperties, type ErrorInfo, type ReactNode } from 'react';
import { FrameContext, type FrameApi } from '../playground/frame';
import { Icon } from '../playground/icons';
import { RESERVE, reserveVars } from '../playground/reserve';
import { richText } from './text';

interface Props {
  /** Protocol slug; the frame loads src/playgrounds/<slug>/Playground.tsx on mount. */
  slug?: string;
  /** Spec version the simulation follows. */
  specVersion: string;
  title?: string;
  /** Render these instead of loading a playground module. */
  children?: ReactNode;
}

interface Playground {
  Bench: ComponentType;
  css: string;
}

// Vite resolves these at build time; each playground becomes its own chunk, loaded only when the frame mounts. Its styles
// come with it as text: a CSS import in Playground.tsx would put the styles of all eight on every protocol page, because
// Astro links the CSS of everything a page may load.
const PLAYGROUNDS = import.meta.glob<{ default: ComponentType }>('../../playgrounds/*/Playground.tsx');
const STYLES = import.meta.glob<string>('../../playgrounds/*/playground.css', { query: '?inline', import: 'default' });

function loaderFor(slug: string): (() => Promise<Playground>) | undefined {
  const bench = PLAYGROUNDS[`../../playgrounds/${slug}/Playground.tsx`];
  const styles = STYLES[`../../playgrounds/${slug}/playground.css`];
  return bench && (async () => {
    const [module, css] = await Promise.all([bench(), styles?.() ?? '']);
    return { Bench: module.default, css };
  });
}

/** The id of the hidden copy of the current run that "Copy run as JSON" copies (the page's copy contract). */
const RUN_ID = 'pg-run';
/**
 * How long the bench stays hidden after it mounts (ms): a frame or two for its first layout, or, for a bench that runs
 * its simulation on mount (RESERVE firstRun), until that run is reported and at most a second.
 */
const SETTLE_MS = 150;
const FIRST_RUN_MS = 1000;

class Boundary extends Component<{ children: ReactNode; onReset: () => void }, { error: string | null }> {
  state = { error: null as string | null };
  static getDerivedStateFromError(err: unknown) {
    return { error: err instanceof Error ? err.message : String(err) };
  }
  componentDidCatch(_err: unknown, _info: ErrorInfo) {
    // Errors stay in the browser; nothing is reported anywhere.
  }
  render() {
    if (this.state.error) {
      return (
        <div className="pg__error" role="alert">
          <p>The simulation stopped with an error: {this.state.error}</p>
          <button
            type="button"
            className="btn"
            onClick={() => {
              this.setState({ error: null });
              this.props.onReset();
            }}
          >
            Reset the simulation
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

/**
 * Frame for every playground: the "Simulation, no real funds" badge, the spec version, "Copy run as JSON", Reset and
 * the note about keys and the network. Until the playground mounts, its body keeps the height the playground will
 * take (RESERVE), so nothing below moves when it arrives.
 */
export default function PlaygroundFrame({ slug, specVersion, title, children }: Props) {
  const [playground, setPlayground] = useState<Playground | null>(null);
  const [state, setState] = useState<'idle' | 'loading' | 'ready' | 'missing' | 'error'>(children ? 'ready' : 'idle');
  const [resetKey, setResetKey] = useState(0);
  const [run, setRun] = useState<unknown>(null);
  // After the module mounts, the body keeps its reserved height and hides the bench for its first frames, and a bench
  // that runs on mount until its first run is on screen: showing it half built would move it and everything below.
  const [settled, setSettled] = useState(Boolean(children));

  useEffect(() => {
    if (children || !slug) return;
    const load = loaderFor(slug);
    if (!load) {
      setState('missing');
      return;
    }
    let alive = true;
    setState('loading');
    load()
      .then((loaded) => {
        if (!alive) return;
        setPlayground(loaded);
        setState('ready');
      })
      .catch(() => alive && setState('error'));
    return () => {
      alive = false;
    };
  }, [slug, children]);

  const reset = useCallback(() => {
    setRun(null);
    setResetKey((k) => k + 1);
  }, []);
  const api = useMemo<FrameApi>(() => ({ reset, report: setRun }), [reset]);
  const runText = useMemo(
    () => (run === null ? '' : JSON.stringify({ playground: slug ?? title ?? 'playground', specVersion, simulation: 'Simulation, no real funds', run }, null, 2)),
    [run, slug, title, specVersion],
  );
  useEffect(() => {
    if (state !== 'ready' || settled) return;
    if (run !== null) {
      setSettled(true);
      return;
    }
    const t = window.setTimeout(() => setSettled(true), slug && RESERVE[slug]?.firstRun ? FIRST_RUN_MS : SETTLE_MS);
    return () => window.clearTimeout(t);
  }, [state, run, settled, slug]);
  const settling = state === 'ready' && !settled;
  const busy = state === 'idle' || state === 'loading' || settling;
  const reserve = slug ? RESERVE[slug] : undefined;
  const style = reserve ? (reserveVars(reserve) as CSSProperties) : undefined;

  return (
    <div className="pg" data-pg={slug} style={style}>
      <div className="pg__bar">
        <p className="pg__label">
          <span className="pg__badge">
            <Icon name="flask" />
            Simulation, no real funds
          </span>
          <span className="pg__version">
            Follows spec version <span className="pg__version-value">{richText(specVersion)}</span>
          </span>
        </p>
        <div className="pg__actions">
          <button type="button" className="btn btn--sm" data-copy-target={RUN_ID} data-copy-what="Run as JSON" disabled={!runText}>
            <Icon name="copy" />
            Copy run as JSON
          </button>
          <button type="button" className="btn btn--sm" onClick={reset} disabled={state !== 'ready'}>
            <Icon name="reset" />
            Reset
          </button>
        </div>
      </div>
      {/* A labeled region, so the title is exposed; a plain div ignores aria-label. */}
      {/* Busy until the simulation has shown its first run, including the server render ('idle'), which shows the
          loading note; while it settles the note sits over the hidden bench (kit.css). */}
      <div className="pg__body" role={title ? 'region' : undefined} aria-busy={busy} aria-label={title} data-settling={settling ? '' : undefined}>
        {playground?.css && <style>{playground.css}</style>}
        {state === 'ready' && (
          <FrameContext.Provider value={api}>
            <Boundary key={resetKey} onReset={reset}>
              {children ?? (playground ? <playground.Bench /> : null)}
            </Boundary>
          </FrameContext.Provider>
        )}
        {busy && <p className="pg__status">Loading the simulation.</p>}
        {state === 'missing' && <p className="pg__status">The simulation for this protocol is not built yet.</p>}
        {state === 'error' && <p className="pg__status">The simulation could not be loaded. Reload the page to try again.</p>}
      </div>
      <details className="pg__about disclosure">
        <summary>About this simulation</summary>
        <p>
          Keys are generated in this browser for this session only, on test chain identifiers or fixture data. No wallet
          connects, and the simulation sends nothing to a network.
        </p>
      </details>
      <pre id={RUN_ID} className="pg__run" hidden>
        {runText}
      </pre>
    </div>
  );
}
