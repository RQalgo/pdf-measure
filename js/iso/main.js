// Isometric gen: wires the store to the floors, the sheet, the editing bar and the top bar.

import { newSheet } from './model.js';
import { readSheet, writeSheet } from './save-file.js';
import { createRecovery } from '../ui/recovery.js';
import { createDialogs } from '../ui/dialogs.js';
import { createHelp } from '../ui/help.js';
import { createToast } from '../ui/toast.js';
import { createActions } from './ui/actions.js';
import { el, iconButton } from './ui/dom.js';
import { createFloors } from './ui/floors.js';
import { ISOMETRIC_HELP } from './ui/help-text.js';
import { createImport } from './ui/import.js';
import { createInspector } from './ui/inspector.js';
import { createSaveLoad } from './ui/save-load.js';
import { createStage } from './ui/stage.js';
import { createStore } from './ui/store.js';
import { createTopbar } from './ui/topbar.js';

const $ = (id) => document.getElementById(id);

const store = createStore(newSheet());
const toast = createToast($('toasts'));
const dialogs = createDialogs();
const actions = createActions({ store, toast });
const files = createSaveLoad({
  store, toast, dialogs, input: $('sheet-input'),
  onChange: () => {
    recovery.changed();
    topbar.render();
  },
  onLoad: () => stage.fresh(),
});
const recovery = createRecovery({
  kind: 'sheet', toast, dialogs, unsaved: files.isDirty, read: readSheet,
  snapshot: () => {
    const { state } = store;
    return {
      text: writeSheet(state), label: state.settings.title.trim() || 'Untitled sheet',
      routes: state.pieces.filter((p) => p.kind === 'route').length,
    };
  },
  restore: async (state, copy, applied) => {
    if (await files.restore(state)) await applied();
  },
});
/** Over when a copy left behind has been asked about; routes that arrive from PDF Measure wait for it. */
let offered;
const importer = createImport({ store, input: $('csv-input'), dialogs, toast, files, ready: () => offered });

const stage = createStage({
  container: $('stage'), store, toast,
  // After the panels have been drawn for what was done on the sheet.
  onLength: (pipe) => setTimeout(() => inspector.focusLength(pipe), 0),
  onMode: () => schedule(),
});
const inspector = createInspector({
  container: $('inspector'), store, actions, toast, stage, flush: () => { if (waiting) panels(); },
});
const floors = createFloors({
  container: $('floors'), settings: $('sheet-settings'), store, actions, toast, stage,
});
const topbar = createTopbar({
  bring: $('bring'), keep: $('keep'), history: $('history'), actionsBar: $('actions'), store, actions, stage, toast, files, importer,
});

$('stage').append(el('div', { class: 'iso-empty' }, [
  el('p', { text: 'Load or paste a pipe list, or press Isometric gen in PDF Measure' }),
  el('div', {}, [
    iconButton('listFile', 'Load pipe lists (Excel or CSV)', importer.pick, { cls: 'big', key: 'empty:list' }),
    iconButton('paste', 'Paste rows', importer.paste, { cls: 'big', key: 'empty:paste' }),
  ]),
]));

// The panels are drawn again just after a change, not in the middle of it: a field takes its value while the focus is on
// its way to the next one, which drawing at once would take away. The same goes for a press elsewhere, which leaves a
// field before the button is up, so then drawing waits for the release.
let down = false;
let stale = false;
/** The timer of a drawing that is due. */
let waiting = 0;
const panels = () => {
  clearTimeout(waiting);
  waiting = 0;
  floors.render();
  inspector.render();
  topbar.render();
};
function schedule() {
  if (down) stale = true;
  else waiting ||= setTimeout(panels, 0);
}
window.addEventListener('pointerdown', () => { down = true; }, true);
for (const type of ['pointerup', 'pointercancel', 'blur']) {
  window.addEventListener(type, (ev) => {
    if (type === 'blur' && ev.target !== window) return;
    down = false;
    if (stale) {
      stale = false;
      schedule();
    }
  }, true);
}
/** The sheet that the recovery copy was last told of: selecting changes nothing. */
let copied = store.state;
store.on(() => {
  stage.render();
  schedule();
  if (store.state !== copied) {
    copied = store.state;
    recovery.changed();
  }
});

const shortcuts = new Map();
const typing = (target) => target instanceof HTMLElement && (target.matches('textarea, select') || (target.matches('input') && target.type !== 'file'));

window.addEventListener('keydown', (ev) => {
  if (ev.defaultPrevented || document.querySelector('dialog[open]')) return;
  const key = ev.key.toLowerCase();
  const field = typing(ev.target);
  if ((ev.ctrlKey || ev.metaKey) && !ev.altKey && (key === 'z' || key === 'y')) {
    // A field that has been typed in undoes its own text first.
    if (field && ev.target.value !== (ev.target.dataset.shown ?? ev.target.defaultValue)) return;
    ev.preventDefault();
    stage.cancel();
    if (key === 'y' || ev.shiftKey) store.redo();
    else store.undo();
  } else if (ev.key === 'Escape') {
    if (stage.escape()) ev.preventDefault();
    else if (field) ev.target.blur();
    else store.select(null);
  } else if (!field && !ev.ctrlKey && !ev.metaKey && ev.key === 'Delete') {
    ev.preventDefault();
    stage.cancel();
    actions.remove();
  } else if (!field && !ev.ctrlKey && !ev.metaKey && shortcuts.has(key)) {
    ev.preventDefault();
    shortcuts.get(key)();
  }
});

// Ctrl+S belongs to the page, so the browser's own Save never appears; its Open, which would leave the sheet, is stopped
// too. In a field the field is taken over first.
window.addEventListener('keydown', (ev) => {
  if (!(ev.ctrlKey || ev.metaKey) || ev.altKey) return;
  const key = ev.key.toLowerCase();
  if (key !== 's' && key !== 'o') return;
  ev.preventDefault();
  ev.stopPropagation();
  if (key !== 's' || document.querySelector('dialog[open]')) return;
  if (typing(ev.target)) ev.target.blur();
  stage.cancel();
  files.save({ saveAs: ev.shiftKey });
}, true);

createHelp({ button: topbar.help, dialogs, help: ISOMETRIC_HELP, tools: { addShortcut: (key, run) => shortcuts.set(key, run) } });

// Leaving with work that is not saved asks first.
window.addEventListener('beforeunload', (ev) => {
  if (!files.unsaved()) return;
  ev.preventDefault();
  ev.returnValue = '';
});

stage.render();
panels();
offered = recovery.offer();

/** For the tests. */
window.__iso = { store };
