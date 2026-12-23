// Saving the sheet in a file and loading it again (save-file.js has the format). Nothing is stored in the browser.
//
// A sheet is unsaved while its state differs from the one last saved or loaded; going back to that one by Undo counts as
// saved.

import { newState } from '../model.js';
import { LIMITS, SheetFileError, readSheet, sheetFileName, writeSheet } from '../save-file.js';
import { canPickFiles, canPickToOpen, downloadText, ensureWritable, pickOpenHandle, pickSaveHandle, writeText } from '../../ui/save-io.js';

const TYPES = [{ description: 'Isometric gen sheet', accept: { 'text/plain': ['.txt'] } }];

/**
 * @param {{ store: ReturnType<typeof import('./store.js').createStore>,
 *   toast: ReturnType<typeof import('../../ui/toast.js').createToast>,
 *   dialogs: ReturnType<typeof import('../../ui/dialogs.js').createDialogs>,
 *   input: HTMLInputElement, onChange: () => void, onLoad: () => void }} deps
 *   `onChange` says that what is saved changed; `onLoad` that another sheet is about to be shown
 */
export function createSaveLoad({ store, toast, dialogs, input, onChange, onLoad }) {
  /** The state on disk, as text. */
  let saved = JSON.stringify(newState());
  let compared = { state: null, saved: null, dirty: false };
  let handle = null;
  let fileName = null;
  let saving = false;

  function isDirty() {
    const { state } = store;
    if (compared.state !== state || compared.saved !== saved) compared = { state, saved, dirty: JSON.stringify(state) !== saved };
    return compared.dirty;
  }

  /** Asks where if there is no file yet, else overwrites it; where the browser can't, a download. */
  async function write(saveAs) {
    const { state } = store;
    if (!state.pieces.length && !isDirty()) {
      toast.info('There is nothing to save yet.');
      return;
    }
    const text = writeSheet(state);
    const then = JSON.stringify(state);
    const suggested = fileName ?? sheetFileName(state.settings.title);
    const again = { action: { label: 'Save as\u2026', run: () => save({ saveAs: true }) }, timeout: 15000 };
    let name = suggested;
    if (canPickFiles()) {
      let target = saveAs ? null : handle;
      if (target && !(await ensureWritable(target))) {
        toast.error(`Isometric gen was not allowed to write to \u201c${target.name}\u201d. The sheet is not saved.`, again);
        return;
      }
      target ??= await pickSaveHandle(suggested, TYPES);
      if (!target) {
        toast.info('Save cancelled. The sheet is not saved yet.', { keep: true });
        return;
      }
      try {
        await writeText(target, text);
      } catch (err) {
        console.error(err);
        toast.error(`Could not save to \u201c${target.name}\u201d. The file on disk was not touched.`, again);
        return;
      }
      handle = target;
      name = target.name;
    } else downloadText(text, suggested);
    fileName = name;
    // What changed while the picker or the write was open is still unsaved.
    saved = then;
    onChange();
    toast.success(canPickFiles() ? `Saved \u201c${name}\u201d.` : `Saved as the download \u201c${name}\u201d.`, { keep: true });
  }

  /** One save at a time. */
  async function save({ saveAs = false } = {}) {
    if (saving) return;
    saving = true;
    try {
      await write(saveAs);
    } catch (err) {
      console.error(err);
      toast.error(`The save did not work. ${err.message}`);
    } finally {
      saving = false;
    }
  }

  const refuse = (message) => dialogs.alert({ title: 'This file cannot be loaded', message });

  /** Puts the sheet of a file on the page. `fileHandle` lets a later save overwrite that file. */
  async function load(file, fileHandle = null) {
    let state;
    try {
      if (file.size > LIMITS.textChars) throw new SheetFileError('This file is too large to be a sheet of Isometric gen.');
      state = readSheet(await file.text());
    } catch (err) {
      if (!(err instanceof SheetFileError)) console.error(err);
      await refuse(`\u201c${file.name}\u201d: ${err instanceof SheetFileError ? err.message : 'it could not be read.'}`);
      return;
    }
    if (isDirty() && !(await dialogs.confirm({
      title: 'Replace this sheet?', message: 'It has changes that are not saved. They can\u2019t be brought back after loading.', okLabel: 'Replace', danger: true,
    }))) return;
    onLoad();
    saved = JSON.stringify(state);
    handle = fileHandle;
    fileName = file.name;
    store.reset(state);
  }

  /** The Load button: pick a sheet file. */
  async function choose() {
    if (!canPickToOpen()) {
      input.click();
      return;
    }
    try {
      const picked = await pickOpenHandle(TYPES);
      if (picked) await load(picked.file, picked.handle);
    } catch (err) {
      console.error(err);
      toast.error('The file picker could not be opened. Try dropping the file on the page instead.');
    }
  }
  input.addEventListener('change', () => {
    const [file] = input.files;
    input.value = '';
    if (file) load(file);
  });

  return {
    save, load, choose, isDirty,
    /** The sheet is no longer that of the file: the next save asks where. */
    forget() {
      handle = null;
      fileName = null;
    },
  };
}
