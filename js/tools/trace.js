// Trace tool: click along a pipe to lay down a route, read its length as you go.
//
// Click adds a corner. Double-click, Enter or right-click finishes the route; the tool stays on for the next one.
// Backspace or Ctrl+Z takes back the last corner. Esc throws the route away (a toast offers Undo) and, with nothing
// in progress, returns to the select tool. Shift locks the direction to 45 degree steps.
// A route in progress lives only in this tool and is committed to the store when it is finished. Leaving the page
// or the tool, or closing the tab, finishes it first if it has two points, so nothing is lost silently.

import { constrain } from '../core/constrain.js';
import { distance } from '../core/geometry.js';
import { createRoute, createRoutePt } from '../core/model.js';
import { PALETTE, nextColor, nextName } from '../core/palette.js';
import { appendPoint, prependPoint } from '../core/route-edit.js';
import { lengthText } from '../core/route-text.js';
import { routeSummary } from '../core/totals.js';
import { drawLabel, strokeRoute } from '../view/routes-layer.js';
import { svg } from '../view/overlay.js';

const SNAP_RADIUS_PX = 10; // the same radius the tool manager uses for `e.snap`
const DUPLICATE_PX = 4; // a click this close to the last corner is the second half of a double-click
const LABEL_OFFSET_PX = 18;

const HINTS = {
  idle: 'Click to start a route. Hold Shift to lock to 45° steps. Esc leaves the tool.',
  first: 'Click the next corner. Backspace or Esc cancels.',
  drawing: 'Click to add a corner. Double-click, Enter or right-click finishes. Backspace removes the last corner. Esc cancels.',
};

export function createTraceTool() {
  let ctx = null;
  let stageEl = null;
  /** @type {null | { docId: string, pageIndex: number, routeId: string|null, side: 'start'|'end', anchor: number, points: {x:number,y:number}[] }} */
  let draft = null;
  /** The last route thrown away with Esc, so Undo can bring it back. */
  let discarded = null;
  /** Last pointer state: { screen, shift, hit }, or null while the pointer is off the stage. */
  let cursor = null;
  let preview = null;
  let shiftKey = false;
  let cleanups = [];

  const added = () => (draft ? draft.points.length - draft.anchor : 0);
  const canFinish = () => !!draft && draft.points.length >= 2 && added() >= 1;

  const draftPage = () => ctx.store.getDoc(draft.docId)?.pages[draft.pageIndex] ?? null;
  const draftRoute = () => (draft?.routeId ? draftPage()?.routes.find((r) => r.id === draft.routeId) ?? null : null);

  function resolve(screen, shift, hit) {
    const { viewport, snap } = ctx;
    const radiusPt = SNAP_RADIUS_PX / viewport.scale;
    const points = draft ? draft.points : [];
    return constrain({
      from: points.at(-1) ?? null,
      prev: points.at(-2) ?? null,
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
    ctx.overlay.invalidate('trace');
  }

  function hint() {
    ctx.status.hint(!draft || draft.points.length === 0 ? HINTS.idle : draft.points.length === 1 ? HINTS.first : HINTS.drawing);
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
    let routeId = d.routeId;
    let name = null;
    store.commit(d.docId, d.routeId ? 'Extend route' : 'Trace route', (draftDoc) => {
      const page = draftDoc.pages[d.pageIndex];
      if (!d.routeId) {
        const route = createRoute({
          name: nextName(page), color: nextColor(page), scaleId: page.activeScaleId,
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
    return name;
  }

  function finish() {
    if (!canFinish()) return false;
    commitDraft({ select: true });
    discarded = null;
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

  function discard() {
    const hadWork = added() >= 2 || (draft.anchor > 0 && added() >= 1);
    discarded = hadWork ? draft : null;
    draft = null;
    hint();
    refresh();
    if (hadWork) {
      ctx.toast.info('Route cancelled.', { timeout: 8000, action: { label: 'Undo', run: restore } });
    }
  }

  function restore() {
    const d = discarded;
    if (!d || draft || ctx.tools.active?.id !== 'trace') return;
    if (ctx.store.activeDocId !== d.docId || ctx.store.activePageIndex !== d.pageIndex) return;
    discarded = null;
    draft = d;
    hint();
    refresh();
  }

  function removeLast() {
    if (added() > 0) draft.points.pop();
    else draft = null;
    if (draft && draft.points.length === 0) draft = null;
    hint();
    refresh();
  }

  function start(point) {
    discarded = null;
    const { store } = ctx;
    draft = { docId: store.activeDocId, pageIndex: store.activePageIndex, routeId: null, side: 'end', anchor: 0, points: [{ x: point.x, y: point.y }] };
  }

  // ---------------------------------------------------------------- drawing

  function draw(g) {
    const { viewport } = ctx;
    const page = draft ? draftPage() : null;
    if (draft && !page) return;
    const route = draftRoute();
    const color = route ? route.color : page ? nextColor(page) : PALETTE[0];
    const screen = (draft ? draft.points : []).map((p) => viewport.toScreen(p));
    if (draft) {
      strokeRoute(g, screen.slice(Math.max(draft.anchor - 1, 0)), color, { state: 'hover' });
      screen.slice(draft.anchor).forEach((p, i) => {
        svg('circle', { cx: p.x, cy: p.y, r: i === 0 && !draft.anchor ? 5.5 : 4, fill: '#ffffff', stroke: color, 'stroke-width': 2.2 }, g);
      });
    }
    if (!cursor || !preview) return;
    const end = viewport.toScreen(preview);
    if (draft) {
      strokeRoute(g, [screen.at(-1), end], color, { dashed: true });
      drawReadout(g, page, route);
    }
    drawCursorMarks(g, end);
  }

  function drawCursorMarks(g, end) {
    if (preview.snapped) {
      svg('rect', { x: end.x - 6, y: end.y - 6, width: 12, height: 12, fill: 'none', stroke: '#ffffff', 'stroke-width': 4 }, g);
      svg('rect', { x: end.x - 6, y: end.y - 6, width: 12, height: 12, fill: 'none', stroke: '#111827', 'stroke-width': 1.6 }, g);
    }
    if (preview.locked) {
      const d = `M${end.x} ${end.y - 9}L${end.x + 9} ${end.y}L${end.x} ${end.y + 9}L${end.x - 9} ${end.y}Z`;
      svg('path', { d, fill: 'none', stroke: '#ffffff', 'stroke-width': 4 }, g);
      svg('path', { d, fill: 'none', stroke: '#111827', 'stroke-width': 1.4 }, g);
    }
  }

  /** Segment length and running total, next to the pointer. */
  function drawReadout(g, page, route) {
    const { viewport } = ctx;
    const last = draft.points.at(-1);
    const scaleId = route ? route.scaleId : page.activeScaleId;
    const summarise = (points) => routeSummary(page, { points, scaleId, bends: {}, markers: [] });
    const total = summarise([...draft.points, preview]);
    const segment = summarise([last, preview]);
    const lines = [lengthText(segment, { compact: true }), `Total ${lengthText(total)}`];
    const label = drawLabel(g, lines, { color: '#1b1f24' });
    const at = cursor.screen;
    let cx = at.x + LABEL_OFFSET_PX + label.width / 2;
    let cy = at.y + LABEL_OFFSET_PX + label.height / 2;
    if (cx + label.width / 2 > viewport.stageWidth - 4) cx = at.x - LABEL_OFFSET_PX - label.width / 2;
    if (cy + label.height / 2 > viewport.stageHeight - 4) cy = at.y - LABEL_OFFSET_PX - label.height / 2;
    label.moveTo(cx, cy);
  }

  // ---------------------------------------------------------------- tool interface

  return {
    id: 'trace',
    cursor: 'crosshair',
    snaps: true,

    activate(context) {
      ctx = context;
      stageEl = ctx.overlay.root.parentElement;
      stageEl.style.cursor = 'crosshair';
      ctx.overlay.addLayer('trace', draw, { z: 30 });
      const on = (target, type, fn, opts) => {
        target.addEventListener(type, fn, opts);
        cleanups.push(() => target.removeEventListener(type, fn, opts));
      };
      on(stageEl, 'contextmenu', (ev) => ev.preventDefault());
      on(stageEl, 'pointerleave', () => {
        cursor = null;
        refresh();
      });
      on(window, 'keydown', (ev) => {
        if (ev.key === 'Shift' && !shiftKey) {
          shiftKey = true;
          if (cursor) cursor.shift = true;
          refresh();
        }
      });
      on(window, 'keyup', (ev) => {
        if (ev.key === 'Shift') {
          shiftKey = false;
          if (cursor) cursor.shift = false;
          refresh();
        }
      });
      on(window, 'blur', () => {
        shiftKey = false;
        if (cursor) cursor.shift = false;
      });
      on(window, 'beforeunload', (ev) => {
        if (!canFinish()) return;
        commitDraft({ select: false });
        ev.preventDefault();
      }, true);
      cleanups.push(ctx.viewport.on('change', () => refresh({ requery: true })));
      cleanups.push(ctx.store.on('active', () => {
        keepUnfinished();
        cursor = null;
        discarded = null;
        hint();
        refresh();
      }));
      cleanups.push(ctx.store.on('documents', (e) => {
        if (e.type === 'remove' && draft && draft.docId === e.docId) draft = null;
      }));
      cleanups.push(ctx.store.on('page', () => {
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
      discarded = null;
      cursor = null;
      preview = null;
      for (const fn of cleanups) fn();
      cleanups = [];
      ctx.overlay.removeLayer('trace');
      stageEl.style.cursor = '';
      ctx.status.hint('');
    },

    pointerDown(e) {
      cursor = { screen: e.screen, shift: e.shift || shiftKey, hit: e.snap };
      if (e.button === 2) {
        if (draft && !finish()) {
          draft = null;
          hint();
          refresh();
        }
        return;
      }
      if (e.button !== 0) return;
      const point = resolve(e.screen, cursor.shift, e.snap);
      if (!draft) start(point);
      else {
        const last = ctx.viewport.toScreen(draft.points.at(-1));
        if (distance(last, ctx.viewport.toScreen(point)) < DUPLICATE_PX) return;
        draft.points.push({ x: point.x, y: point.y });
      }
      hint();
      refresh();
    },

    pointerMove(e) {
      cursor = { screen: e.screen, shift: e.shift || shiftKey, hit: e.snap };
      refresh();
    },

    doubleClick() {
      finish();
    },

    key(e) {
      const ctrl = e.ctrlKey || e.metaKey;
      if (e.key === 'Enter') return draft ? (finish(), true) : false;
      if (e.key === 'Backspace' || (ctrl && !e.shiftKey && e.key.toLowerCase() === 'z')) {
        if (draft) {
          removeLast();
          return true;
        }
        if (e.key !== 'Backspace' && discarded) {
          restore();
          return true;
        }
        return false;
      }
      if (e.key === 'Escape') {
        if (draft) discard();
        else if (ctx.tools.has('select')) ctx.tools.use('select');
        return true;
      }
      return false;
    },

    /** Carries on tracing from an end of an existing route (called by the select tool right after it switches here). */
    continueRoute(routeId, side) {
      const { store } = ctx;
      const route = store.activePage()?.routes.find((r) => r.id === routeId);
      if (!route) return;
      const points = (side === 'end' ? route.points : [...route.points].reverse()).map((p) => ({ x: p.x, y: p.y }));
      discarded = null;
      draft = { docId: store.activeDocId, pageIndex: store.activePageIndex, routeId, side, anchor: points.length, points };
      store.setSelection({ type: 'route', id: routeId });
      hint();
      refresh();
    },
  };
}
