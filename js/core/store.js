// State, commits, undo/redo and events. See docs/ARCHITECTURE.md, "Store".
//
// Undo works per document: each document has its own history of whole-`pages` snapshots. A commit
// edits a deep copy of `doc.pages`, so the previous object is never touched and doubles as the undo
// snapshot. Only `doc.pages` is versioned; other fields of the draft are ignored.
// Treat everything the store hands out as read-only and change it only through `commit`.

import { createEmitter } from './emitter.js';
import { createPageData, createProject } from './model.js';

const HISTORY_LIMIT = 200;

/** @typedef {{ type: 'route'|'measure'|'marker'|'point', id: string, routeId?: string } | null} Selection */

export function createStore() {
  const emitter = createEmitter();
  const project = createProject();
  let stepCounter = 0; // gives every committed change an id, so a toast can tell whether its change is still the latest
  /** @type {Map<string, { undo: any[], redo: any[], savedPages: any }>} */
  const histories = new Map();
  let activeDocId = null;
  let activePageIndex = 0;
  /** @type {Selection} */
  let selection = null;
  let dirty = false;
  // Set when unsaved measurements were thrown away (a changed document was closed).
  let lostData = false;
  // The page each document was last showing, so coming back to a file lands where the user left it.
  const lastPage = new Map();

  const findDoc = (docId) => project.documents.find((d) => d.id === docId) ?? null;
  const need = (docId) => {
    const doc = findDoc(docId);
    if (!doc) throw new Error(`No open document with id ${docId}`);
    return doc;
  };
  
  function refreshDirty() {
    const now = lostData || project.documents.some((d) => d.pages !== histories.get(d.id).savedPages);
    if (now !== dirty) {
      dirty = now;
      emitter.emit('dirty', dirty);
    }
  }

  function selectionExists(sel) {
    const page = store.activePage();
    if (!sel || !page) return !sel;
    if (sel.type === 'measure') return page.measures.some((m) => m.id === sel.id);
    const route = page.routes.find((r) => r.id === (sel.type === 'route' ? sel.id : sel.routeId));
    if (!route) return false;
    if (sel.type === 'route') return true;
    if (sel.type === 'point') return route.points.some((p) => p.id === sel.id);
    return route.markers.some((m) => m.id === sel.id);
  }

  function setSelection(sel) {
    const next = sel ?? null;
    const same =
      (selection === null && next === null) ||
      (selection && next && selection.type === next.type && selection.id === next.id && selection.routeId === next.routeId);
    if (same) return;
    selection = next;
    emitter.emit('selection', selection);
  }

  function pageChanged(docId, kind, label, pages) {
    if (docId === activeDocId) {
      if (!selectionExists(selection)) setSelection(null);
      emitter.emit('page', { docId, kind, label, pages });
    }
    changed();
  }

  /** After any change of what a save file would hold. */
  function changed() {
    refreshDirty();
    emitter.emit('change');
  }

  /** Indexes of the pages that differ between two `pages` snapshots, in order. */
  function changedPages(a, b) {
    const out = [];
    for (const key of Object.keys(a)) {
      if (a[key] !== b[key] && JSON.stringify(a[key]) !== JSON.stringify(b[key])) out.push(Number(key));
    }
    return out.sort((x, y) => x - y);
  }

  function shift(docId, from, to, kind) {
    const doc = need(docId);
    const h = histories.get(docId);
    const entry = h[from].pop();
    if (!entry) return false;
    h[to].push(entry);
    doc.pages = from === 'undo' ? entry.before : entry.after;
    pageChanged(docId, kind, entry.label, changedPages(entry.before, entry.after));
    return true;
  }

  const store = {
    project,
    get activeDocId() { return activeDocId; },
    get activePageIndex() { return activePageIndex; },
    get selection() { return selection; },
    get dirty() { return dirty; },

    /** @returns {import('./model.js').PageData | null} */
    activePage() {
      const doc = findDoc(activeDocId);
      return doc ? doc.pages[activePageIndex] ?? null : null;
    },

    activeDoc() {
      return findDoc(activeDocId);
    },

    getDoc: findDoc,

    /**
     * Runs `fn` on a draft of the document. If it changes something, that is one undo step.
     * If `fn` throws, nothing changes and the error is rethrown.
     * @returns {boolean} whether anything changed
     */
    commit(docId, label, fn) {
      const doc = need(docId);
      const before = doc.pages;
      const draft = { ...doc, pages: structuredClone(before) };
      fn(draft);
      if (JSON.stringify(draft.pages) === JSON.stringify(before)) return false;
      const h = histories.get(docId);
      h.undo.push({ id: ++stepCounter, label, before, after: draft.pages });
      if (h.undo.length > HISTORY_LIMIT) h.undo.shift();
      h.redo.length = 0;
      doc.pages = draft.pages;
      pageChanged(docId, 'commit', label);
      return true;
    },

    /** The id of the latest undoable change of a document, or null. A toast keeps it to know its change is still the latest. */
    latestStepId(docId) {
      return histories.get(docId)?.undo.at(-1)?.id ?? null;
    },

    undo() {
      return activeDocId !== null && shift(activeDocId, 'undo', 'redo', 'undo');
    },
    redo() {
      return activeDocId !== null && shift(activeDocId, 'redo', 'undo', 'redo');
    },
    canUndo() {
      return activeDocId !== null && histories.get(activeDocId).undo.length > 0;
    },
    canRedo() {
      return activeDocId !== null && histories.get(activeDocId).redo.length > 0;
    },
    /** Label of the step undo would revert, or null. */
    undoLabel() {
      const u = activeDocId !== null ? histories.get(activeDocId).undo : [];
      return u.length ? u[u.length - 1].label : null;
    },
    redoLabel() {
      const r = activeDocId !== null ? histories.get(activeDocId).redo : [];
      return r.length ? r[r.length - 1].label : null;
    },

    /** Without `pageIndex`, a document opens on the page it was last showing (the first, when it is new). */
    setActive(docId, pageIndex = docId === null ? 0 : lastPage.get(docId) ?? 0) {
      const doc = docId === null ? null : need(docId);
      if (doc && !(Number.isInteger(pageIndex) && pageIndex >= 0 && pageIndex < Math.max(doc.pageCount, 1))) {
        throw new Error(`Page ${pageIndex} is outside ${doc.name}`);
      }
      if (docId === activeDocId && pageIndex === activePageIndex) return;
      activeDocId = docId;
      activePageIndex = doc ? pageIndex : 0;
      if (doc) lastPage.set(doc.id, pageIndex);
      setSelection(null);
      emitter.emit('active', { docId: activeDocId, pageIndex: activePageIndex });
    },

    setSelection,

    /** Adds an open document. The first one becomes active. Opening a file is not an edit. */
    addDocument(doc) {
      if (findDoc(doc.id)) throw new Error(`Document id ${doc.id} is already open`);
      project.documents.push(doc);
      histories.set(doc.id, { undo: [], redo: [], savedPages: doc.pages });
      emitter.emit('documents', { type: 'add', docId: doc.id });
      if (activeDocId === null) store.setActive(doc.id, 0);
      changed();
    },

    /** Closes a document and drops its history. The neighbouring tab becomes active. */
    removeDocument(docId) {
      const doc = need(docId);
      const index = project.documents.indexOf(doc);
      if (doc.pages !== histories.get(docId).savedPages) lostData = true;
      const wasActive = docId === activeDocId;
      project.documents.splice(index, 1);
      histories.delete(docId);
      lastPage.delete(docId);
      // Move the active tab first so listeners of 'documents' never see an active document that is gone.
      const next = wasActive ? project.documents[index] ?? project.documents[index - 1] ?? null : null;
      const hadSelection = wasActive && selection !== null;
      if (wasActive) {
        activeDocId = next ? next.id : null;
        activePageIndex = next ? lastPage.get(next.id) ?? 0 : 0;
        selection = null;
      }
      emitter.emit('documents', { type: 'remove', docId });
      if (wasActive) {
        if (hadSelection) emitter.emit('selection', null);
        emitter.emit('active', { docId: activeDocId, pageIndex: activePageIndex });
      }
      changed();
    },

    /** Moves a document to another place in the tab order. */
    moveDocument(docId, toIndex) {
      const doc = need(docId);
      const from = project.documents.indexOf(doc);
      const to = Math.max(0, Math.min(project.documents.length - 1, toIndex));
      if (from === to) return;
      project.documents.splice(from, 1);
      project.documents.splice(to, 0, doc);
      emitter.emit('documents', { type: 'move', docId });
    },

    /** True when the document has changes that were not saved (undoing back to the saved state counts as saved). */
    hasUnsavedChanges(docId) {
      return need(docId).pages !== histories.get(docId).savedPages;
    },

    /**
     * Swaps in measured data, for example from a save file, and clears that document's history.
     * Pages missing from `pages` are reset to empty ones of the same size. It counts as a change:
     * call `markSaved()` afterwards if the data came from a file, or pass `{ saved: true }` to make this document's new data
     * its saved state without touching the others.
     */
    replaceDocumentData(docId, pages, { saved = false } = {}) {
      const doc = need(docId);
      const next = {};
      for (const [key, old] of Object.entries(doc.pages)) next[key] = pages[key] ?? createPageData(old);
      doc.pages = next;
      const h = histories.get(docId);
      h.undo.length = 0;
      h.redo.length = 0;
      if (saved) h.savedPages = doc.pages;
      // 'page' is for the active document only; everyone else hears about it on 'documents'.
      emitter.emit('documents', { type: 'data', docId });
      if (docId === activeDocId) {
        if (!selectionExists(selection)) setSelection(null);
        emitter.emit('page', { docId, kind: 'replace', label: 'Load' });
      }
      changed();
    },

    /**
     * Records the current data as saved. Pass the `pages` objects that were written (`{ [docId]: pages }`) when edits could
     * have happened since: a document whose data has moved on stays changed.
     */
    markSaved(written) {
      lostData = false;
      for (const d of project.documents) histories.get(d.id).savedPages = written ? written[d.id] ?? histories.get(d.id).savedPages : d.pages;
      changed();
    },

    on: emitter.on,
  };
  return store;
}
