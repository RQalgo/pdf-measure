// The top bar: undo and redo, the things to look at, help, and the downloads.

import { rowsOf } from '../model.js';
import { sheetWorkbook } from '../summary.js';
import { viewOf } from '../model-view.js';
import { fileStem } from '../save-file.js';
import { sheetPng } from '../draw-svg.js';
import { sheetPdf } from '../draw-pdf.js';
import { icon } from '../../ui/icons.js';
import { showMenu } from '../../ui/menu.js';
import { downloadBlob } from '../../ui/save-io.js';
import { XLSX_TYPE, writeXlsx } from '../../core/xlsx.js';
import { el, redraw } from './dom.js';

/** A button of the top bar as PDF Measure has them: an icon, and on the main ones its words, which a narrow window hides. */
function button(name, label, run, { words = true, cls = '', disabled = false, title = label } = {}) {
  return el('button', {
    type: 'button', class: ['btn', !words && 'btn-icon', cls].filter(Boolean).join(' '), 'aria-label': label, title, disabled,
    'data-key': label, on: { click: run },
  }, [icon(name), words ? el('span', { class: 'btn-text', text: label }) : null]);
}

/**
 * @param {{ bring: HTMLElement, keep: HTMLElement, history: HTMLElement, actionsBar: HTMLElement,
 *   store: ReturnType<typeof import('./store.js').createStore>,
 *   actions: ReturnType<typeof import('./actions.js').createActions>, stage: ReturnType<typeof import('./stage.js').createStage>,
 *   toast: ReturnType<typeof import('../../ui/toast.js').createToast>,
 *   files: ReturnType<typeof import('./save-load.js').createSaveLoad>,
 *   importer: ReturnType<typeof import('./import.js').createImport> }} deps
 * @returns {{ render: () => void, help: HTMLElement }} `help` is the button the help dialog hangs on
 */
export function createTopbar({ bring, keep, history, actionsBar, store, actions, stage, toast, files, importer }) {
  const help = button('help', 'Help', () => {}, { words: false, title: 'Help (?)' });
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
      if (kind === 'xlsx') {
        const { rows, pipeIds } = rowsOf(state);
        const view = viewOf(state, pipeIds);
        const sheets = sheetWorkbook(rows, stage.current().sheet.table, { path: Boolean(view.path), hidden: view.hidden.some(Boolean) });
        downloadBlob(new Blob([await writeXlsx(sheets)], { type: XLSX_TYPE }), `${name}.xlsx`);
      } else if (kind === 'png') downloadBlob(await sheetPng(stage.current().sheet), `${name}.png`);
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
    // The id gives it PDF Measure's dot for unsaved changes (save.css).
    const save = button('save', 'Save', () => files.save(), {
      cls: dirty ? 'has-changes' : '', title: dirty ? 'Save the sheet: there are unsaved changes (Ctrl+S)' : 'Save the sheet (Ctrl+S)',
    });
    save.id = 'btn-save';
    save.dataset.dirty = String(dirty);
    redraw(bring,
      button('listFile', 'Load list', () => importer.pick(), { title: 'Load pipe lists (Excel or CSV)' }),
      button('paste', 'Paste rows', () => importer.paste()));
    redraw(keep, save, button('load', 'Load', () => files.choose(), { title: 'Load a sheet file' }));
    redraw(history,
      button('undo', 'Undo', () => store.undo(), { words: false, disabled: !store.canUndo(), title: 'Undo (Ctrl+Z)' }),
      button('redo', 'Redo', () => store.redo(), { words: false, disabled: !store.canRedo(), title: 'Redo (Ctrl+Y)' }));
    const empty = !store.state.pieces.length;
    const found = empty ? [] : actions.checks(stage.current().sheet);
    let warning = null;
    if (found.length) {
      const label = `${found.length} ${found.length === 1 ? 'thing' : 'things'} to check`;
      warning = button('warning', label, (ev) => menu(ev.currentTarget, label, found.map((c) => ({ label: c.text, run: () => show(c) }))),
        { words: false, cls: 'checks' });
      warning.dataset.key = 'checks';
      warning.append(el('span', { class: 'count', text: String(found.length) }));
    }
    const get = button('download', 'Download', (ev) => menu(ev.currentTarget, 'Download', [['pdf', 'PDF'], ['png', 'PNG'], ['xlsx', 'Excel']]
      .map(([kind, label]) => ({ label, run: () => download(kind) }))), { cls: 'btn-primary', disabled: empty });
    get.dataset.key = 'download';
    get.setAttribute('aria-haspopup', 'menu');
    redraw(actionsBar, warning, get, help);
  }

  return { render, help };
}
