import { useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';
import { getJSON, setJSON } from '../../lib/storage';
import { downloadText } from '../../lib/client/download';
import { NOTES_EVENT, NOTES_KEY, exportJSON, exportMarkdown, importJSON, importMarkdown, mergeStores, normalizeStore, setNote, type NotesStore } from '../protocol/lib/notes';
import { excerpt, noteTitle, searchRows, toRows, type NoteSort, type ScopeInfo } from './lib/notes-hub';

interface Props {
  scopes: Record<string, ScopeInfo>;
  titles: Record<string, string>;
  /** A protocol page whose notes panel the empty state points to. */
  example?: { name: string; href: string };
}

const readStore = (): NotesStore => normalizeStore(getJSON<unknown>(NOTES_KEY, {}));

/**
 * Every note from the shared atlas:notes store (written by each protocol
 * page's NotesPanel) in one list: search, filter, edit, delete, export and
 * import as Markdown or JSON. Nothing leaves the browser.
 */
export default function NotesHub({ scopes, titles, example }: Props) {
  const [store, setStore] = useState<NotesStore>({});
  const [query, setQuery] = useState('');
  const [scope, setScope] = useState('');
  const [sort, setSort] = useState<NoteSort>('updated');
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const [confirming, setConfirming] = useState<string | null>(null);
  const [status, setStatus] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);
  const editorRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    const refresh = () => setStore(readStore());
    refresh();
    document.addEventListener(NOTES_EVENT, refresh);
    window.addEventListener('storage', refresh);
    return () => {
      document.removeEventListener(NOTES_EVENT, refresh);
      window.removeEventListener('storage', refresh);
    };
  }, []);

  // Edit moves focus into the note's editor, with the caret at the end of the text.
  useEffect(() => {
    const el = editorRef.current;
    if (!editing || !el) return;
    el.focus();
    el.setSelectionRange(el.value.length, el.value.length);
  }, [editing]);

  const rows = useMemo(() => toRows(store, scopes, titles), [store, scopes, titles]);
  const shown = useMemo(() => searchRows(rows, query, scope, sort), [rows, query, scope, sort]);
  const scopeOptions = useMemo(() => [...new Set(rows.map((r) => r.scope))].sort(), [rows]);

  const persist = (next: NotesStore, message: string) => {
    setJSON(NOTES_KEY, next);
    setStore(next);
    setStatus(message);
    document.dispatchEvent(new CustomEvent(NOTES_EVENT));
  };

  const doExport = (format: 'json' | 'md', onlyShown: boolean) => {
    const all = readStore();
    const data: NotesStore = onlyShown ? Object.fromEntries(shown.map((r) => [r.key, all[r.key]!]).filter(([, v]) => v)) : all;
    const now = new Date().toISOString();
    const base = onlyShown ? 'atlas-notes-filtered' : 'atlas-notes';
    if (format === 'json') downloadText(`${base}.json`, exportJSON(data, now), 'application/json');
    else downloadText(`${base}.md`, exportMarkdown(data, now, (k) => noteTitle(k, scopes, titles)), 'text/markdown');
    setStatus(`Exported ${Object.keys(data).length} notes as ${format === 'json' ? 'JSON' : 'Markdown'}.`);
  };

  const onImport = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.currentTarget.files?.[0];
    e.currentTarget.value = '';
    if (!file) return;
    try {
      const raw = await file.text();
      const incoming = /\.json$/i.test(file.name) || raw.trim().startsWith('{') ? importJSON(raw) : importMarkdown(raw);
      const count = Object.keys(incoming).length;
      if (!count) {
        setStatus('No notes found in that file.');
        return;
      }
      persist(mergeStores(readStore(), incoming), `Imported ${count} notes. Newer notes win when keys match.`);
    } catch {
      setStatus('That file could not be read as Atlas notes.');
    }
  };

  const save = (key: string) => {
    persist(setNote(readStore(), key, draft, new Date().toISOString()), draft.trim() ? 'Note saved.' : 'Empty note removed.');
    setEditing(null);
  };

  const remove = (key: string) => {
    persist(setNote(readStore(), key, '', new Date().toISOString()), 'Note deleted.');
    setConfirming(null);
  };

  const filtered = Boolean(query || scope);

  return (
    <div className="notes-hub" data-no-copy-link="">
      <div className="notes-bar" role="group" aria-label="Find and export notes">
        <label className="notes-field notes-field--search">
          <span className="notes-field__label">Search notes</span>
          <input
            className="input"
            type="search"
            value={query}
            onChange={(e) => setQuery(e.currentTarget.value)}
            placeholder="Words in the note or section"
            enterKeyHint="search"
          />
        </label>
        <label className="notes-field">
          <span className="notes-field__label">Page</span>
          <span className="notes-select">
            <select className="select" value={scope} onChange={(e) => setScope(e.currentTarget.value)}>
              <option value="">All pages</option>
              {scopeOptions.map((s) => (
                <option key={s} value={s}>
                  {scopes[s]?.name ?? s}
                </option>
              ))}
            </select>
          </span>
        </label>
        <label className="notes-field">
          <span className="notes-field__label">Sort</span>
          <span className="notes-select">
            <select className="select" value={sort} onChange={(e) => setSort(e.currentTarget.value as NoteSort)}>
              <option value="updated">Last edited first</option>
              <option value="scope">By page and section</option>
            </select>
          </span>
        </label>
        <div className="notes-bar__actions">
          <button type="button" className="btn" onClick={() => doExport('md', false)}>
            Export Markdown
          </button>
          <button type="button" className="btn" onClick={() => doExport('json', false)}>
            Export JSON
          </button>
          {filtered && (
            <button type="button" className="btn btn--ghost" onClick={() => doExport('md', true)}>
              Export shown as Markdown
            </button>
          )}
          <button type="button" className="btn btn--ghost" onClick={() => fileRef.current?.click()}>
            Import
          </button>
          <input
            ref={fileRef}
            type="file"
            accept=".json,.md,.markdown,application/json,text/markdown,text/plain"
            className="sr-only"
            tabIndex={-1}
            aria-label="Import notes file"
            onChange={onImport}
          />
        </div>
      </div>
      <p className="notes-hub__status" role="status">
        {status || (rows.length ? `${shown.length} of ${rows.length} notes shown.` : '')}
      </p>

      {rows.length === 0 ? (
        <div className="notes-empty">
          <span className="notes-empty__mark" aria-hidden="true"></span>
          <p className="notes-empty__title">No notes yet</p>
          <p className="notes-empty__text">
            Every protocol page ends with a notes panel (section T). Notes you write there, and issues you flag from the footer, appear here. You can
            also import a Markdown or JSON export.
          </p>
          <div className="notes-empty__actions">
            {example && (
              <a className="btn btn--primary" href={example.href}>
                Write a note on the {example.name} page
              </a>
            )}
            <button type="button" className="btn" onClick={() => fileRef.current?.click()}>
              Import a file
            </button>
          </div>
        </div>
      ) : shown.length === 0 ? (
        <div className="notes-empty notes-empty--filtered">
          <p className="notes-empty__title">No note matches</p>
          <div className="notes-empty__actions">
            <button
              type="button"
              className="btn"
              onClick={() => {
                setQuery('');
                setScope('');
              }}
            >
              Show all notes
            </button>
          </div>
        </div>
      ) : (
        <ul className="notes-hub__list">
          {shown.map((r) => (
            <li key={r.key} className="note-row" data-editing={editing === r.key || undefined}>
              <div className="note-row__head">
                <span className="note-row__title">
                  {r.href ? <a href={r.href}>{`${r.scopeName}: ${r.sectionTitle}`}</a> : `${r.scopeName}: ${r.sectionTitle}`}
                </span>
                {r.updated && (
                  <time className="note-row__date" dateTime={r.updated}>
                    {r.updated.slice(0, 10)}
                  </time>
                )}
              </div>
              {editing === r.key ? (
                <>
                  <label className="sr-only" htmlFor={`edit-${r.key}`}>
                    Edit note for {r.scopeName}: {r.sectionTitle}
                  </label>
                  <textarea
                    ref={editorRef}
                    className="input note-row__editor"
                    id={`edit-${r.key}`}
                    rows={6}
                    value={draft}
                    onChange={(e) => setDraft(e.currentTarget.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Escape') setEditing(null);
                    }}
                  />
                  <div className="note-row__tools">
                    <button type="button" className="btn btn--primary btn--sm" onClick={() => save(r.key)}>
                      Save
                    </button>
                    <button type="button" className="btn btn--ghost btn--sm" onClick={() => setEditing(null)}>
                      Cancel
                    </button>
                  </div>
                </>
              ) : (
                <>
                  <p className="note-row__text">{query ? excerpt(r.text, query, 240) : r.text}</p>
                  <div className="note-row__tools">
                    <button
                      type="button"
                      className="btn btn--sm"
                      onClick={() => {
                        setEditing(r.key);
                        setDraft(r.text);
                        setConfirming(null);
                      }}
                    >
                      Edit<span className="sr-only"> note for {r.scopeName}: {r.sectionTitle}</span>
                    </button>
                    {confirming === r.key ? (
                      <>
                        <button type="button" className="btn btn--sm notes-danger" onClick={() => remove(r.key)}>
                          Confirm delete
                        </button>
                        <button type="button" className="btn btn--ghost btn--sm" onClick={() => setConfirming(null)}>
                          Keep it
                        </button>
                      </>
                    ) : (
                      <button type="button" className="btn btn--ghost btn--sm" onClick={() => setConfirming(r.key)}>
                        Delete<span className="sr-only"> note for {r.scopeName}: {r.sectionTitle}</span>
                      </button>
                    )}
                  </div>
                </>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
