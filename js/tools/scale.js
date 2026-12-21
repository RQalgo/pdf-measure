// Scale tool: click the two ends of a dimension you know, then say what it is.
//
// The same picking is used three ways. 'set' (the default) asks for the real length and makes the page scale from it.
// 'route' does the same for one route (started from Scale for this route in the route breakdown), so the result goes to that route only.
// 'check' (started from the scale panel) asks for the length printed on the drawing and compares it with the page
// scale. Shift locks the angle. A live line and the length on paper follow the pointer. Esc takes back the first
// point, and with none left leaves the tool. Dialogs and commits are in ui/scale-actions.js.

import { constrain } from '../core/constrain.js';
import { distance } from '../core/geometry.js';
import { formatMm, formatPaperMm } from '../core/format.js';
import { refuseReason } from '../core/scale-ops.js';
import { MIN_REFERENCE_MM, WARN_REFERENCE_MM, ptToMm, realMm } from '../core/scale.js';
import { svg } from '../view/overlay.js';
import { drawLabel } from '../view/routes-layer.js';

const SNAP_RADIUS_PX = 10; // the same radius the tool manager uses for `e.snap`
const MIN_SEPARATION_PX = 3; // a press this close to the first point is the second half of a double-click, not a second point
const LABEL_OFFSET_PX = 18;
const COLOR = '#0b62b5';

const HINTS = {
  set: {
    first: 'Click one end of a dimension you know the length of. Hold Shift to lock the angle. Esc leaves the tool.',
    second: 'Click the other end. Hold Shift to lock the angle. Esc takes back the first point.',
  },
  route: {
    first: 'Scale for one route: click one end of a dimension you know the length of. Hold Shift to lock the angle. Esc leaves the tool.',
    second: 'Click the other end. Hold Shift to lock the angle. Esc takes back the first point.',
  },
  check: {
    first: 'Checking the scale: click one end of a second dimension with a printed length. Esc leaves the tool.',
    second: 'Click the other end of that dimension. Esc takes back the first point.',
  },
};

/** @param {ReturnType<typeof import('../ui/scale-actions.js').createScaleActions>} actions */
export function createScaleTool(actions) {
  let ctx = null;
  let stageEl = null;
  let purpose = 'set';
  /** The route a 'route' pick is for. */
  let routeId = null;
  /** First and second points, in page space. The second stays while the dialog is open so the line stays on screen. */
  let a = null;
  let b = null;
  /** The file and page the first point was clicked on: what the scale is for, whatever happens to the active page meanwhile. */
  let target = null;
  let busy = false;
  let cursor = null;
  let preview = null;
  let cleanups = [];

  function resolve(screen, shift, hit) {
    const { viewport, snap } = ctx;
    const radiusPt = SNAP_RADIUS_PX / viewport.scale;
    return constrain({
      from: a,
      cursor: viewport.toPage(screen),
      hit,
      shift,
      query: (pt) => snap.query(pt, radiusPt, { enabled: true }),
      radiusPt,
    });
  }

  function refresh({ requery = false } = {}) {
    if (!cursor || busy) preview = null;
    else {
      if (requery) {
        const radiusPt = SNAP_RADIUS_PX / ctx.viewport.scale;
        cursor.hit = ctx.snap.query(ctx.viewport.toPage(cursor.screen), radiusPt, { enabled: true });
      }
      preview = resolve(cursor.screen, cursor.shift, cursor.hit);
    }
    ctx.overlay.invalidate('scale-pick');
  }

  function hint() {
    ctx.status.hint(HINTS[purpose][a ? 'second' : 'first']);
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
    const end = b ?? preview;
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
    if (!cursor || !preview || b) return;
    const at = viewport.toScreen(preview);
    if (preview.snapped) {
      svg('rect', { x: at.x - 6, y: at.y - 6, width: 12, height: 12, fill: 'none', stroke: '#ffffff', 'stroke-width': 4 }, g);
      svg('rect', { x: at.x - 6, y: at.y - 6, width: 12, height: 12, fill: 'none', stroke: '#111827', 'stroke-width': 1.6 }, g);
    }
    if (preview.locked) {
      const d = `M${at.x} ${at.y - 9}L${at.x + 9} ${at.y}L${at.x} ${at.y + 9}L${at.x - 9} ${at.y}Z`;
      svg('path', { d, fill: 'none', stroke: '#ffffff', 'stroke-width': 4 }, g);
      svg('path', { d, fill: 'none', stroke: '#111827', 'stroke-width': 1.4 }, g);
    }
    if (a) drawReadout(g);
  }

  function dot(g, p) {
    svg('circle', { cx: p.x, cy: p.y, r: 5, fill: '#ffffff', stroke: COLOR, 'stroke-width': 2.2 }, g);
  }

  /** Length on paper beside the pointer, with a word when it is too short to use. When checking, also what the scale gives. */
  function drawReadout(g) {
    const { viewport, store } = ctx;
    const mm = ptToMm(distance(a, preview));
    const lines = [`${formatPaperMm(mm)} on paper`];
    if (purpose === 'check') {
      const page = store.activePage();
      const scale = page?.scales.find((s) => s.id === page.activeScaleId);
      if (scale) lines.push(`${formatMm(realMm(distance(a, preview), scale.n))} at the current scale`);
    } else if (mm < MIN_REFERENCE_MM) lines.push('Too short to use');
    else if (mm < WARN_REFERENCE_MM) lines.push('Short: a longer one is better');
    const label = drawLabel(g, lines, { color: purpose !== 'check' && mm < MIN_REFERENCE_MM ? '#b42318' : COLOR });
    const at = cursor.screen;
    let cx = at.x + LABEL_OFFSET_PX + label.width / 2;
    let cy = at.y + LABEL_OFFSET_PX + label.height / 2;
    if (cx + label.width / 2 > viewport.stageWidth - 4) cx = at.x - LABEL_OFFSET_PX - label.width / 2;
    if (cy + label.height / 2 > viewport.stageHeight - 4) cy = at.y - LABEL_OFFSET_PX - label.height / 2;
    label.moveTo(cx, cy);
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
      stageEl = ctx.overlay.root.parentElement;
      stageEl.style.cursor = 'crosshair';
      ctx.overlay.addLayer('scale-pick', draw, { z: 35 });
      const on = (target, type, fn) => {
        target.addEventListener(type, fn);
        cleanups.push(() => target.removeEventListener(type, fn));
      };
      on(stageEl, 'contextmenu', (ev) => ev.preventDefault());
      on(stageEl, 'pointerleave', () => {
        cursor = null;
        refresh();
      });
      // Shift is read from the event, never remembered, so a key released while another tool was active cannot stick.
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
      cleanups.push(ctx.store.on('active', () => {
        cursor = null;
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
      cursor = null;
      preview = null;
      for (const fn of cleanups) fn();
      cleanups = [];
      ctx.overlay.removeLayer('scale-pick');
      stageEl.style.cursor = '';
      ctx.status.hint('');
    },

    pointerDown(e) {
      if (busy) return;
      cursor = { screen: e.screen, shift: e.shift, hit: e.snap };
      if (e.button === 2) {
        if (a) reset();
        return;
      }
      if (e.button !== 0) return;
      const point = resolve(e.screen, cursor.shift, e.snap);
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
      cursor = { screen: e.screen, shift: e.shift, hit: e.snap };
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
