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
 * compared as JSON, so a new object with the same content does not re-render the frame.
 */
export function useRunReport(run: unknown): void {
  const { report } = useFrame();
  const json = run === null || run === undefined ? '' : JSON.stringify(run);
  useEffect(() => {
    report(json ? (JSON.parse(json) as unknown) : null);
  }, [json, report]);
  // A remount (Reset) starts without a run.
  useEffect(() => () => report(null), [report]);
}
