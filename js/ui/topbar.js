// Top bar: Open, Save, Load, Undo, Redo. Save and Load stay disabled until a later task turns them on
// with `topbar.enableAction('save', { run, title })`.

/**
 * @param {{ store: ReturnType<typeof import('../core/store.js').createStore>,
 *           tools: ReturnType<typeof import('../tools/manager.js').createToolManager>,
 *           openPicker: () => void }} deps
 */
export function createTopbar({ store, tools, openPicker }) {
  const $ = (id) => document.getElementById(id);
  const undo = $('btn-undo');
  const redo = $('btn-redo');

  function refresh() {
    undo.disabled = !tools.canUndo();
    redo.disabled = !tools.canRedo();
    const u = tools.undoLabel();
    const r = tools.redoLabel();
    undo.title = u ? `Undo ${u} (Ctrl+Z)` : 'Undo (Ctrl+Z)';
    redo.title = r ? `Redo ${r} (Ctrl+Y)` : 'Redo (Ctrl+Y)';
  }

  $('btn-open').addEventListener('click', openPicker);
  undo.addEventListener('click', () => tools.undo());
  redo.addEventListener('click', () => tools.redo());
  for (const event of ['page', 'active', 'documents']) store.on(event, refresh);
  tools.on('history', refresh);
  tools.on('change', refresh);

  tools.addShortcut('ctrl+o', openPicker);
  tools.addShortcut('ctrl+z', () => tools.undo());
  tools.addShortcut('ctrl+y', () => tools.redo());
  tools.addShortcut('ctrl+shift+z', () => tools.redo());
  refresh();

  return {
    refresh,
    /** Turns on a button marked data-action="save" or "load" and makes it call `run`. */
    enableAction(name, { run, title }) {
      const button = document.querySelector(`[data-action="${name}"]`);
      if (!button) throw new Error(`No top bar action called "${name}"`);
      button.disabled = false;
      if (title) button.title = title;
      button.addEventListener('click', run);
    },
  };
}
