// The top bar: undo and redo, the things to look at, help, and the downloads.

import { rowsOf } from '../model.js';
import { writePipeList } from '../pipe-list.js';
import { fileStem } from '../save-file.js';
import { sheetPng } from '../draw-svg.js';
import { sheetPdf } from '../draw-pdf.js';
import { icon } from '../../ui/icons.js';
import { showMenu } from '../../ui/menu.js';
import { downloadText } from '../../ui/save-io.js';
import { el, iconButton, redraw } from './dom.js';

function downloadBlob(blob, name) {
  const url = URL.createObjectURL(blob);
  const link = el('a', { href: url, download: name });
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/**
 * @param {{ history: HTMLElement, actionsBar: HTMLElement, store: ReturnType<typeof import('./store.js').createStore>,
 *   actions: ReturnType<typeof import('./actions.js').createActions>, stage: ReturnType<typeof import('./stage.js').createStage>,
 *   toast: ReturnType<typeof import('../../ui/toast.js').createToast>,
 *   files: ReturnType<typeof import('./save-load.js').createSaveLoad> }} deps
 * @returns {{ render: () => void, help: HTMLElement }} `help` is the button the help dialog hangs on
 */
export function createTopbar({ history, actionsBar, store, actions, stage, toast, files }) {
  const help = iconButton('help', 'Help', () => {}, { title: 'Help (?)' });
  help.setAttribute('aria-haspopup', 'dialog');

  /** Selects what a check is about. */
  function show(check) {
    if (!check.piece) return;
    store.select({ piece: check.piece, pipe: check.pipe ?? null });
  }

  async function download(kind) {
    const { state } = store;
    const name = fileStem(state.settings.title);
    try {
      if (kind === 'csv') downloadText(writePipeList(rowsOf(state).rows), `${name}.csv`, 'text/csv');
      else if (kind === 'png') downloadBlob(await sheetPng(stage.current().sheet), `${name}.png`);
      else {
        const { bytes, replaced } = await sheetPdf(stage.current().sheet);
        downloadBlob(new Blob([bytes], { type: 'application/pdf' }), `${name}.pdf`);
        if (replaced.length) toast.info(`The PDF\u2019s font has no ${replaced.join(' ')}, so \u201c?\u201d stands there.`, { timeout: 9000 });
      }
    } catch (err) {
      toast.error(`The download could not be made. ${err.message}`);
    }
  }

  function menu(anchor, label, items) {
    showMenu({ items, label, at: { rect: anchor.getBoundingClientRect() }, returnFocus: anchor });
  }

  function render() {
    const dirty = files.isDirty();
    document.title = `${dirty ? '\u25cf ' : ''}Isometric gen`;
    const save = iconButton('save', 'Save', () => files.save(), {
      cls: dirty ? 'save has-changes' : 'save', title: dirty ? 'Save the sheet: there are unsaved changes (Ctrl+S)' : 'Save the sheet (Ctrl+S)',
    });
    save.dataset.dirty = String(dirty);
    redraw(history,
      save,
      iconButton('load', 'Load', () => files.choose(), { title: 'Load a sheet file' }),
      iconButton('undo', 'Undo', () => store.undo(), { disabled: !store.canUndo(), title: 'Undo (Ctrl+Z)' }),
      iconButton('redo', 'Redo', () => store.redo(), { disabled: !store.canRedo(), title: 'Redo (Ctrl+Y)' }));
    const empty = !store.state.pieces.length;
    const found = empty ? [] : actions.checks(stage.current().sheet);
    let warning = null;
    if (found.length) {
      const label = `${found.length} ${found.length === 1 ? 'thing' : 'things'} to check`;
      warning = iconButton('warning', label, (ev) => menu(ev.currentTarget, label, found.map((c) => ({ label: c.text, run: () => show(c) }))),
        { cls: 'checks', key: 'checks' });
      warning.append(el('span', { class: 'count', text: String(found.length) }));
    }
    const get = el('button', {
      type: 'button', class: 'btn btn-primary', disabled: empty, 'data-key': 'download', 'aria-haspopup': 'menu',
      on: { click: (ev) => menu(ev.currentTarget, 'Download', [['pdf', 'PDF'], ['png', 'PNG'], ['csv', 'CSV']]
        .map(([kind, label]) => ({ label, run: () => download(kind) }))) },
    }, [icon('download'), el('span', { text: 'Download' })]);
    redraw(actionsBar, warning, help, get);
  }

  return { render, help };
}
