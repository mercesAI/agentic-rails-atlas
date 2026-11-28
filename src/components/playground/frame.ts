import { createContext, useContext, useEffect } from 'react';

/** What PlaygroundFrame offers the playground inside it. */
export interface FrameApi {
  /** Remounts the playground (the frame's Reset). */
  reset: () => void;
  /** The current run, as plain data, for "Copy run as JSON"; null while there is none. */
  report: (run: unknown) => void;
}

const noop: FrameApi = { reset: () => undefined, report: () => undefined };

export const FrameContext = createContext<FrameApi>(noop);

export function useFrame(): FrameApi {
  return useContext(FrameContext);
}

/**
 * Hands the current run to the frame. `run` must be plain, serializable data (settings, outcome, steps); it is
 * compared as JSON, so a new object with the same content does not re-render the frame. In a playground whose tab
 * panels all stay mounted, only the visible panel passes `active`, so a hidden one never replaces its run.
 */
export function useRunReport(run: unknown, active = true): void {
  const { report } = useFrame();
  const json = !active || run === null || run === undefined || run === false ? '' : JSON.stringify(run);
  useEffect(() => {
    if (!active) return;
    report(json ? (JSON.parse(json) as unknown) : null);
  }, [json, report, active]);
  // A remount (Reset) starts without a run.
  useEffect(() => () => report(null), [report]);
}
