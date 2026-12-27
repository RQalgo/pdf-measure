// Scale tool: click the two ends of a dimension you know, then say what it is.
//
// The same picking is used three ways. 'set' (the default) asks for the real length and makes the page scale from it.
// 'route' does the same for one route (started from Scale for this route in the route breakdown), so the result goes to that route only.
// 'check' (started from the scale panel) asks for the length printed on the drawing and compares it with the page
// scale. Shift locks the angle. A live line and the length on paper follow the pointer. Esc takes back the first
// point, and with none left leaves the tool. Dialogs and commits are in ui/scale-actions.js.

import { distance } from '../core/geometry.js';
import { formatMm, formatPaperMm } from '../core/format.js';
import { refuseReason } from '../core/scale-ops.js';
import { MIN_REFERENCE_MM, WARN_REFERENCE_MM, ptToMm, realMm } from '../core/scale.js';
import { svg } from '../view/overlay.js';
import { drawLabel } from '../view/routes-layer.js';
import { createPointPicker } from './point-picker.js';

const MIN_SEPARATION_PX = 3; // a press this close to the first point is the second half of a double-click, not a second point
const COLOR = '#0b62b5';

// Shown until the first point is clicked.
const HINTS = {
  set: 'Click both ends of a known length',
  route: 'Click both ends of a known length',
  check: 'Click both ends of a second known length',
};

/** @param {ReturnType<typeof import('../ui/scale-actions.js').createScaleActions>} actions */
export function createScaleTool(actions) {
  let ctx = null;
  let purpose = 'set';
  /** The route a 'route' pick is for. */
  let routeId = null;
  /** First and second points, in page space. The second stays while the dialog is open so the line stays on screen. */
  let a = null;
  let b = null;
  /** The file and page the first point was clicked on: what the scale is for, whatever happens to the active page meanwhile. */
  let target = null;
  let busy = false;

  const picker = createPointPicker({ layer: 'scale-pick', z: 35, draw, from: () => ({ from: a }), paused: () => busy });
  const { refresh } = picker;

  function hint() {
    ctx.status.hint(a ? '' : HINTS[purpose]);
  }

  function reset() {
    a = null;
    b = null;
    target = null;
    busy = false;
    hint();
    refresh();
  }

  // ---------------------------------------------------------------- drawing

  function draw(g) {
    const { viewport, store } = ctx;
    if (target && (target.docId !== store.activeDocId || target.pageIndex !== store.activePageIndex)) return;
    const end = b ?? picker.preview;
    if (a) {
      const p = viewport.toScreen(a);
      if (end) {
        const q = viewport.toScreen(end);
        const line = { x1: p.x, y1: p.y, x2: q.x, y2: q.y, 'stroke-linecap': 'round', fill: 'none' };
        svg('line', { ...line, stroke: '#ffffff', 'stroke-width': 5 }, g);
        svg('line', { ...line, stroke: COLOR, 'stroke-width': 2 }, g);
        if (b) dot(g, q);
      }
      dot(g, p);
    }
    if (!picker.screen || !picker.preview || b) return;
    picker.drawMarks(g);
    if (a) drawReadout(g);
  }

  function dot(g, p) {
    svg('circle', { cx: p.x, cy: p.y, r: 5, fill: '#ffffff', stroke: COLOR, 'stroke-width': 2.2 }, g);
  }

  /** Length on paper beside the pointer, with a word when it is too short to use. When checking, also what the scale gives. */
  function drawReadout(g) {
    const { store } = ctx;
    const { preview } = picker;
    const mm = ptToMm(distance(a, preview));
    const lines = [`${formatPaperMm(mm)} on paper`];
    if (purpose === 'check') {
      const page = store.activePage();
      const scale = page?.scales.find((s) => s.id === page.activeScaleId);
      if (scale) lines.push(`${formatMm(realMm(distance(a, preview), scale.n))} at the current scale`);
    } else if (mm < MIN_REFERENCE_MM) lines.push('Too short to use');
    else if (mm < WARN_REFERENCE_MM) lines.push('Short: a longer one is better');
    const label = drawLabel(g, lines, { color: purpose !== 'check' && mm < MIN_REFERENCE_MM ? '#b42318' : COLOR });
    picker.placeLabel(label);
  }

  // ---------------------------------------------------------------- finishing

  async function second(point) {
    if (purpose !== 'check') {
      const reason = refuseReason(a, point);
      if (reason) {
        ctx.toast.error(reason);
        return;
      }
    }
    b = { x: point.x, y: point.y };
    busy = true;
    const picked = target;
    refresh();
    let outcome = 'cancel';
    try {
      outcome = await actions.finishPick({ purpose, a, b, target: picked, routeId });
    } finally {
      busy = false;
    }
    if (ctx.tools.active !== tool) return; // the user moved on while the dialog was open
    if (outcome === 'done') ctx.tools.use('select');
    else reset();
  }

  // ---------------------------------------------------------------- tool interface

  const tool = {
    id: 'scale',
    cursor: 'crosshair',
    snaps: true,

    /** Starts picking for 'set', 'route' (with that route's id) or 'check'. Called by the panels right after they switch to this tool. */
    begin(kind, forRoute = null) {
      purpose = kind === 'check' || kind === 'route' ? kind : 'set';
      routeId = purpose === 'route' ? forRoute : null;
      reset();
    },

    activate(context) {
      ctx = context;
      purpose = 'set';
      routeId = null;
      a = null;
      b = null;
      busy = false;
      picker.start(ctx);
      picker.whenStopped(ctx.store.on('active', () => {
        picker.forget();
        // A dialog may be open for a pick on the page that was left: it finishes where it started.
        if (busy) return;
        // Otherwise the pick is dropped, so a route's scale is never set from points on another page.
        ctx.toast.info('Measuring stopped because the page changed.');
        if (ctx.tools.has('select')) ctx.tools.use('select');
      }));
      hint();
    },

    deactivate() {
      a = null;
      b = null;
      target = null;
      picker.stop();
    },

    pointerDown(e) {
      if (busy) return;
      picker.follow(e);
      if (e.button === 2) {
        if (a) reset();
        return;
      }
      if (e.button !== 0) return;
      const point = picker.point();
      if (!a) {
        a = { x: point.x, y: point.y };
        target = { docId: ctx.store.activeDocId, pageIndex: ctx.store.activePageIndex };
        hint();
        refresh();
        return;
      }
      if (distance(ctx.viewport.toScreen(a), ctx.viewport.toScreen(point)) < MIN_SEPARATION_PX) return;
      second(point);
    },

    pointerMove(e) {
      picker.follow(e);
      refresh();
    },

    key(e) {
      if (e.key !== 'Escape') return false;
      if (a && !busy) reset();
      else if (ctx.tools.has('select')) ctx.tools.use('select');
      return true;
    },
  };
  return tool;
}
