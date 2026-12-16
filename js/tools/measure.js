// Measure tool: click the two ends of anything to read its length, kept as a quick measurement (key M).
//
// Click once, move, click again: the length is stored as a measurement and the tool is ready for the next one. Shift locks
// the angle to 45 degree steps and snapping works like in trace. The length follows the pointer. Esc takes back the first
// point, and with none placed returns to the select tool. Measurements never count towards route totals.
// The first point lives only in this tool; undo and redo take it back and put it back while it is placed.

import { constrain } from '../core/constrain.js';
import { distance } from '../core/geometry.js';
import { createMeasure } from '../core/model.js';
import { measureWords } from '../core/measure-text.js';
import { svg } from '../view/overlay.js';
import { drawLabel } from '../view/routes-layer.js';
import { MEASURE_COLOR } from '../view/measures-layer.js';

const SNAP_RADIUS_PX = 10; // the same radius the tool manager uses for `e.snap`
const DUPLICATE_PX = 4; // a press this close (on screen) to the one before, soon after it, is the second half of a double-click
const LABEL_OFFSET_PX = 18;
const DOUBLE_CLICK_MS = 500;

const HINTS = {
  idle: 'Click one end of what you want to measure. Hold Shift to lock to 45° steps. Esc leaves the tool.',
  second: 'Click the other end. Hold Shift to lock to 45° steps. Esc takes back the first point.',
};

export function createMeasureTool() {
  let ctx = null;
  let stageEl = null;
  /** The first point, with the file and page it was clicked on. */
  let first = null;
  /** A first point taken back with undo, so redo can put it back. */
  let taken = null;
  /** Last pointer state: { screen, shift, hit }, or null while the pointer is off the stage. */
  let cursor = null;
  let preview = null;
  /** Raw pointer position and time of the last press, to recognise the second press of a double-click. */
  let lastPress = null;
  let cleanups = [];

  function resolve(screen, shift, hit) {
    const { viewport, snap } = ctx;
    const radiusPt = SNAP_RADIUS_PX / viewport.scale;
    return constrain({
      from: first ? first.point : null,
      cursor: viewport.toPage(screen),
      hit,
      shift,
      query: (pt) => snap.query(pt, radiusPt, { enabled: true }),
      radiusPt,
    });
  }

  function refresh({ requery = false } = {}) {
    if (!cursor) preview = null;
    else {
      if (requery) {
        const radiusPt = SNAP_RADIUS_PX / ctx.viewport.scale;
        cursor.hit = ctx.snap.query(ctx.viewport.toPage(cursor.screen), radiusPt, { enabled: true });
      }
      preview = resolve(cursor.screen, cursor.shift, cursor.hit);
    }
    ctx.overlay.invalidate('measure-pick');
  }

  function hint() {
    ctx.tools.notifyHistory();
    ctx.measuresLayer.setDimmed(!!first);
    ctx.status.hint(first ? HINTS.second : HINTS.idle);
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
    const end = cursor && preview ? viewport.toScreen(preview) : null;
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
    if (preview.snapped) {
      svg('rect', { x: end.x - 6, y: end.y - 6, width: 12, height: 12, fill: 'none', stroke: '#ffffff', 'stroke-width': 4 }, g);
      svg('rect', { x: end.x - 6, y: end.y - 6, width: 12, height: 12, fill: 'none', stroke: '#111827', 'stroke-width': 1.6 }, g);
    }
    if (preview.locked) {
      const d = `M${end.x} ${end.y - 9}L${end.x + 9} ${end.y}L${end.x} ${end.y + 9}L${end.x - 9} ${end.y}Z`;
      svg('path', { d, fill: 'none', stroke: '#ffffff', 'stroke-width': 4 }, g);
      svg('path', { d, fill: 'none', stroke: '#111827', 'stroke-width': 1.4 }, g);
    }
    if (first) drawReadout(g, page);
  }

  /** The length beside the pointer, and the scale it is read at when the page has more than one. */
  function drawReadout(g, page) {
    const { viewport } = ctx;
    const words = measureWords(page, { scaleId: page.activeScaleId, a: first.point, b: preview });
    const label = drawLabel(g, words.scale ? [words.length, `at ${words.scale}`] : [words.length], { color: MEASURE_COLOR });
    const at = cursor.screen;
    let cx = at.x + LABEL_OFFSET_PX + label.width / 2;
    let cy = at.y + LABEL_OFFSET_PX + label.height / 2;
    if (cx + label.width / 2 > viewport.stageWidth - 4) cx = at.x - LABEL_OFFSET_PX - label.width / 2;
    if (cy + label.height / 2 > viewport.stageHeight - 4) cy = at.y - LABEL_OFFSET_PX - label.height / 2;
    label.moveTo(cx, cy);
  }

  // ---------------------------------------------------------------- tool interface

  return {
    id: 'measure',
    cursor: 'crosshair',
    snaps: true,

    activate(context) {
      ctx = context;
      stageEl = ctx.overlay.root.parentElement;
      stageEl.style.cursor = 'crosshair';
      ctx.overlay.addLayer('measure-pick', draw, { z: 31 });
      const on = (target, type, fn) => {
        target.addEventListener(type, fn);
        cleanups.push(() => target.removeEventListener(type, fn));
      };
      on(stageEl, 'contextmenu', (ev) => ev.preventDefault());
      on(stageEl, 'pointerleave', () => {
        cursor = null;
        refresh();
      });
      // Shift is read from the event, never remembered: a key released while another tool was active must not stick.
      const shiftChanged = (ev) => {
        if (ev.key !== 'Shift' || !cursor) return;
        cursor.shift = ev.shiftKey;
        refresh();
      };
      on(window, 'keydown', shiftChanged);
      on(window, 'keyup', shiftChanged);
      on(window, 'blur', () => {
        if (cursor) cursor.shift = false;
      });
      cleanups.push(ctx.viewport.on('change', () => refresh({ requery: true })));
      // A first point belongs to one page; moving to another file or page drops it.
      cleanups.push(ctx.store.on('active', () => {
        first = null;
        taken = null;
        cursor = null;
        hint();
        refresh();
      }));
      // Once undo or redo has gone on into the store, a first point taken back before that is no longer next in line.
      cleanups.push(ctx.store.on('page', () => {
        taken = null;
      }));
      cleanups.push(ctx.store.on('documents', (e) => {
        if (e.type === 'remove' && first && first.docId === e.docId) drop();
      }));
      hint();
    },

    deactivate() {
      first = null;
      taken = null;
      lastPress = null;
      cursor = null;
      preview = null;
      ctx.measuresLayer.setDimmed(false);
      ctx.tools.notifyHistory();
      for (const fn of cleanups) fn();
      cleanups = [];
      ctx.overlay.removeLayer('measure-pick');
      stageEl.style.cursor = '';
      ctx.status.hint('');
    },

    pointerDown(e) {
      cursor = { screen: e.screen, shift: e.shift, hit: e.snap };
      if (e.button === 2) {
        if (first) drop();
        return;
      }
      if (e.button !== 0) return;
      // The second press of a double-click is judged by where the pointer really was and when, not by where the
      // point ended up: Shift or a snap can put a point far from the pointer.
      const previous = lastPress;
      lastPress = { screen: e.screen, time: e.original?.timeStamp ?? performance.now() };
      if (previous && lastPress.time - previous.time < DOUBLE_CLICK_MS && distance(previous.screen, e.screen) < DUPLICATE_PX) return;
      const point = resolve(e.screen, cursor.shift, e.snap);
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
      cursor = { screen: e.screen, shift: e.shift, hit: e.snap };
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
