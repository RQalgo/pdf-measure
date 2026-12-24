// Saving the sheet in a file and loading it again (save-file.js has the format). Unsaved work is also kept in the browser
// for recovery (ui/recovery.js); this says what is unsaved and takes a restored sheet.
//
// A sheet is unsaved while its state differs from the one last saved or loaded; going back to that one by Undo counts as
// saved.

import { newSheet } from '../model.js';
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
  let saved = JSON.stringify(newSheet());
  let compared = { state: null, saved: null, dirty: false };
  let handle = null;
  let fileName = null;
  let saving = false;
  /** Goes up when the sheet is no longer the one it was: another was loaded, or routes replaced it. */
  let sheet = 0;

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
    const of = sheet;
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
      name = target.name;
      // Another sheet that came while this one was being written has nothing to do with this file.
      if (of === sheet) handle = target;
    } else downloadText(text, suggested);
    if (of === sheet) {
      fileName = name;
      // What changed while the picker or the write was open is still unsaved.
      saved = then;
      onChange();
    }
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

  /** A value still being typed goes to the sheet it was typed for, before another one comes. */
  function settle() {
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
  }

  /** True when a field on the page holds typed text that hasn't been taken over yet. */
  function typing() {
    const field = document.activeElement;
    return Boolean(field?.matches('.iso-work input, .iso-work textarea')) && field.value !== (field.dataset.shown ?? field.defaultValue);
  }

  /** Puts the sheet of a file on the page. `fileHandle` lets a later save overwrite that file. */
  async function load(file, fileHandle = null) {
    settle();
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
    sheet += 1;
    saved = JSON.stringify(state);
    handle = fileHandle;
    fileName = file.name;
    store.reset(state);
  }

  /**
   * A sheet from a recovery copy: unsaved, and with no file, so Save asks where. False when the sheet here was kept.
   */
  async function restore(state) {
    settle();
    if (isDirty() && !(await dialogs.confirm({
      title: 'Replace this sheet?', message: 'It has changes that are not saved. They can\u2019t be brought back after restoring.', okLabel: 'Replace', danger: true,
    }))) return false;
    onLoad();
    sheet += 1;
    saved = '';
    handle = null;
    fileName = null;
    store.reset(state);
    onChange();
    return true;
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
    save, load, restore, choose, isDirty, settle,
    /** True when leaving would lose something: unsaved changes, or text typed in a field. */
    unsaved: () => isDirty() || typing(),
    /** The sheet is no longer that of the file: the next save asks where. */
    forget() {
      sheet += 1;
      handle = null;
      fileName = null;
    },
  };
}
