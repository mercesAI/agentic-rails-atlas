/**
 * The element id a URL fragment names: the `#` dropped and percent escapes decoded. A malformed escape (a cut-off or
 * hand-typed link such as `#50%`) gives the raw text back instead of throwing, so a script that reads the fragment
 * on load still binds its controls.
 */
export function fragmentId(hash: string): string {
  const raw = hash.startsWith('#') ? hash.slice(1) : hash;
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}
