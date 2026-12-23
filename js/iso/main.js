// Isometric gen: wires the store to the floors, the sheet, the editing bar and the top bar.

import { newState } from './model.js';
import { createDialogs } from '../ui/dialogs.js';
import { createHelp } from '../ui/help.js';
import { createToast } from '../ui/toast.js';
import { createActions } from './ui/actions.js';
import { el, iconButton } from './ui/dom.js';
import { createFloors } from './ui/floors.js';
import { ISOMETRIC_HELP } from './ui/help-text.js';
import { createImport } from './ui/import.js';
import { createInspector } from './ui/inspector.js';
import { createStage } from './ui/stage.js';
import { createStore } from './ui/store.js';
import { createTopbar } from './ui/topbar.js';

const $ = (id) => document.getElementById(id);

const store = createStore(newState());
const toast = createToast($('toasts'));
const dialogs = createDialogs();
const actions = createActions({ store, toast });
const importer = createImport({ store, input: $('csv-input'), dialogs, toast });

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
  container: $('floors'), settings: $('sheet-settings'), store, actions, toast, stage, importCsv: importer.pick, paste: importer.paste,
});
const topbar = createTopbar({ history: $('history'), actionsBar: $('actions'), store, actions, stage, toast });

$('stage').append(el('div', { class: 'iso-empty' }, [
  el('p', { text: 'Load or paste a pipe list, or press Isometric gen in PDF Measure' }),
  el('div', {}, [
    iconButton('csvFile', 'Load CSV files', importer.pick, { cls: 'big', key: 'empty:csv' }),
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
store.on(() => {
  stage.render();
  schedule();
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

createHelp({ button: topbar.help, dialogs, help: ISOMETRIC_HELP, tools: { addShortcut: (key, run) => shortcuts.set(key, run) } });

// Nothing is saved, so leaving with something on the sheet asks first.
window.addEventListener('beforeunload', (ev) => {
  if (!store.state.pieces.length) return;
  ev.preventDefault();
  ev.returnValue = '';
});

stage.render();
panels();

/** For the tests. */
window.__iso = { store };
