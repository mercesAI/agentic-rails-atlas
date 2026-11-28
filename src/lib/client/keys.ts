/**
 * The site's keyboard shortcuts (lib/shortcuts.ts): `/` or Cmd/Ctrl+K search and `?` help open the command palette
 * (through an `atlas:open-palette` event, so the palette island loads on that first use: lib/client/directive-demand.ts),
 * `g h`, `g c` and `g s` go to a page, `j` and `k` move between sections. One listener on the document, set up once;
 * Base.astro calls initKeys on every page load, which also marks the palette's dialog with data-shortcuts="ready" once
 * the keys listen (the end-to-end tests wait for it before pressing j or k).
 */
import { navigate } from 'astro:transitions/client';
import { createShortcutMatcher, jumpSection } from '../shortcuts';

let bound = false;

export function initKeys(): void {
  if (!bound) {
    bound = true;
    const match = createShortcutMatcher();
    document.addEventListener('keydown', (e) => {
      // An open dialog (the palette itself, the citation drawer, a diagram view) owns the keyboard.
      if (document.querySelector('dialog[open]')) return;
      const action = match(e);
      if (!action) return;
      e.preventDefault();
      if (action.type === 'search' || action.type === 'help') {
        document.dispatchEvent(new CustomEvent('atlas:open-palette', { detail: action.type }));
      } else if (action.type === 'go') void navigate(action.href);
      else jumpSection(action.dir);
    });
  }
  document.querySelector('dialog.command-palette')?.setAttribute('data-shortcuts', 'ready');
}
