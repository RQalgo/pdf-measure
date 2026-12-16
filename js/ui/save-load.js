// Saving and loading the measurements of all open PDFs in one text file (core/project.js has the format).
//
// A browser cannot open the PDFs by itself, so loading a file leaves some of its PDFs "waiting": their measurements are held
// here until the user opens the PDF, then they attach by themselves. Waiting measurements are written back out by the next
// save, so measurements of a PDF that is never opened are never dropped. Closing a PDF that has measurements does the same.
// Nothing is ever merged: when measurements would be replaced, the user chooses, per PDF.

import { createId } from '../core/model.js';
import {
  LIMITS, SaveFileError, baseName, defaultFileName, hasContent, match, parse, sameMeasurements, serialise,
} from '../core/project.js';
import {
  CHANGED_TEXT, changeNotes, contentText, describeDoc, droppedPages, formatWhen, nameOf,
} from './save-text.js';
import {
  canPickFiles, canPickToOpen, downloadText, ensureWritable, pickOpenHandle, pickSaveHandle, writeText,
} from './save-io.js';

const el = (tag, className, text) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
};

/**
 * @param {{ store: ReturnType<typeof import('../core/store.js').createStore>,
 *           toast: ReturnType<typeof import('./toast.js').createToast>,
 *           dialogs: ReturnType<typeof import('./dialogs.js').createDialogs>,
 *           tools: ReturnType<typeof import('../tools/manager.js').createToolManager>,
 *           saveButton: HTMLElement, waitingButton: HTMLElement, saveInput: HTMLInputElement,
 *           openPdfPicker: () => void }} deps
 */
export function createSaveLoad({ store, toast, dialogs, tools, saveButton, waitingButton, saveInput, openPdfPicker }) {
  /** Measurements held for PDFs that are not open: Doc-shaped objects (any `pages`, name, size and fingerprint). */
  let waiting = [];
  /** Waiting entries whose measurements are not in the file on disk. */
  const unsaved = new WeakSet();
  let handle = null;
  let fileName = null;
  /** Differences from the file that the store cannot see: held measurements forgotten or kept out, a file not yet rewritten. */
  let extraDirty = false;
  let waitingVersion = 0;
  let busy = false;
  let queue = Promise.resolve();
  const baseTitle = document.title;

  const isDirty = () => store.dirty || extraDirty;

  function refreshUi() {
    const dirty = isDirty();
    saveButton.classList.toggle('has-changes', dirty);
    saveButton.dataset.dirty = String(dirty);
    saveButton.title = dirty ? 'Save measurements: there are unsaved changes (Ctrl+S)' : 'Save measurements (Ctrl+S)';
    document.title = `${dirty ? '● ' : ''}${fileName ? `${fileName} – ` : ''}${baseTitle}`;
    waitingButton.hidden = waiting.length === 0;
    waitingButton.textContent = `Waiting for ${waiting.length} ${waiting.length === 1 ? 'PDF' : 'PDFs'}`;
  }
  store.on('dirty', refreshUi);

  const holdCopy = (doc) => ({
    id: createId('d'), name: doc.name, byteLength: doc.byteLength, fingerprint: doc.fingerprint, pageCount: doc.pageCount, pages: structuredClone(doc.pages),
  });

  /** Puts measurements from the file onto an open PDF. Pages the PDF does not have are left out; sizes are the PDF's own. */
  function attach(open, saved, { saved: clean }) {
    const pages = {};
    for (const [key, page] of Object.entries(saved.pages)) {
      if (Number(key) >= open.pageCount) continue;
      pages[key] = { ...structuredClone(page), width: open.pages[key].width, height: open.pages[key].height };
    }
    store.replaceDocumentData(open.id, pages, { saved: clean });
  }

  function release(entry) {
    waiting = waiting.filter((w) => w !== entry);
    waitingVersion += 1;
  }

  // ------------------------------------------------------------ dialogs

  function reportContent(report) {
    const root = el('div', 'report');
    const section = (title, items, hint) => {
      if (!items.length) return;
      root.appendChild(el('h3', '', title));
      if (hint) root.appendChild(el('p', 'report-hint', hint));
      const list = el('ul', 'report-list');
      for (const item of items) {
        const li = el('li');
        const text = el('div', 'report-item');
        text.appendChild(el('span', 'report-name', item.name));
        if (item.detail) text.appendChild(el('span', 'report-detail', item.detail));
        li.appendChild(text);
        if (item.entry && report.canForget) {
          const forget = el('button', 'btn btn-small', 'Forget');
          forget.type = 'button';
          forget.title = 'Drop these measurements from the next save';
          forget.addEventListener('click', () => {
            if (forget.dataset.armed) {
              release(item.entry);
              extraDirty = true;
              refreshUi();
              li.remove();
              return;
            }
            forget.dataset.armed = 'yes';
            forget.textContent = 'Click again to forget';
            forget.classList.add('btn-danger');
          });
          li.appendChild(forget);
        }
        list.appendChild(li);
      }
      root.appendChild(list);
    };
    section('Attached', report.found);
    section('Open these PDFs', report.waiting, 'Open them with Open PDFs, or drop them on the window. Their measurements attach by themselves. They are kept in the next save either way.');
    section('Not attached', report.skipped);
    if (report.warnings.length) {
      root.appendChild(el('h3', '', 'Check this'));
      for (const w of report.warnings) root.appendChild(el('p', 'report-warning', w));
    }
    return root;
  }

  /** Shows the outcome of a load, or (from the status bar) the PDFs still waiting. */
  async function showReport(report) {
    const opts = { title: report.title, message: report.message, content: reportContent(report), wide: true };
    if (report.waiting.length) {
      const openThem = await dialogs.confirm({ ...opts, okLabel: 'Open PDFs…', cancelLabel: 'Close' });
      if (openThem) openPdfPicker();
    } else {
      await dialogs.alert({ ...opts, okLabel: 'Close' });
    }
  }

  function waitingReport() {
    return {
      title: 'Measurements waiting for PDFs',
      message: 'These PDFs are not open. Their measurements are kept and written to the next save.',
      found: [], skipped: [], warnings: [], canForget: true,
      waiting: waiting.map((entry) => ({ entry, name: nameOf(entry), detail: describeDoc(entry) })),
    };
  }

  // ------------------------------------------------------------ attaching when a PDF is opened

  async function attachOnOpen(docId) {
    const doc = store.getDoc(docId);
    if (!doc || !waiting.length) return;
    const entries = match(waiting, [doc]).filter((e) => e.open);
    const found = entries.find((e) => e.kind === 'same') ?? entries[0];
    if (!found) return;
    if (found.kind === 'same') {
      attach(doc, found.saved, { saved: !unsaved.has(found.saved) });
      release(found.saved);
      refreshUi();
      toast.info(`Measurements for “${nameOf(doc)}” were attached (${contentText(found.saved)}).`);
      return;
    }
    const ok = await dialogs.confirm({
      title: `“${nameOf(doc)}” has changed`,
      message: CHANGED_TEXT,
      content: notesContent(changeNotes(found)),
      okLabel: 'Attach anyway',
      cancelLabel: 'Skip',
    });
    if (!ok || !store.getDoc(docId)) return;
    attach(doc, found.saved, { saved: false });
    if (!droppedPages(found).length) release(found.saved);
    refreshUi();
  }

  function notesContent(notes) {
    if (!notes.length) return null;
    const list = el('ul', 'report-list report-notes');
    for (const n of notes) list.appendChild(el('li', '', n));
    return list;
  }

  store.on('documents', (e) => {
    if (e.type === 'add') queue = queue.then(() => attachOnOpen(e.docId)).catch((err) => console.error(err));
  });

  // ------------------------------------------------------------ closing a PDF

  /**
   * Call before a PDF is closed. Its measurements are kept as waiting data, so a later save still writes them.
   * They come back when the PDF is opened again.
   */
  function keepForLater(docId) {
    const doc = store.getDoc(docId);
    if (!doc || !hasContent(doc)) return;
    const entry = holdCopy(doc);
    waiting = waiting.filter((w) => w.fingerprint !== doc.fingerprint);
    waiting.push(entry);
    if (store.hasUnsavedChanges(docId)) unsaved.add(entry);
    waitingVersion += 1;
    refreshUi();
  }

  // ------------------------------------------------------------ loading

    async function decide(parsed, source) {
    const open = store.project.documents;
    const plan = match(parsed.documents, open).map((e) => ({ ...e, held: null }));
    const lost = plan.filter((p) => p.kind === 'missing');
    match(lost.map((p) => p.saved), waiting).forEach((m, i) => { if (m.kind === 'same') lost[i].held = m.open; });

    const fields = [];
    const keyed = [];
    for (const p of plan) {
      const name = nameOf(p.saved);
      const has = p.open ? hasContent(p.open) : p.held ? hasContent(p.held) : false;
      let field = null;
      if (p.kind === 'same' && has && !sameMeasurements(p.open, p.saved)) {
        field = {
          label: name, value: 'keep',
          hint: `This PDF already has measurements here (${contentText(p.open)}), and they differ from the file (${contentText(p.saved)}). They are not merged: one replaces the other.`,
          options: [{ value: 'keep', label: 'Keep what is open now' }, { value: 'use', label: 'Use the saved measurements' }],
        };
      } else if (p.kind === 'changed') {
        const notes = changeNotes(p);
        field = {
          label: name, value: 'skip',
          hint: [CHANGED_TEXT, ...notes, has ? `It has measurements here already (${contentText(p.open)}); attaching replaces them.` : ''].filter(Boolean).join(' '),
          options: has
            ? [{ value: 'skip', label: 'Keep what is open now; keep the saved ones waiting' }, { value: 'use', label: 'Replace with the saved measurements' }]
            : [{ value: 'skip', label: 'Do not attach; keep them waiting' }, { value: 'use', label: 'Attach anyway' }],
        };
      } else if (p.kind === 'missing' && p.held && hasContent(p.held) && !sameMeasurements(p.held, p.saved)) {
        field = {
          label: name, value: 'keep',
          hint: `This PDF is not open, but measurements for it are already waiting here (${contentText(p.held)}), and they differ from the file (${contentText(p.saved)}). They are not merged.`,
          options: [{ value: 'keep', label: 'Keep the waiting measurements' }, { value: 'use', label: 'Use the saved measurements' }],
        };
      }
      if (field) {
        field.name = `f${fields.length}`;
        field.type = 'select';
        fields.push(field);
        keyed.push([p, field.name]);
      }
    }
    if (!fields.length) return plan.map((p) => ({ ...p, choice: 'use' }));
    const answer = await dialogs.prompt({
      title: 'Some PDFs already have measurements',
      message: `“${source.name}” was saved ${formatWhen(parsed.savedAt) || 'earlier'}. Choose what to do for each PDF below. Nothing is merged, and Cancel leaves everything as it is.`,
      fields, okLabel: 'Load', wide: true,
    });
    if (!answer) return null;
    const chosen = new Map(keyed.map(([p, key]) => [p, answer[key]]));
    return plan.map((p) => ({ ...p, choice: chosen.get(p) ?? 'use' }));
  }

  async function loadParsed(parsed, source) {
    const plan = await decide(parsed, source);
    if (!plan) {
      toast.info('Load cancelled. Nothing was changed.');
      return;
    }
    const before = new Set(waiting);
    const report = { title: 'Save file loaded', message: `“${source.name}”, saved ${formatWhen(parsed.savedAt) || 'earlier'}.`, found: [], waiting: [], skipped: [], warnings: parsed.warnings, canForget: false };
    let keptSomething = false;
    for (const p of plan) {
      const name = nameOf(p.saved);
      if (p.open && p.kind === 'same') {
        if (p.choice === 'use') {
          attach(p.open, p.saved, { saved: true });
          report.found.push({ name, detail: `${contentText(p.saved)}${p.renamed ? `, saved as “${baseName(p.saved.name)}”` : ''}` });
        } else {
          keptSomething = true;
          report.skipped.push({ name, detail: 'Kept what was open. The saved measurements are replaced when you save.' });
        }
      } else if (p.open) {
        if (p.choice === 'use') {
          attach(p.open, p.saved, { saved: false });
          report.found.push({ name, detail: `${contentText(p.saved)}. ${CHANGED_TEXT} ${changeNotes(p).join(' ')}`.trim() });
          if (droppedPages(p).length) waiting.push(p.saved);
        } else {
          waiting.push(p.saved);
          report.skipped.push({ name, detail: 'The drawing has changed, so the saved measurements were not attached. They stay in the next save.' });
        }
      } else {
        if (p.held && p.choice === 'keep') {
          keptSomething = true;
          report.skipped.push({ name, detail: 'Kept the measurements already waiting. The saved ones are replaced when you save.' });
          continue;
        }
        if (p.held) waiting = waiting.filter((w) => w !== p.held);
        waiting.push(p.saved);
        report.waiting.push({ name, detail: describeDoc(p.saved) });
      }
    }
    // Anything waiting that is not from this file was held from before, and is not in the file on disk.
    const inFile = new Set(plan.map((p) => p.saved));
    const leftover = waiting.some((w) => before.has(w) && !inFile.has(w));
    extraDirty = keptSomething || leftover || waiting.some((w) => unsaved.has(w));
    waitingVersion += 1;
    handle = source.handle ?? null;
    fileName = source.name;
    refreshUi();
    await showReport(report);
  }

  /** Loads a save file chosen or dropped by the user. `fileHandle` (optional) lets a later save overwrite that same file. */
  function loadFile(file, fileHandle = null) {
    queue = queue.then(async () => {
      if (tools.hasUnsavedWork()) {
        toast.error('Finish or cancel the route you are tracing, then load the file.');
        return;
      }
      if (file.size > LIMITS.textChars) {
        await dialogs.alert({ title: 'This file cannot be loaded', message: 'This file is too large to be a PDF Measure save file.' });
        return;
      }
      let parsed;
      try {
        parsed = parse(await file.text());
      } catch (err) {
        if (!(err instanceof SaveFileError)) {
          console.error(err);
          await dialogs.alert({ title: 'This file cannot be loaded', message: `“${file.name}” could not be read. Try again, or try another file.` });
          return;
        }
        await dialogs.alert({ title: 'This file cannot be loaded', message: `“${file.name}”: ${err.message}` });
        return;
      }
      await loadParsed(parsed, { name: file.name, handle: fileHandle });
    }).catch((err) => {
      console.error(err);
      toast.error('The save file could not be loaded. Nothing was changed.');
    });
    return queue;
  }

  /** The Load button: pick a save file. */
  async function chooseSaveFile() {
    if (!canPickToOpen()) {
      saveInput.click();
      return;
    }
    try {
      const picked = await pickOpenHandle();
      if (picked) await loadFile(picked.file, picked.handle);
    } catch (err) {
      console.error(err);
      toast.error('The file picker could not be opened. Try dropping the file on the window instead.');
    }
  }
  saveInput.addEventListener('change', () => {
    const [file] = saveInput.files;
    saveInput.value = '';
    if (file) loadFile(file);
  });

  // ------------------------------------------------------------ saving

  /**
   * Writes the save file. Returns whether it was written. A cancelled picker or a failed write changes nothing: the unsaved
   * state stays, and so does the file on disk (the browser swaps a new file in only when it has been written whole).
   */
  async function save({ saveAs = false } = {}) {
    if (busy) return false;
    const docs = store.project.documents;
    if (!docs.length && !waiting.length) {
      toast.info('Open a PDF first. There is nothing to save yet.');
      return false;
    }
    busy = true;
    try {
      const written = Object.fromEntries(docs.map((d) => [d.id, d.pages]));
      const included = [...waiting];
      const versionThen = waitingVersion;
      const text = serialise(store.project, { waiting });
      const suggested = fileName ?? defaultFileName((docs[0] ?? waiting[0]).name);
      let name;
      if (canPickFiles()) {
        let target = saveAs ? null : handle;
        if (target && !(await ensureWritable(target))) {
          toast.error(`PDF Measure was not allowed to write to “${target.name}”. Your changes are not saved.`, { action: { label: 'Save as…', run: () => save({ saveAs: true }) }, timeout: 15000 });
          return false;
        }
        if (!target) {
          target = await pickSaveHandle(suggested);
          if (!target) {
            toast.info('Save cancelled. Your changes are not saved yet.');
            return false;
          }
        }
        try {
          await writeText(target, text);
        } catch (err) {
          console.error(err);
          toast.error(`Could not save to “${target.name}”. Your changes are still not saved, and the file on disk was not touched.`, { action: { label: 'Save as…', run: () => save({ saveAs: true }) }, timeout: 15000 });
          return false;
        }
        handle = target;
        name = target.name;
      } else {
        downloadText(text, suggested);
        name = suggested;
      }
      fileName = name;
      // Anything that changed while the picker or the write was open is still unsaved.
      store.markSaved(written);
      for (const w of included) unsaved.delete(w);
      extraDirty = waitingVersion !== versionThen;
      refreshUi();
      toast.success(canPickFiles() ? `Saved “${name}”.` : `Saved as the download “${name}”. Look in your Downloads folder.`);
      return true;
    } catch (err) {
      console.error(err);
      toast.error('The save did not work. Your changes are not saved.');
      return false;
    } finally {
      busy = false;
    }
  }

  tools.addShortcut('ctrl+s', () => save());
  tools.addShortcut('ctrl+shift+s', () => save({ saveAs: true }));
  tools.addShortcut('ctrl+shift+o', () => chooseSaveFile());
  waitingButton.addEventListener('click', () => { queue = queue.then(() => showReport(waitingReport())); });
  refreshUi();

  return {
    save, chooseSaveFile, loadFile, keepForLater, isDirty,
    /** Measurements held for PDFs that are not open (a copy, for tests and the header). */
    waiting: () => waiting.map((w) => ({ name: w.name, fingerprint: w.fingerprint })),
    fileName: () => fileName,
    /** Resolves when loading and attaching have finished (not while a question is waiting for an answer). */
    idle: () => queue,
    refresh: refreshUi,
  };
}
