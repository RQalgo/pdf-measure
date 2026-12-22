// The Measurements section of the side panel: one row per quick measurement on the active page, named M1, M2 ...
// in the order they are listed (the names are worked out from the order, not stored, and the drawing uses the same
// names). A row shows the name, the length and a delete button; clicking it selects the measurement on the drawing and
// double-clicking zooms to it. Measurements are never part of route totals, and the panel says so.

import { boundingBox } from '../core/geometry.js';
import { measureName, measureWords } from '../core/measure-text.js';
import { measureSummary } from '../core/totals.js';
import { icon } from './icons.js';
import { toastWithUndo } from './undo-toast.js';

const ZOOM_PADDING = 0.3; // of the longer side, and never less than 20 points
const CLEAR_LABEL = 'Clear measurements';

/**
 * @param {{ container: HTMLElement,
 *           store: ReturnType<typeof import('../core/store.js').createStore>,
 *           viewport: ReturnType<typeof import('../view/viewport.js').createViewport>,
 *           toast: ReturnType<typeof import('./toast.js').createToast>,
 *           sections: ReturnType<typeof import('./panel-sections.js').createPanelSections>,
 *           tools: ReturnType<typeof import('../tools/manager.js').createToolManager> }} deps
 */
export function createMeasuresPanel({ container, store, viewport, toast, sections, tools }) {
  /** @type {HTMLElement|null} */
  let list = null;
  let foot = null;

  function zoomTo(measure) {
    const box = boundingBox([measure.a, measure.b]);
    if (!box) return;
    const pad = Math.max(20, Math.max(box.width, box.height) * ZOOM_PADDING);
    viewport.fitRect({ x: box.minX - pad, y: box.minY - pad, width: box.width + 2 * pad, height: box.height + 2 * pad });
  }

  function row(page, measure) {
    const li = document.createElement('li');
    li.className = 'measure-row';
    li.dataset.measureId = measure.id;
    li.tabIndex = 0;
    const name = document.createElement('span');
    name.className = 'measure-name';
    name.textContent = measureName(page, measure.id);
    const words = measureWords(page, measure, { compact: true });
    const length = document.createElement('span');
    length.className = 'measure-length';
    length.textContent = words.length;
    length.title = measureSummary(page, measure).metres == null ? 'Length on paper. This measurement has no scale yet.' : 'Real length';
    const parts = [name, length];
    if (words.scale) {
      const scale = document.createElement('span');
      scale.className = 'measure-scale';
      scale.textContent = words.scale;
      scale.title = 'The scale this measurement is read at';
      parts.push(scale);
    }
    const trash = document.createElement('button');
    trash.type = 'button';
    trash.className = 'route-action route-delete';
    trash.setAttribute('aria-label', `Delete ${name.textContent}`);
    trash.title = `Delete ${name.textContent}`;
    trash.appendChild(icon('trash'));
    trash.addEventListener('click', (ev) => {
      ev.stopPropagation();
      store.commit(store.activeDocId, 'Delete measurement', (doc) => {
        const p = doc.pages[store.activePageIndex];
        p.measures = p.measures.filter((m) => m.id !== measure.id);
      });
    });
    li.append(...parts, trash);
    const select = () => store.setSelection({ type: 'measure', id: measure.id });
    li.addEventListener('click', select);
    li.addEventListener('keydown', (ev) => {
      if (ev.target === li && (ev.key === 'Enter' || ev.key === ' ')) {
        ev.preventDefault();
        select();
      }
    });
    li.addEventListener('dblclick', (ev) => {
      if (!ev.target.closest('button')) zoomTo(measure);
    });
    return li;
  }

  function clearAll() {
    const { activeDocId: docId, activePageIndex: pageIndex } = store;
    const count = store.activePage().measures.length;
    store.commit(docId, CLEAR_LABEL, (doc) => {
      doc.pages[pageIndex].measures = [];
    });
    toastWithUndo({ toast, store, tools }, `Cleared ${count === 1 ? '1 measurement' : `${count} measurements`}.`);
  }

  function markSelected() {
    const sel = store.selection;
    const id = sel?.type === 'measure' ? sel.id : null;
    if (!list) return;
    for (const li of list.children) {
      const on = li.dataset.measureId === id;
      li.classList.toggle('selected', on);
      li.setAttribute('aria-current', String(on));
      if (on) li.scrollIntoView({ block: 'nearest' });
    }
  }

  function render() {
    const page = store.activePage();
    const measures = page ? page.measures : [];
    list?.remove();
    foot?.remove();
    list = null;
    foot = null;
    sections.setSummary(container.id, measures.length ? `(${measures.length})` : '');
    if (!measures.length) return;
    list = document.createElement('ul');
    list.className = 'measure-list';
    list.setAttribute('aria-label', 'Measurements on this page');
    for (const measure of measures) list.appendChild(row(page, measure));
    foot = document.createElement('div');
    foot.className = 'measure-foot';
    const note = document.createElement('span');
    note.className = 'measure-note';
    note.textContent = 'Not part of route totals.';
    const clear = document.createElement('button');
    clear.type = 'button';
    clear.className = 'btn btn-small';
    clear.textContent = 'Clear all';
    clear.addEventListener('click', clearAll);
    foot.append(note, clear);
    container.append(list, foot);
    markSelected();
  }

  for (const event of ['page', 'active', 'documents']) store.on(event, render);
  store.on('selection', markSelected);
  sections.onToggle(container.id, (open) => open && markSelected()); // a row selected while hidden scrolls into view
  render();
  return { render };
}
