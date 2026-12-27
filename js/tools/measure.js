// Measure tool: click the two ends of anything to read its length, kept as a quick measurement (key M).
//
// Click once, move, click again: the length is stored as a measurement and the tool is ready for the next one. Shift locks
// the angle to 45 degree steps and snapping works like in trace. The length follows the pointer. Esc takes back the first
// point, and with none placed returns to the select tool. Measurements never count towards route totals.
// The first point lives only in this tool; undo and redo take it back and put it back while it is placed.

import { distance } from '../core/geometry.js';
import { createMeasure } from '../core/model.js';
import { measureWords } from '../core/measure-text.js';
import { svg } from '../view/overlay.js';
import { drawLabel } from '../view/routes-layer.js';
import { MEASURE_COLOR } from '../view/measures-layer.js';
import { createPointPicker } from './point-picker.js';

export function createMeasureTool() {
  let ctx = null;
  /** The first point, with the file and page it was clicked on. */
  let first = null;
  /** A first point taken back with undo, so redo can put it back. */
  let taken = null;

  const picker = createPointPicker({ layer: 'measure-pick', z: 31, draw, from: () => ({ from: first?.point ?? null }) });
  const { refresh } = picker;

  function hint() {
    ctx.tools.notifyHistory();
    ctx.measuresLayer.setDimmed(!!first);
    ctx.status.hint(first ? '' : 'Click two points');
  }

  function drop() {
    first = null;
    hint();
    refresh();
  }

  function commit(point) {
    const { store } = ctx;
    const d = first;
    first = null;
    taken = null;
    let id = null;
    store.commit(d.docId, 'Add measurement', (doc) => {
      const page = doc.pages[d.pageIndex];
      const measure = createMeasure({ scaleId: page.activeScaleId, a: { x: d.point.x, y: d.point.y }, b: { x: point.x, y: point.y } });
      id = measure.id;
      page.measures.push(measure);
    });
    if (store.activeDocId === d.docId && store.activePageIndex === d.pageIndex) store.setSelection({ type: 'measure', id });
    hint();
    refresh();
  }

  // ---------------------------------------------------------------- drawing

  function draw(g) {
    const { viewport, store } = ctx;
    const page = store.activePage();
    if (!page) return;
    const { preview } = picker;
    const end = picker.screen && preview ? viewport.toScreen(preview) : null;
    if (first) {
      const p = viewport.toScreen(first.point);
      if (end) {
        const line = { x1: p.x, y1: p.y, x2: end.x, y2: end.y, 'stroke-linecap': 'round' };
        svg('line', { ...line, stroke: '#ffffff', 'stroke-width': 4.5, 'stroke-opacity': 0.9 }, g);
        svg('line', { ...line, stroke: MEASURE_COLOR, 'stroke-width': 1.4, 'stroke-dasharray': '6 4' }, g);
      }
      svg('circle', { cx: p.x, cy: p.y, r: 4.5, fill: '#ffffff', stroke: MEASURE_COLOR, 'stroke-width': 2 }, g);
    }
    if (!end) return;
    picker.drawMarks(g);
    if (first) drawReadout(g, page);
  }

  /** The length beside the pointer, and the scale it is read at when the page has more than one. */
  function drawReadout(g, page) {
    const words = measureWords(page, { scaleId: page.activeScaleId, a: first.point, b: picker.preview });
    const label = drawLabel(g, words.scale ? [words.length, `at ${words.scale}`] : [words.length], { color: MEASURE_COLOR });
    picker.placeLabel(label);
  }

  // ---------------------------------------------------------------- tool interface

  return {
    id: 'measure',
    cursor: 'crosshair',
    snaps: true,

    activate(context) {
      ctx = context;
      picker.start(ctx);
      // A first point belongs to one page; moving to another file or page drops it.
      picker.whenStopped(ctx.store.on('active', () => {
        first = null;
        taken = null;
        picker.forget();
        hint();
        refresh();
      }));
      // Once undo or redo has gone on into the store, a first point taken back before that is no longer next in line.
      picker.whenStopped(ctx.store.on('page', () => {
        taken = null;
      }));
      picker.whenStopped(ctx.store.on('documents', (e) => {
        if (e.type === 'remove' && first && first.docId === e.docId) drop();
      }));
      hint();
    },

    deactivate() {
      first = null;
      taken = null;
      ctx.measuresLayer.setDimmed(false);
      ctx.tools.notifyHistory();
      picker.stop();
    },

    pointerDown(e) {
      picker.follow(e);
      if (e.button === 2) {
        if (first) drop();
        return;
      }
      if (e.button !== 0) return;
      if (picker.isRepeat(e)) return;
      const point = picker.point();
      if (!first) {
        const { store } = ctx;
        first = { docId: store.activeDocId, pageIndex: store.activePageIndex, point: { x: point.x, y: point.y } };
        taken = null;
        hint();
        refresh();
        return;
      }
      if (distance(ctx.viewport.toScreen(first.point), ctx.viewport.toScreen(point)) < 1) return; // would be zero length
      commit(point);
    },

    pointerMove(e) {
      picker.follow(e);
      refresh();
    },

    key(e) {
      if (!first && (e.key === 'Delete' || e.key === 'Backspace')) {
        const sel = ctx.store.selection;
        if (sel?.type !== 'measure') return false;
        ctx.store.commit(ctx.store.activeDocId, 'Delete measurement', (doc) => {
          const p = doc.pages[ctx.store.activePageIndex];
          p.measures = p.measures.filter((m) => m.id !== sel.id);
        });
        return true;
      }
      if (e.key === 'Escape' || (e.key === 'Backspace' && first)) {
        if (first) drop();
        else if (e.key === 'Escape' && ctx.tools.has('select')) ctx.tools.use('select');
        else return false;
        return true;
      }
      return false;
    },

    // While a first point is placed, undo takes it back and redo puts it back; the store is not touched.
    ownsHistory: () => !!first,
    canUndo: () => !!first,
    canRedo: () => !first && !!taken,
    undo() {
      taken = first;
      drop();
      return true;
    },
    redo() {
      if (!taken) return false;
      first = taken;
      taken = null;
      hint();
      refresh();
      return true;
    },
    undoLabel: () => 'first point',
    redoLabel: () => 'first point',
  };
}
