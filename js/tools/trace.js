// Trace tool: click along a pipe to lay down a route, read its length as you go.
//
// Click adds a corner. Double-click, Enter or right-click finishes the route; the tool stays on for the next one.
// Backspace or Ctrl+Z takes back the last corner. Esc throws the route away (a toast offers Undo) and, with nothing
// in progress, returns to the select tool. Shift locks the direction to 45 degree steps.
// A route in progress lives only in this tool and is committed to the store when it is finished. Leaving the page
// or the tool, or closing the tab, finishes it first if it has two points, so nothing is lost silently.

import { distance } from '../core/geometry.js';
import { announceJunction } from '../ui/junction-toast.js';
import { createRoute, createRoutePt } from '../core/model.js';
import { PALETTE, fileRoutes, nextColor, nextName } from '../core/palette.js';
import { appendPoint, prependPoint } from '../core/route-edit.js';
import { lengthText } from '../core/route-text.js';
import { scaleText } from '../core/scale-ops.js';
import { routeSummary } from '../core/totals.js';
import { drawLabel, strokeRoute } from '../view/routes-layer.js';
import { svg } from '../view/overlay.js';
import { drawJoinHint } from '../view/snap-hint.js';
import { reportNearMiss } from '../ui/near-miss.js';
import { createPointPicker } from './point-picker.js';

const HINTS = { draw: 'Click along the pipe', finish: 'Right-click to finish' };

export function createTraceTool() {
  let ctx = null;
  /** @type {null | { docId: string, pageIndex: number, routeId: string|null, side: 'start'|'end', anchor: number, points: {x:number,y:number}[] }} */
  let draft = null;
  /** The last route thrown away with Esc, so Undo can bring it back. */
  let discarded = null;
  /** Corners taken back with undo while drawing, newest last, so redo can put them back. */
  let redoStack = [];
  let closeToast = null;

  const added = () => (draft ? draft.points.length - draft.anchor : 0);
  const canFinish = () => !!draft && draft.points.length >= 2 && added() >= 1;

  const draftPage = () => ctx.store.getDoc(draft.docId)?.pages[draft.pageIndex] ?? null;
  const draftRoute = () => (draft?.routeId ? draftPage()?.routes.find((r) => r.id === draft.routeId) ?? null : null);

  const picker = createPointPicker({
    layer: 'trace', z: 30, draw, snapOptions, corners: true,
    from: () => ({ from: draft?.points.at(-1) ?? null, prev: draft?.points.at(-2) ?? null }),
  });
  const { refresh } = picker;

  /** Snapping to the routes already on the page, never to the route being drawn, except closing on its own start. */
  function snapOptions() {
    return { routes: { ignoreRoutes: draft ? [draft.routeId] : [], extraEnds: draft && draft.points.length >= 3 ? [draft.points[0]] : [] } };
  }

  function hint() {
    ctx.tools.notifyHistory();
    ctx.routesLayer.setDimmed(!!draft);
    ctx.status.hint(canFinish() ? HINTS.finish : HINTS.draw);
  }

  // ---------------------------------------------------------------- finishing and discarding

  /** Commits the draft as a new route, or as more corners on the route it continues. Returns the route's name, or null. */
  function commitDraft({ select }) {
    const { store } = ctx;
    const d = draft;
    draft = null;
    if (!d || d.points.length < 2 || d.points.length <= d.anchor) return null;
    const doc = store.getDoc(d.docId);
    if (!doc) return null;
    const fresh = d.points.slice(d.anchor);
    const before = doc.pages[d.pageIndex];
    let routeId = d.routeId;
    let name = null;
    store.commit(d.docId, d.routeId ? 'Extend route' : 'Trace route', (draftDoc) => {
      const page = draftDoc.pages[d.pageIndex];
      if (!d.routeId) {
        const route = createRoute({
          name: nextName(fileRoutes(draftDoc)), color: nextColor(fileRoutes(draftDoc)), scaleId: page.activeScaleId,
          points: fresh.map((p) => createRoutePt({ x: p.x, y: p.y })),
        });
        routeId = route.id;
        name = route.name;
        page.routes.push(route);
        return;
      }
      const index = page.routes.findIndex((r) => r.id === d.routeId);
      if (index < 0) return;
      let route = page.routes[index];
      for (const p of fresh) route = d.side === 'end' ? appendPoint(route, p) : prependPoint(route, p);
      page.routes[index] = route;
      name = route.name;
    });
    if (name && select && store.activeDocId === d.docId && store.activePageIndex === d.pageIndex) {
      store.setSelection({ type: 'route', id: routeId });
    }
    const here = store.activeDocId === d.docId && store.activePageIndex === d.pageIndex;
    if (name && here && announceJunction(ctx, before, routeId)) return name;
    if (name) reportNearMiss(ctx, routeId, d.routeId ? [d.side] : ['start', 'end']);
    return name;
  }

  function finish() {
    if (!canFinish()) return false;
    commitDraft({ select: true });
    redoStack = [];
    forgetDiscarded();
    hint();
    refresh();
    return true;
  }

  /** Finishes a route in progress because the user left it (page, tool or tab). */
  function keepUnfinished() {
    if (!draft) return;
    const name = canFinish() ? commitDraft({ select: false }) : null;
    draft = null;
    if (name) ctx.toast.info(`The unfinished route was kept as “${name}”.`);
  }

  function forgetDiscarded() {
    discarded = null;
    closeToast?.();
    closeToast = null;
  }

  function discard() {
    const hadWork = added() >= 2 || (draft.anchor > 0 && added() >= 1);
    discarded = hadWork ? draft : null;
    redoStack = [];
    draft = null;
    hint();
    refresh();
    if (hadWork) {
      closeToast = ctx.toast.info('Route cancelled.', { timeout: 8000, action: { label: 'Undo', run: restore } });
    }
  }

  function restore() {
    const d = discarded;
    if (!d || draft || ctx.tools.active?.id !== 'trace') return;
    if (ctx.store.activeDocId !== d.docId || ctx.store.activePageIndex !== d.pageIndex) return;
    forgetDiscarded();
    draft = d;
    hint();
    refresh();
  }

  function removeLast() {
    if (added() > 0) redoStack.push(draft.points.pop());
    else draft = null;
    if (draft && draft.points.length === 0) draft = null;
    hint();
    refresh();
  }

  function putBack() {
    if (!draft || !redoStack.length) return;
    draft.points.push(redoStack.pop());
    hint();
    refresh();
  }

  function start(point) {
    forgetDiscarded();
    redoStack = [];
    const { store } = ctx;
    draft = { docId: store.activeDocId, pageIndex: store.activePageIndex, routeId: null, side: 'end', anchor: 0, points: [{ x: point.x, y: point.y }] };
  }

  // ---------------------------------------------------------------- drawing

  function draw(g) {
    const { viewport } = ctx;
    const page = draft ? draftPage() : null;
    if (draft && !page) return;
    const route = draftRoute();
    const color = route ? route.color : page ? nextColor(fileRoutes(ctx.store.getDoc(draft.docId))) : PALETTE[0];
    const screen = (draft ? draft.points : []).map((p) => viewport.toScreen(p));
    if (draft) {
      strokeRoute(g, screen.slice(Math.max(draft.anchor - 1, 0)), color, { state: 'draft' });
      screen.slice(draft.anchor).forEach((p, i) => {
        svg('circle', { cx: p.x, cy: p.y, r: i === 0 && !draft.anchor ? 5.5 : 4, fill: '#ffffff', stroke: color, 'stroke-width': 2.2 }, g);
      });
    }
    const { preview } = picker;
    if (!picker.screen || !preview) return;
    const end = viewport.toScreen(preview);
    if (draft) {
      strokeRoute(g, [screen.at(-1), end], color, { state: 'draft', dashed: true });
      drawReadout(g, page, route);
    }
    picker.drawMarks(g);
    drawJoinHint(g, end, preview.joins, viewport);
  }

  /** Segment length and running total, next to the pointer. */
  function drawReadout(g, page, route) {
    const { preview } = picker;
    const last = draft.points.at(-1);
    const scaleId = route ? route.scaleId : page.activeScaleId;
    const summarise = (points) => routeSummary(page, { points, scaleId, bends: {}, markers: [] });
    const total = summarise([...draft.points, preview]);
    const segment = summarise([last, preview]);
    // A route with its own scale says which one the length is read at.
    const scale = scaleId !== page.activeScaleId ? page.scales.find((s) => s.id === scaleId) : null;
    const lines = [lengthText(segment, { compact: true }), `Total ${lengthText(total)}${scale ? ` at ${scaleText(scale.n)}` : ''}`];
    const label = drawLabel(g, lines, { color: '#1b1f24' });
    picker.placeLabel(label);
  }

  // ---------------------------------------------------------------- tool interface

  return {
    id: 'trace',
    cursor: 'crosshair',
    snaps: true,
    snapOptions,

    activate(context) {
      ctx = context;
      picker.start(ctx);
      picker.whenStopped(ctx.store.on('active', () => {
        keepUnfinished();
        picker.forget();
        forgetDiscarded();
        redoStack = [];
        hint();
        refresh();
      }));
      picker.whenStopped(ctx.store.on('documents', (e) => {
        if (e.type === 'remove' && draft && draft.docId === e.docId) draft = null;
      }));
      picker.whenStopped(ctx.store.on('page', () => {
        // Undo can remove the route a continuation was growing; there is nothing left to extend then.
        if (draft?.routeId && !draftRoute()) {
          draft = null;
          hint();
          refresh();
        }
      }));
      hint();
    },

    deactivate() {
      keepUnfinished();
      forgetDiscarded();
      redoStack = [];
      ctx.routesLayer.setDimmed(false);
      ctx.tools.notifyHistory();
      picker.stop();
    },

    pointerDown(e) {
      picker.follow(e);
      if (e.button === 2) {
        if (draft && !finish()) {
          draft = null;
          hint();
          refresh();
        }
        return;
      }
      if (e.button !== 0) return;
      if (picker.isRepeat(e)) return;
      const point = picker.point();
      if (!draft) start(point);
      else {
        const last = ctx.viewport.toScreen(draft.points.at(-1));
        if (distance(last, ctx.viewport.toScreen(point)) < 1) return; // would be a zero-length segment
        draft.points.push({ x: point.x, y: point.y });
        redoStack = [];
      }
      hint();
      refresh();
    },

    pointerMove(e) {
      picker.follow(e);
      refresh();
    },

    doubleClick() {
      finish();
    },

    key(e) {
      if (e.key === 'Enter') return draft ? (finish(), true) : false;
      if (e.key === 'Backspace') {
        if (!draft) return false;
        removeLast();
        return true;
      }
      if (e.key === 'Escape') {
        if (draft) discard();
        else if (ctx.tools.has('select')) ctx.tools.use('select');
        return true;
      }
      return false;
    },

    // While a route is being drawn, undo and redo take corners off and put them back; the store is not touched.
    ownsHistory: () => !!draft,
    canUndo: () => !!draft || !!discarded,
    canRedo: () => !!draft && redoStack.length > 0,
    undo() {
      if (draft) removeLast();
      else restore();
      return true;
    },
    redo() {
      putBack();
      return true;
    },
    undoLabel: () => (draft ? 'last corner' : 'cancelled route'),
    redoLabel: () => 'last corner',
    /** True when an unfinished route would be lost by closing the file (or the tab, without a docId). */
    hasUnsavedWork: (docId) => !!draft && draft.points.length >= 2 && added() >= 1 && (docId === undefined || draft.docId === docId),

    /** Carries on tracing from an end of an existing route (called by the select tool right after it switches here). */
    continueRoute(routeId, side) {
      const { store } = ctx;
      const route = store.activePage()?.routes.find((r) => r.id === routeId);
      if (!route) return;
      const points = (side === 'end' ? route.points : [...route.points].reverse()).map((p) => ({ x: p.x, y: p.y }));
      forgetDiscarded();
      redoStack = [];
      draft = { docId: store.activeDocId, pageIndex: store.activePageIndex, routeId, side, anchor: points.length, points };
      store.setSelection({ type: 'route', id: routeId });
      hint();
      refresh();
    },
  };
}
