/** The custom client directive of astro.config.mjs (lib/client/directive-demand.ts). */
import 'astro';

declare module 'astro' {
  interface AstroClientDirectives {
    /** Hydrate on first use: "palette" (an atlas:open-palette event) or "citations" (a citation marker click). */
    'client:demand'?: 'palette' | 'citations';
  }
}
