// Saving and loading the measurements of all open PDFs in one text file (core/project.js has the format).
//
// A browser cannot open the PDFs by itself, so loading a file leaves some of its PDFs "waiting": their measurements are held
// here until the user opens the PDF, then they attach by themselves. Waiting measurements are written back out by the next
// save, so measurements of a PDF that is never opened are never dropped. Closing a PDF that has measurements does the same.
// Nothing is ever merged: when measurements would be replaced, the user chooses, per PDF.

import { createId } from '../core/model.js';
import { hiddenValveCount, hiddenValveNote } from '../core/valves.js';
import { isTypingTarget } from '../tools/manager.js';
import {
  LIMITS, SaveFileError, baseName, defaultFileName, hasContent, match, parse, sameMeasurements, serialise,
} from '../core/project.js';
import {
  CHANGED_TEXT, changeNotes, contentText, describeDoc, droppedPages, formatWhen, nameOf,
} from './save-text.js';
import {
  canPickFiles, canPickToOpen, downloadText, ensureWritable, pickOpenHandle, pickSaveHandle, writeText,
} from './save-io.js';
import { shortNames } from './recovery-rules.js';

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
 *           openPdfPicker: () => void, onChange?: () => void }} deps
 *   `onChange` says that what is held or what counts as saved may have changed (the store says its own changes).
 */
export function createSaveLoad({ store, toast, dialogs, tools, saveButton, waitingButton, saveInput, openPdfPicker, onChange = () => {} }) {
  /** Measurements held for PDFs that are not open: Doc-shaped objects (any `pages`, name, size and fingerprint). */
  let waiting = [];
  /** Waiting entries whose measurements are not in the file on disk. */
  const unsaved = new WeakSet();
  let handle = null;
  let fileName = null;
  /** Differences from the file that the store cannot see: held measurements forgotten or kept out, a file not yet rewritten. */
  let extraDirty = false;
  let waitingVersion = 0;
  let saving = false;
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
    onChange();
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
    section(report.recovered ? 'Also here, not in the recovered work' : 'Also here, not in this file', report.extras,
      report.recovered ? 'They are saved with it when you save.' : 'They are added to the file when you save.');
    if (report.warnings.length) {
      root.appendChild(el('h3', '', 'Check this'));
      for (const w of report.warnings) root.appendChild(el('p', 'report-warning', w));
    }
    return root;
  }

  /** Shows the outcome of a load, or (from the link over the drawing) the PDFs still waiting. */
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
      found: [], skipped: [], extras: [], warnings: [], canForget: true,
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
      toast.info(`Measurements for “${nameOf(doc)}” were attached (${contentText(found.saved)}).`, { keep: true });
      return;
    }
    const ok = await dialogs.confirm({
      title: `“${nameOf(doc)}” looks different`,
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
    if (store.hasUnsavedChanges(docId)) unsaved.add(entry);
    hold(entry);
    refreshUi();
  }

  // ------------------------------------------------------------ loading

  /** Puts an entry in the waiting list, replacing any other held for the same PDF (there is at most one per fingerprint). */
  function hold(entry) {
    waiting = waiting.filter((w) => w.fingerprint !== entry.fingerprint);
    waiting.push(entry);
    waitingVersion += 1;
  }

  const PLACEHOLDER = 'Choose\u2026';
  const withPlaceholder = (options) => [{ value: '', label: PLACEHOLDER }, ...options];

  /**
   * Works out what is already held for each PDF in the file and asks, in one dialog, about every difference. Nothing is merged
   * and no answer is preselected. Returns the plan with the answers, or null when the user cancelled.
   */
  async function decide(parsed, source) {
    const plan = match(parsed.documents, store.project.documents).map((e) => ({
      ...e, held: e.kind === 'same' ? null : waiting.find((w) => w.fingerprint === e.saved.fingerprint) ?? null, heldChoice: 'use', choice: 'use',
    }));
    // Recovered work was never saved and has no file, so it is not called that.
    const recovered = source.recovered !== undefined;
    const theirs = recovered ? 'the recovered work' : 'the file';
    const kind = recovered ? 'recovered' : 'saved';
    const fields = [];
    const keyed = [];
    const ask = (p, kind, field) => {
      field.name = `f${fields.length}`;
      field.type = 'select';
      field.value = '';
      field.options = withPlaceholder(field.options);
      fields.push(field);
      keyed.push([p, kind, field.name]);
    };
    for (const p of plan) {
      const name = nameOf(p.saved);
      if (p.held && !sameMeasurements(p.held, p.saved)) {
        ask(p, 'held', {
          label: `${name} (measurements held)`,
          hint: `Measurements for this PDF are already held here (${contentText(p.held)}), and they differ from ${theirs} (${contentText(p.saved)}). They are not merged: one replaces the other.`,
          options: [{ value: 'use', label: recovered ? 'Use the recovered version' : 'Use the file\u2019s version' }, { value: 'keep', label: 'Keep what is held now' }],
        });
      }
      const has = p.open ? hasContent(p.open) : false;
      if (p.kind === 'same' && has && !sameMeasurements(p.open, p.saved)) {
        ask(p, 'open', {
          label: name,
          hint: `This PDF already has measurements here (${contentText(p.open)}), and they differ from ${theirs} (${contentText(p.saved)}). They are not merged: one replaces the other.`,
          options: [{ value: 'keep', label: 'Keep what is open now' }, { value: 'use', label: `Use the ${kind} measurements` }],
        });
      } else if (p.kind === 'changed') {
        ask(p, 'open', {
          label: `${name} (open PDF)`,
          hint: [CHANGED_TEXT, ...changeNotes(p, recovered), has ? `It has measurements here already (${contentText(p.open)}); attaching replaces them.` : ''].filter(Boolean).join(' '),
          options: has
            ? [{ value: 'skip', label: `Keep what is open now; keep the ${kind} ones waiting` }, { value: 'use', label: `Replace with the ${kind} measurements` }]
            : [{ value: 'skip', label: 'Do not attach; keep them waiting' }, { value: 'use', label: 'Attach anyway' }],
        });
      }
    }
    if (!fields.length) return plan;
    const answer = await dialogs.prompt({
      title: 'Some PDFs already have measurements',
      message: `${recovered ? `Recovered work from ${formatWhen(source.recovered)}` : `\u201c${source.name}\u201d was saved ${formatWhen(parsed.savedAt) || 'earlier'}`}. Choose what to do for each PDF below. Nothing is merged, and Cancel leaves everything as it is.`,
      fields, okLabel: recovered ? 'Restore' : 'Load', wide: true, requireAll: true,
    });
    if (!answer) return null;
    for (const [p, kind, key] of keyed) p[kind === 'held' ? 'heldChoice' : 'choice'] = answer[key];
    return plan;
  }

  /**
   * Puts what was read on the page. `source.recovered` is the time of a recovery copy: unsaved work that has no file, and
   * `source.applied` is called once it is all here; not when some of it was left out, so that the copy is kept.
   */
  async function loadParsed(parsed, source) {
    const recovered = source.recovered !== undefined;
    // Held measurements of recovered work are in no file.
    if (recovered) for (const d of parsed.documents) unsaved.add(d);
    const plan = await decide(parsed, source);
    if (!plan) {
      toast.info(recovered ? 'Restore cancelled. Nothing was changed. The recovered copy is kept.' : 'Load cancelled. Nothing was changed.', { keep: true });
      return;
    }
    const report = {
      title: recovered ? 'Unsaved work restored' : 'Save file loaded',
      message: recovered ? `Recovered work from ${formatWhen(source.recovered)}. It is not saved in a file yet.`
        : `\u201c${source.name}\u201d, saved ${formatWhen(parsed.savedAt) || 'earlier'}.`,
      found: [], waiting: [], skipped: [], extras: [], warnings: [...parsed.warnings], canForget: false, recovered,
    };
    let notTaken = false;
    const skip = (name, detail) => { notTaken = true; report.skipped.push({ name, detail }); };
    /** Some measurements read are neither on the page nor held: they are only where they came from. */
    let leftOut = false;
    const keptHeld = () => (recovered ? 'Kept the measurements already held. The recovered ones were not used.' : 'Kept the measurements already held. The saved ones are replaced when you save.');
    for (const p of plan) {
      const name = nameOf(p.saved);
      const keepHeld = p.held && p.heldChoice === 'keep';
      const eff = keepHeld ? p.held : p.saved;
      if (keepHeld) leftOut = true;
      if (p.kind === 'same') {
        if (p.choice === 'use') {
          attach(p.open, p.saved, { saved: !recovered });
          report.found.push({ name, detail: `${contentText(p.saved)}${p.renamed ? `, ${recovered ? 'named' : 'saved as'} \u201c${baseName(p.saved.name)}\u201d` : ''}` });
        } else {
          leftOut = true;
          skip(name, recovered ? 'Kept what was open. The recovered measurements were not used.' : 'Kept what was open. The saved measurements are replaced when you save.');
        }
      } else if (p.kind === 'changed') {
        const info = keepHeld ? match([eff], [p.open])[0] : p;
        if (p.choice === 'use') {
          attach(p.open, eff, { saved: false });
          report.found.push({ name, detail: `${contentText(eff)}. ${CHANGED_TEXT} ${changeNotes(info, recovered).join(' ')}`.trim() });
          if (droppedPages(info).length) hold(eff);
          else if (waiting.includes(eff)) release(eff);
          if (p.held && !keepHeld) release(p.held);
        } else {
          if (!keepHeld && hasContent(eff)) hold(eff);
          skip(name, keepHeld ? keptHeld() : `This PDF is not the one ${recovered ? 'the work was done on' : 'that was saved'}, so the measurements were not attached. They stay in the next save.`);
        }
      } else if (keepHeld) {
        skip(name, keptHeld());
      } else if (hasContent(p.saved)) {
        hold(p.saved);
        report.waiting.push({ name, detail: describeDoc(p.saved) });
      } else if (p.held) release(p.held);
    }
    // Things here that the file does not list: they are added to it by the next save, so the project differs from the file.
    const inFile = new Set(parsed.documents.map((d) => d.fingerprint));
    const matched = new Set(plan.map((p) => p.open).filter(Boolean));
    for (const d of store.project.documents) {
      if (hasContent(d) && !matched.has(d)) report.extras.push({ name: nameOf(d), detail: `${describeDoc(d)}, open` });
    }
    for (const w of waiting) if (!inFile.has(w.fingerprint)) report.extras.push({ name: nameOf(w), detail: `${describeDoc(w)}, held` });
    const valveNote = hiddenValveNote(parsed.documents.reduce((n, d) => n + hiddenValveCount(d), 0));
    if (valveNote) report.warnings.push(valveNote);
    if (recovered) {
      if (leftOut) report.warnings.push('Not all of the recovered work was used. The recovered copy is kept.');
    } else if (notTaken) report.warnings.push('Part of this file was not used, so Save will ask where to save instead of overwriting it.');
    extraDirty = recovered || notTaken || report.extras.length > 0 || waiting.some((w) => unsaved.has(w));
    waitingVersion += 1;
    handle = notTaken || recovered ? null : source.handle ?? null;
    fileName = notTaken || recovered ? null : source.name;
    refreshUi();
    if (!leftOut) await source.applied?.();
    await showReport(report);
  }

  /** The recovery copy (ui/recovery.js): the save file as it would be written now, or null when it would hold nothing. */
  function recoveryCopy() {
    const docs = [...store.project.documents, ...waiting].filter(hasContent);
    if (!docs.length) return null;
    return {
      text: serialise(store.project, { waiting, summary: false }),
      label: shortNames(docs.map(nameOf)),
      routes: docs.reduce((n, d) => n + Object.values(d.pages).reduce((sum, page) => sum + page.routes.length, 0), 0),
    };
  }

  /** Restores a recovery copy the way Load does. */
  function restore(parsed, { at }, applied) {
    const run = queue.then(() => loadParsed(parsed, { name: 'Recovered work', recovered: new Date(at).toISOString(), applied }));
    // A restore that fails must not stop the saves and loads that follow.
    queue = run.catch(() => {});
    return run;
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

  /** Saves one at a time and after any load, so a slow save can never point the target back at an older file. */
  function save(options = {}) {
    if (saving) return queue;
    saving = true;
    const run = queue.then(() => writeSave(options)).finally(() => { saving = false; });
    queue = run.catch(() => {});
    return run;
  }

  /**
   * Writes the save file. Returns whether it was written. A cancelled picker or a failed write changes nothing: the unsaved
   * state stays, and so does the file on disk (the browser swaps a new file in only when it has been written whole).
   */
  async function writeSave({ saveAs = false }) {
    const docs = store.project.documents;
    if (!docs.length && !waiting.length && !extraDirty) {
      toast.info('Open a PDF first. There is nothing to save yet.');
      return false;
    }
    try {
      const written = Object.fromEntries(docs.map((d) => [d.id, d.pages]));
      const included = [...waiting];
      const versionThen = waitingVersion;
      const text = serialise(store.project, { waiting });
      const suggested = fileName ?? defaultFileName((docs[0] ?? waiting[0])?.name);
      let name;
      if (canPickFiles()) {
        let target = saveAs ? null : handle;
        if (target && !(await ensureWritable(target))) {
          toast.error(`PDF Measure was not allowed to write to \u201c${target.name}\u201d. Your changes are not saved.`, { action: { label: 'Save as\u2026', run: () => save({ saveAs: true }) }, timeout: 15000 });
          return false;
        }
        if (!target) {
          target = await pickSaveHandle(suggested);
          if (!target) {
            toast.info('Save cancelled. Your changes are not saved yet.', { keep: true });
            return false;
          }
        }
        try {
          await writeText(target, text);
        } catch (err) {
          console.error(err);
          toast.error(`Could not save to \u201c${target.name}\u201d. Your changes are still not saved, and the file on disk was not touched.`, { action: { label: 'Save as\u2026', run: () => save({ saveAs: true }) }, timeout: 15000 });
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
      const where = canPickFiles() ? `\u201c${name}\u201d` : `as the download \u201c${name}\u201d. Look in your Downloads folder`;
      toast.success(tools.hasUnsavedWork()
        ? `Saved ${where}. The route you are tracing is not included; finish it and save again.`
        : `Saved ${where}.`, { keep: true });
      return true;
    } catch (err) {
      console.error(err);
      toast.error('The save did not work. Your changes are not saved.');
      return false;
    }
  }

  /**
   * Ctrl+S belongs to the app everywhere, so the browser's own Save page never appears. In a field the field is committed first;
   * in a dialog nothing happens. Ctrl+O and Ctrl+Shift+O have no action (the buttons open files), but the browser's default is
   * still stopped, so its own Open file cannot replace the app and drop the open files.
   */
  window.addEventListener('keydown', (ev) => {
    if (!(ev.ctrlKey || ev.metaKey) || ev.altKey) return;
    const key = String(ev.key).toLowerCase();
    if (key !== 's' && key !== 'o') return;
    ev.preventDefault();
    ev.stopPropagation();
    if (ev.target?.closest?.('dialog[open]')) return;
    if (key !== 's') return;
    if (isTypingTarget(ev.target)) ev.target.blur();
    setTimeout(() => save({ saveAs: ev.shiftKey }), 0);
  }, true);
  waitingButton.addEventListener('click', () => { queue = queue.then(() => showReport(waitingReport())); });
  refreshUi();

  return {
    save, chooseSaveFile, loadFile, keepForLater, isDirty, recoveryCopy, restore,
    /** Measurements held for PDFs that are not open (a copy, for tests and the header). */
    waiting: () => waiting.map((w) => ({ name: w.name, fingerprint: w.fingerprint })),
    fileName: () => fileName,
    /** Resolves when loading and attaching have finished (not while a question is waiting for an answer). */
    idle: () => queue,
    refresh: refreshUi,
  };
}
