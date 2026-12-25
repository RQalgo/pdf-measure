// Getting routes in: pipe lists as Excel or CSV files (the icon, or dropped on the page), pasted rows, and the hand-over
// from PDF Measure.

import { addRows, newSheet } from '../model.js';
import { listenForRoutes } from '../hand-over.js';
import { decodeText, readPipeList, readWorkbookList } from '../pipe-list.js';
import { kindOfFile } from '../save-file.js';
import { XlsxError, isWorkbook, readXlsx } from '../../core/xlsx.js';
import { el } from './dom.js';

/** How many refused rows are listed before the rest are only counted. */
const LISTED = 30;

function severalOf(kind, name) {
  if (kind === 'sheet') return 'Drop one sheet file at a time.';
  if (kind === 'pdf') return 'PDF drawings are not opened here. Open them in PDF Measure, then press Isometric gen there.';
  return `\u201c${name}\u201d is a PDF Measure save file. Load it in PDF Measure, then press Isometric gen there.`;
}

function errorList(errors) {
  return el('div', {}, [
    el('ul', { class: 'refused' }, errors.slice(0, LISTED).map((text) => el('li', { text }))),
    errors.length > LISTED ? el('p', { text: `And ${errors.length - LISTED} more.` }) : null,
  ]);
}

/**
 * @param {{ store: ReturnType<typeof import('./store.js').createStore>, input: HTMLInputElement,
 *   dialogs: ReturnType<typeof import('../../ui/dialogs.js').createDialogs>,
 *   toast: ReturnType<typeof import('../../ui/toast.js').createToast>,
 *   files: ReturnType<typeof import('./save-load.js').createSaveLoad>, ready: () => Promise<unknown> }} deps
 *   `ready` is over when unsaved work from before has been asked about
 */
export function createImport({ store, input, dialogs, toast, files, ready }) {
  /** Puts the routes on the sheet as one step, which Undo takes back. */
  function load(sources, { replace = false } = {}) {
    const { settings, nextId } = store.state;
    let state = replace ? { ...newSheet(), settings, nextId: Math.max(nextId, newSheet().nextId) } : store.state;
    for (const source of sources) state = addRows(state, source.rows, source.name, source.messages);
    store.commit(state, null);
  }

  /** A list as `readPipeList` gives it: from the bytes of a workbook, else from text. */
  async function readList({ bytes, text }) {
    if (!bytes) return readPipeList(text);
    try {
      return readWorkbookList((await readXlsx(bytes)).sheets);
    } catch (err) {
      if (!(err instanceof XlsxError)) throw err;
      return { rows: [], errors: [err.message], notes: [] };
    }
  }

  /** Reads lists; when any row of any of them can't be read, nothing is loaded and every such row is listed. */
  async function loadLists(lists) {
    const read = [];
    for (const list of lists) read.push({ name: list.name, ...await readList(list) });
    const errors = read.flatMap((r) => r.errors.map((e) => (lists.length > 1 ? `${r.name}: ${e}` : e)));
    if (errors.length) {
      await dialogs.alert({ title: 'Nothing was loaded', content: errorList(errors), okLabel: 'Close', wide: true });
      return;
    }
    load(read.map((r) => ({ name: r.name, rows: r.rows, messages: r.notes })));
    // Lost pipes are easy to miss among the checks, so this is said at once too.
    for (const r of read) if (r.warning) toast.info(lists.length > 1 ? `${r.name}: ${r.warning}` : r.warning, { keep: true, timeout: 15000 });
  }

  /** A file with what it is: a workbook by its first bytes, anything else as text. */
  async function opened(file) {
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (isWorkbook(bytes)) return { file, name: file.name, bytes, kind: 'list' };
    const text = decodeText(bytes);
    const kind = kindOfFile(text);
    return { file, name: file.name, text, kind: kind === 'csv' || kind === 'other' ? 'list' : kind };
  }

  /** Pipe lists are read here. A sheet file, or another kind of file that is known by its content, goes to Load. */
  async function loadFiles(chosen) {
    if (!chosen.length) return;
    try {
      const read = await Promise.all(chosen.map(opened));
      const other = read.find((r) => r.kind !== 'list');
      if (!other) await loadLists(read);
      else if (read.length === 1) await files.load(other.file);
      else await dialogs.alert({ title: 'Nothing was loaded', message: severalOf(other.kind, other.name) });
    } catch (err) {
      toast.error(`The file could not be read. ${err.message}`);
    }
  }

  async function paste() {
    const area = el('textarea', {
      class: 'paste-area', rows: '12', spellcheck: 'false', 'aria-label': 'Rows of a pipe list',
      placeholder: 'Rows from a spreadsheet or a CSV file, with or without the header',
    });
    if (await dialogs.confirm({ title: 'Paste rows', content: area, okLabel: 'Load', wide: true, focus: area })) {
      await loadLists([{ name: 'Pasted rows', text: area.value }]);
    }
  }

  async function handedOver(sources) {
    await ready();
    files.settle();
    const some = sources.filter((s) => s.rows.length);
    if (!some.length) {
      toast.info('PDF Measure has no routes yet.');
      return;
    }
    // An empty sheet is replaced as much as a full one: the next save must not go over an old sheet's file.
    if (!store.state.pieces.length) {
      files.forget();
      return load(some);
    }
    const choice = await dialogs.choose({
      title: 'Routes from PDF Measure', message: 'This sheet has routes already. Replace them, or add the new ones beside them?',
      okLabel: 'Replace', otherLabel: 'Add',
    });
    if (!choice) return;
    if (choice === 'ok') files.forget();
    load(some, { replace: choice === 'ok' });
  }

  input.addEventListener('change', () => {
    loadFiles([...input.files]);
    input.value = '';
  });
  const hasFiles = (ev) => ev.dataTransfer?.types.includes('Files');
  window.addEventListener('dragover', (ev) => {
    if (!hasFiles(ev)) return;
    ev.preventDefault();
    document.body.classList.add('dragging');
  });
  window.addEventListener('dragleave', (ev) => { if (!ev.relatedTarget) document.body.classList.remove('dragging'); });
  window.addEventListener('drop', (ev) => {
    if (!hasFiles(ev)) return;
    ev.preventDefault();
    document.body.classList.remove('dragging');
    loadFiles([...ev.dataTransfer.files]);
  });
  listenForRoutes(window, (sources) => handedOver(sources));

  return { pick: () => input.click(), paste };
}
