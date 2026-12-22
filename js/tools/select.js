// Select tool (the default): hover and click routes, then edit the selected one by its handles.
//
// A selected route shows a handle on every corner and a smaller one in the middle of every segment.
// Drag a corner to move it, drag a middle handle to add a corner there, Delete or Alt+click removes a corner,
// Delete on a selected route removes the route, double-click an end to carry on tracing from it.
// A tee can be selected, dragged along its route and removed with Delete.
// A quick measurement is selected by clicking it; drag either end to move it (snapping and Shift work as in trace) and
// Delete removes it.
// Routes joined at a dragged corner or end move with it, and so do branches joined partway along a pipe that moves; Ctrl (Cmd)
// moves only the selected route.
// A drag is previewed live and committed once, as one undo step. Shift locks the angle and snapping works like in trace.

import { constrain } from '../core/constrain.js';
import { distance, distanceToSegment } from '../core/geometry.js';
import { moveMarker, placementAt, removeMarker } from '../core/fittings.js';
import { createId } from '../core/model.js';
import { carryBranches, insertPoint, joinedPoints, markerPosition, movePoints, removePoint } from '../core/route-edit.js';
import { fittingsShown } from '../view/fittings-layer.js';
import { drawJoinHint } from '../view/snap-hint.js';
import { reportNearMiss } from '../ui/near-miss.js';
import { announceJunction } from '../ui/junction-toast.js';
import { routeFittings } from '../core/junctions.js';
import { activeMarkers, isActiveMarker } from '../core/valves.js';
import { MEASURE_COLOR } from '../view/measures-layer.js';
import { svg } from '../view/overlay.js';
import { drawLabel } from '../view/routes-layer.js';
import { routeLengthPt } from '../core/totals.js';
import { deleteRoute as removeRoute, lengthWords } from '../ui/route-ops.js';

const SNAP_RADIUS_PX = 10; // the same radius the tool manager uses for `e.snap`
const CORNER_HIT_PX = 10;
const MID_HIT_PX = 9;
const ROUTE_HIT_PX = 8;
const MEASURE_HIT_PX = 7;
const MARKER_HIT_PX = 10;
const CENTRE_FIRST_PX = 6; // inside this, a corner handle wins over a fitting on the same corner
const CORNER_SNAP_PX = 8; // while dragging a fitting, a corner this close takes it
const DRAG_START_PX = 3;
const MIN_SEGMENT_FOR_MID_PX = 30;

const HINTS = {
  none: 'Click a route to select it. Press T to trace a new one.',
  route: 'Drag a corner to move it, or drag a + to add one. Delete removes the route. Double-click an end to carry on tracing.',
  point: 'Drag to move the corner. Delete removes it. Alt+click on any corner removes it. Double-click an end to carry on tracing.',
  marker: 'Drag to slide it along the route. Delete removes it.',
  measure: 'Drag an end to move it. Delete removes the measurement.',
  drag: 'Release to place it. Hold Shift to lock the angle. Esc cancels.',
  joinedPoint: ' Routes joined here move together: hold Ctrl (or Cmd) while dragging to move only this one.',
  joinedDrag: ' Joined routes move too: hold Ctrl (or Cmd) to move only this one.',
};

export function createSelectTool() {
  let ctx = null;
  let stageEl = null;
  /** Active gesture on a handle: { kind, routeId, pointId|index, start, dragging, route (the preview), snapped } */
  let press = null;
  /** The handle under the pointer: { kind: 'corner'|'mid', routeId, pointId|index } or null. */
  let hoverHandle = null;
  /** The segment of the selected route under the pointer: { index, screen } or null. Its length is shown beside the pointer. */
  let hoverSeg = null;
  let cleanups = [];

  const page = () => ctx.store.activePage();
  const selectedMeasure = () => {
    const sel = ctx.store.selection;
    return sel?.type === 'measure' ? page()?.measures.find((m) => m.id === sel.id) ?? null : null;
  };
  /** The measurement as it should look right now: the drag preview when there is one. */
  const shownMeasure = (m) => (press?.measure && press.measure.id === m.id ? press.measure : m);
  const selectedRoute = () => {
    const sel = ctx.store.selection;
    if (!sel || sel.type === 'measure') return null;
    const id = sel.type === 'route' ? sel.id : sel.routeId;
    return page()?.routes.find((r) => r.id === id) ?? null;
  };

  /** The route as it should look right now: the drag preview when there is one. */
  const shown = (route) => press?.routes?.find((r) => r.id === route.id) ?? route;

  /** Handles of a route in screen space. */
  function handlesOf(route) {
    const pts = route.points.map((p) => ctx.viewport.toScreen(p));
    const corners = route.points.map((p, i) => ({ id: p.id, index: i, pt: pts[i] }));
    const mids = [];
    for (let i = 0; i < pts.length - 1; i++) {
      if (distance(pts[i], pts[i + 1]) < MIN_SEGMENT_FOR_MID_PX) continue;
      mids.push({ index: i, pt: { x: (pts[i].x + pts[i + 1].x) / 2, y: (pts[i].y + pts[i + 1].y) / 2 } });
    }
    return { pts, corners, mids };
  }

  /** The nearest fitting within reach of a screen point, as a hit. */
  function markerAt(screen) {
    let best = null;
    for (const route of page().routes) {
      if (!fittingsShown(route, ctx.viewport)) continue; // hidden fittings take no clicks
      const counted = new Set(routeFittings(page(), route).tees.map((t) => t.markerId));
      for (const marker of route.markers.filter((m) => counted.has(m.id))) { // a tee that is not counted is not drawn, so takes no clicks
        const pos = markerPosition(route, marker);
        const d = pos ? distance(screen, ctx.viewport.toScreen(pos)) : Infinity;
        if (d <= MARKER_HIT_PX && (!best || d < best.d)) best = { d, hit: { kind: 'marker', routeId: route.id, markerId: marker.id } };
      }
    }
    return best?.hit ?? null;
  }

  /** What is under a screen point: a handle of the selected route, else the nearest route line, else nothing. */
  function hitTest(screen) {
    const current = page();
    if (!current) return null;
    const selected = selectedRoute();
    if (selected) {
      const { corners, mids } = handlesOf(shown(selected));
      const nearest = (list, radius, make) => {
        let best = null;
        for (const item of list) {
          const d = distance(screen, item.pt);
          if (d <= radius && (!best || d < best.d)) best = { d, hit: make(item) };
        }
        return best?.hit ?? null;
      };
      const corner = (item) => ({ kind: 'corner', routeId: selected.id, pointId: item.id, index: item.index });
      const mid = (item) => ({ kind: 'mid', routeId: selected.id, index: item.index });
      // The centre of a corner handle wins over a fitting on that corner (a tee on a corner is common, and the corner
      // must stay movable). A fitting wins over everything else, including a + handle it covers.
      const hit = nearest(corners, CENTRE_FIRST_PX, corner) ?? markerAt(screen) ?? nearest(corners, CORNER_HIT_PX, corner)
        ?? nearest(mids, MID_HIT_PX, mid);
      if (hit) return hit;
    }
    const marker = markerAt(screen);
    if (marker) return marker;
    const chosen = selectedMeasure();
    if (chosen) {
      const m = shownMeasure(chosen);
      for (const end of ['a', 'b']) {
        if (distance(screen, ctx.viewport.toScreen(m[end])) <= CORNER_HIT_PX) return { kind: 'measure-end', measureId: m.id, end };
      }
    }
    // The nearest route line wins; the selected route gets a small edge, and so do routes drawn later (on top).
    let nearest = null;
    current.routes.forEach((route, order) => {
      const pts = route.points.map((p) => ctx.viewport.toScreen(p));
      let d = Infinity;
      for (let i = 0; i < pts.length - 1; i++) d = Math.min(d, distanceToSegment(screen, pts[i], pts[i + 1]));
      if (d > ROUTE_HIT_PX) return;
      const score = d - (route.id === selected?.id ? 1.5 : 0) - order * 0.001;
      if (!nearest || score < nearest.score) nearest = { score, distance: d, routeId: route.id };
    });
    // A measurement is a thin line the user aimed at on purpose, so on a tie it wins over a route band.
    let line = null;
    for (const m of current.measures) {
      const d = distanceToSegment(screen, ctx.viewport.toScreen(m.a), ctx.viewport.toScreen(m.b));
      if (d <= MEASURE_HIT_PX && (!line || d < line.d)) line = { d, measureId: m.id };
    }
    if (line && (!nearest || line.d <= nearest.distance)) return { kind: 'measure', measureId: line.measureId };
    return nearest ? { kind: 'route', routeId: nearest.routeId } : null;
  }

  function setHover(hit) {
    ctx.routesLayer.setHover(hit?.routeId ?? null);
    ctx.measuresLayer.setHover(hit?.measureId ?? null);
    const handle = hit && hit.kind !== 'route' && hit.kind !== 'measure' ? hit : null;
    const same = (a, b) => (!a && !b) || (a && b && a.kind === b.kind && a.pointId === b.pointId && a.index === b.index && a.markerId === b.markerId && a.end === b.end);
    if (!same(handle, hoverHandle)) {
      hoverHandle = handle;
      ctx.fittingsLayer.setHoverMarker(handle?.kind === 'marker' ? handle.markerId : null);
      ctx.overlay.invalidate('handles');
    }
    if (!hit && hoverSeg) {
      hoverSeg = null;
      ctx.overlay.invalidate('handles');
    }
    stageEl.style.cursor = !hit ? 'default' : hit.kind === 'route' || hit.kind === 'measure' ? 'pointer' : 'move';
  }

  /** Finds the segment of the selected route that `hit` is on (a hit on its line or on a + handle), for the length label. */
  function updateSegment(hit, screen) {
    const route = selectedRoute();
    let index = -1;
    if (route && hit?.routeId === route.id) {
      if (hit.kind === 'mid') index = hit.index;
      else if (hit.kind === 'route') {
        const pts = route.points.map((p) => ctx.viewport.toScreen(p));
        let best = Infinity;
        for (let i = 0; i < pts.length - 1; i++) {
          const d = distanceToSegment(screen, pts[i], pts[i + 1]);
          if (d < best) {
            best = d;
            index = i;
          }
        }
      }
    }
    const before = hoverSeg;
    hoverSeg = index >= 0 ? { index, screen } : null;
    if (before || hoverSeg) ctx.overlay.invalidate('handles');
  }

  function drawSegmentLength(g, route) {
    const a = route.points[hoverSeg.index];
    const b = route.points[hoverSeg.index + 1];
    if (!a || !b) return;
    const page = ctx.store.activePage();
    const label = drawLabel(g, [`${lengthWords(page, route, distance(a, b))} of ${lengthWords(page, route, routeLengthPt(route))}`]);
    // Beside the pointer, flipped to the left or below when it would leave the stage.
    const { x, y } = hoverSeg.screen;
    const right = x + label.width / 2 + 14;
    const cx = right + label.width / 2 > ctx.viewport.stageWidth ? x - label.width / 2 - 14 : right;
    const cy = y - 18 - label.height / 2 < 0 ? y + 22 + label.height / 2 : y - 18;
    label.moveTo(Math.max(label.width / 2 + 2, cx), cy);
  }

  function hint() {
    const sel = ctx.store.selection;
    const joinedHere = (gesture) => movingRoutes(gesture, false).length > 1;
    let text = sel?.type === 'measure' ? HINTS.measure : sel?.type === 'marker' ? HINTS.marker : sel?.type === 'route' ? HINTS.route : HINTS.none;
    if (sel?.type === 'point') text = HINTS.point + (joinedHere({ kind: 'corner', routeId: sel.routeId, pointId: sel.id }) ? HINTS.joinedPoint : '');
    if (press?.dragging) text = HINTS.drag + ((press.kind === 'corner' || press.kind === 'mid') && joinedHere(press) ? HINTS.joinedDrag : '');
    ctx.status.hint(text);
  }

  /** Changes one route of the active page as a single undo step. */
  function editRoute(label, routeId, fn) {
    const { store } = ctx;
    return store.commit(store.activeDocId, label, (doc) => {
      const routes = doc.pages[store.activePageIndex].routes;
      const i = routes.findIndex((r) => r.id === routeId);
      if (i >= 0) routes[i] = fn(routes[i]);
    });
  }

  function deleteCorner(routeId, pointId) {
    const route = page().routes.find((r) => r.id === routeId);
    if (!route) return;
    if (route.points.length <= 2) {
      ctx.toast.info('A route needs at least two points. To remove it, select the route and press Delete.');
      return;
    }
    const before = activeMarkers(route).length;
    editRoute('Delete corner', routeId, (r) => removePoint(r, pointId));
    const lost = before - (page().routes.find((r) => r.id === routeId)?.markers.filter(isActiveMarker).length ?? before);
    if (lost > 0) ctx.toast.info(`${lost === 1 ? 'A fitting was' : `${lost} fittings were`} removed with that end of the route.`);
    ctx.store.setSelection({ type: 'route', id: routeId });
  }

  function deleteRoute(routeId) {
    removeRoute(ctx, routeId);
  }

  function deleteMeasure(measureId) {
    const { store } = ctx;
    store.commit(store.activeDocId, 'Delete measurement', (doc) => {
      const p = doc.pages[store.activePageIndex];
      p.measures = p.measures.filter((m) => m.id !== measureId);
    });
  }

  function endOf(route, pointId) {
    if (route.points[0].id === pointId) return 'start';
    if (route.points.at(-1).id === pointId) return 'end';
    return null;
  }

  // ---------------------------------------------------------------- dragging

  function dragTarget(e) {
    const route = page().routes.find((r) => r.id === press.routeId);
    const pts = route.points;
    const i = press.index;
    // Shift locks relative to the neighbouring corner, the one before when there is one.
    let from;
    let prev;
    if (press.kind === 'corner') {
      from = pts[i - 1] ?? pts[i + 1];
      prev = i - 1 >= 0 ? pts[i - 2] ?? null : pts[i + 2] ?? null;
    } else {
      from = pts[i];
      prev = pts[i - 1] ?? null;
    }
    const radiusPt = SNAP_RADIUS_PX / ctx.viewport.scale;
    return constrain({
      from, prev, cursor: ctx.viewport.toPage(e.screen), hit: e.snap, shift: e.shift,
      query: (pt) => ctx.snap.query(pt, radiusPt, { enabled: true, ...snapOptions(e.original) }), radiusPt,
      corners: (pt) => ctx.snap.routeCorners(pt, radiusPt, { enabled: true, ...snapOptions(e.original) }),
    });
  }

  /**
   * The routes as they are with the dragged corner, or the one pulled out of a + handle, at `target`: the dragged route first, then those
   * joined at the corner and the branches on every pipe that moves. `alone` (Ctrl or Cmd) leaves the other routes where they are.
   */
  function routesMovedTo(on, { kind, routeId, pointId, index, newId }, target, alone) {
    if (kind === 'mid') {
      const inserted = [insertPoint(on.routes.find((r) => r.id === routeId), index, target, newId)];
      return alone ? inserted : carryBranches(on, inserted);
    }
    const joined = joinedPoints(on, routeId, pointId);
    const refs = [{ routeId, pointId }, ...(alone ? joined.filter((j) => j.routeId === routeId) : joined)];
    const moved = movePoints(on, refs, target);
    return alone ? moved : carryBranches(on, moved, refs);
  }

  /** The ids of the routes that a drag of this corner or + handle moves, wherever it goes: found by moving it a little in two directions,
   *  as a new corner that stays on its own line moves nothing. */
  function movingRoutes(gesture, alone) {
    const route = page()?.routes.find((r) => r.id === gesture.routeId); // the file can be closed during a drag
    const at = gesture.kind === 'mid' ? route?.points[gesture.index] : route?.points.find((p) => p.id === gesture.pointId);
    if (!at) return [gesture.routeId];
    return [...new Set([[7, 11], [11, -7]].flatMap(([dx, dy]) => routesMovedTo(page(), gesture, { x: at.x + dx, y: at.y + dy }, alone).map((r) => r.id)))];
  }

  /** While a corner is dragged (or a new one pulled out of a + handle) it snaps to other routes on the page, never to one that is moving. */
  function snapOptions(ev) {
    if (press?.kind !== 'corner' && press?.kind !== 'mid') return {};
    return { routes: { ignoreRoutes: movingRoutes(press, ev?.ctrlKey || ev?.metaKey) } };
  }

  /** Moves the end of a measurement to the pointer. Returns false (and ends the drag) when the measurement has gone. */
  function updateMeasureDrag(e) {
    const measure = page()?.measures.find((m) => m.id === press.measureId);
    if (!measure) {
      endPress();
      return false;
    }
    const radiusPt = SNAP_RADIUS_PX / ctx.viewport.scale;
    const target = constrain({
      from: measure[press.end === 'a' ? 'b' : 'a'], prev: null, cursor: ctx.viewport.toPage(e.screen), hit: e.snap, shift: e.shift,
      query: (pt) => ctx.snap.query(pt, radiusPt, { enabled: true }), radiusPt,
    });
    press.target = target;
    press.measure = { ...measure, [press.end]: { x: target.x, y: target.y } };
    ctx.measuresLayer.setPreview(press.measure);
    ctx.overlay.invalidate('handles');
    return true;
  }

  /** Moves the preview to the pointer. Returns false (and ends the drag) when the route has gone. */
  function updateDrag(e) {
    if (press.kind === 'measure-end') return updateMeasureDrag(e);
    const route = page()?.routes.find((r) => r.id === press.routeId);
    if (!route || (press.kind === 'corner' && !route.points.some((p) => p.id === press.pointId))
      || (press.kind === 'marker' && !route.markers.some((m) => m.id === press.markerId))) {
      endPress();
      return false;
    }
    if (press.kind === 'marker') {
      press.target = placementAt(route, ctx.viewport.toPage(e.screen), { cornerRadiusPt: CORNER_SNAP_PX / ctx.viewport.scale });
      ctx.fittingsLayer.setMarkerPreview({ markerId: press.markerId, pointId: press.target.pointId, t: press.target.t });
      return true;
    }
    const target = dragTarget(e);
    press.target = target;
    press.last = e;
    press.alone = e.ctrl;
    press.routes = routesMovedTo(page(), press, target, press.alone);
    ctx.routesLayer.setPreview(press.routes);
    ctx.fittingsLayer.setRoutesPreview(press.routes);
    ctx.overlay.invalidate('handles');
    return true;
  }

  /** Ctrl or Cmd pressed or let go during a drag shows its effect at once, without waiting for the pointer to move. */
  function onModifier(ev) {
    if ((ev.key !== 'Control' && ev.key !== 'Meta') || !press?.dragging || (press.kind !== 'corner' && press.kind !== 'mid') || !press.last) return;
    const { last } = press;
    const radiusPt = SNAP_RADIUS_PX / ctx.viewport.scale;
    const snap = ctx.snap.query(last.page, radiusPt, { enabled: !last.alt, ...snapOptions(ev) });
    updateDrag({ ...last, snap, ctrl: ev.ctrlKey || ev.metaKey, original: ev });
  }

  function endPress() {
    press = null;
    ctx.routesLayer.setPreview(null);
    ctx.routesLayer.setDimmed(false);
    ctx.measuresLayer.setPreview(null);
    ctx.measuresLayer.setDimmed(false);
    ctx.fittingsLayer.setMarkerPreview(null);
    ctx.fittingsLayer.setRoutesPreview(null);
    ctx.overlay.invalidate('handles');
    ctx.tools.notifyHistory();
    hint();
  }

  // ---------------------------------------------------------------- drawing the handles

  function drawMeasureHandles(g, measure) {
    const m = shownMeasure(measure);
    for (const end of ['a', 'b']) {
      const p = ctx.viewport.toScreen(m[end]);
      const hot = (hoverHandle?.kind === 'measure-end' && hoverHandle.end === end) || (press?.kind === 'measure-end' && press.end === end);
      const r = hot ? 7 : 6;
      svg('rect', { x: p.x - r, y: p.y - r, width: r * 2, height: r * 2, rx: 2, fill: hot ? MEASURE_COLOR : '#ffffff', stroke: MEASURE_COLOR, 'stroke-width': 1.8 }, g);
    }
    if (press?.dragging && press.target?.snapped) {
      const p = ctx.viewport.toScreen(press.target);
      svg('rect', { x: p.x - 8, y: p.y - 8, width: 16, height: 16, fill: 'none', stroke: '#ffffff', 'stroke-width': 4 }, g);
      svg('rect', { x: p.x - 8, y: p.y - 8, width: 16, height: 16, fill: 'none', stroke: '#111827', 'stroke-width': 1.6 }, g);
    }
  }

  function draw(g) {
    const measure = selectedMeasure();
    if (measure) {
      drawMeasureHandles(g, measure);
      return;
    }
    const route = selectedRoute();
    if (!route) return;
    const sel = ctx.store.selection;
    const { corners, mids } = handlesOf(shown(route));
    const color = route.color;
    if (hoverSeg && !press) drawSegmentLength(g, route);
    const hovered = (kind, key) => hoverHandle && hoverHandle.kind === kind && (kind === 'corner' ? hoverHandle.pointId === key : hoverHandle.index === key);
    // A fitting in the middle of a segment covers the + handle there and wins the click, so the handle is left out.
    const spots = (fittingsShown(route, ctx.viewport) ? activeMarkers(route) : []).map((m) => markerPosition(route, m)).filter(Boolean).map((p) => ctx.viewport.toScreen(p));
    for (const m of mids) {
      if (spots.some((s) => distance(s, m.pt) <= MARKER_HIT_PX)) continue;
      const hot = hovered('mid', m.index) || (press?.kind === 'mid' && press.index === m.index);
      svg('circle', { cx: m.pt.x, cy: m.pt.y, r: hot ? 6 : 4.5, fill: hot ? color : '#ffffff', 'fill-opacity': hot ? 1 : 0.85, stroke: '#1b1f24', 'stroke-width': 1.2 }, g);
      if (!hot) {
        svg('path', { d: `M${m.pt.x - 2.5} ${m.pt.y}h5M${m.pt.x} ${m.pt.y - 2.5}v5`, stroke: '#1b1f24', 'stroke-width': 1.2, fill: 'none' }, g);
      }
    }
    corners.forEach((c, i) => {
      const isEnd = i === 0 || i === corners.length - 1;
      const picked = sel?.type === 'point' && sel.id === c.id;
      const hot = hovered('corner', c.id) || (press?.kind === 'corner' && press.pointId === c.id);
      const attrs = { fill: picked || hot ? color : '#ffffff', stroke: '#1b1f24', 'stroke-width': picked ? 2.4 : 1.6 };
      if (isEnd) {
        const r = picked || hot ? 7 : 6;
        svg('rect', { x: c.pt.x - r, y: c.pt.y - r, width: r * 2, height: r * 2, rx: 2, ...attrs }, g);
      } else {
        svg('circle', { cx: c.pt.x, cy: c.pt.y, r: picked || hot ? 6.5 : 5.5, ...attrs }, g);
      }
    });
    if (press?.dragging && press.target?.snapped) {
      const p = ctx.viewport.toScreen(press.target);
      svg('rect', { x: p.x - 8, y: p.y - 8, width: 16, height: 16, fill: 'none', stroke: '#ffffff', 'stroke-width': 4 }, g);
      svg('rect', { x: p.x - 8, y: p.y - 8, width: 16, height: 16, fill: 'none', stroke: '#111827', 'stroke-width': 1.6 }, g);
      drawJoinHint(g, p, press.target.joins, ctx.viewport);
    }
  }

  // ---------------------------------------------------------------- tool interface

  return {
    id: 'select',
    cursor: 'default',
    snaps: true,
    snapOptions,

    activate(context) {
      ctx = context;
      stageEl = ctx.overlay.root.parentElement;
      stageEl.style.cursor = 'default';
      ctx.overlay.addLayer('handles', draw, { z: 20 });
      const leave = () => {
        if (!press) setHover(null);
      };
      stageEl.addEventListener('pointerleave', leave);
      cleanups.push(() => stageEl.removeEventListener('pointerleave', leave));
      for (const type of ['keydown', 'keyup']) {
        window.addEventListener(type, onModifier);
        cleanups.push(() => window.removeEventListener(type, onModifier));
      }
      cleanups.push(ctx.store.on('selection', hint));
      cleanups.push(ctx.store.on('active', () => {
        press = null;
        ctx.routesLayer.setPreview(null);
        ctx.routesLayer.setDimmed(false);
        ctx.measuresLayer.setPreview(null);
        ctx.measuresLayer.setDimmed(false);
        ctx.fittingsLayer.setMarkerPreview(null);
        ctx.fittingsLayer.setRoutesPreview(null);
        setHover(null);
      }));
      hint();
    },

    deactivate() {
      press = null;
      hoverHandle = null;
      ctx.routesLayer.setPreview(null);
      ctx.routesLayer.setHover(null);
      ctx.routesLayer.setDimmed(false);
      ctx.measuresLayer.setHover(null);
      ctx.measuresLayer.setPreview(null);
      ctx.measuresLayer.setDimmed(false);
      ctx.fittingsLayer.setHoverMarker(null);
      ctx.fittingsLayer.setMarkerPreview(null);
      ctx.fittingsLayer.setRoutesPreview(null);
      for (const fn of cleanups) fn();
      cleanups = [];
      ctx.overlay.removeLayer('handles');
      stageEl.style.cursor = '';
      ctx.status.hint('');
    },

    pointerDown(e) {
      if (e.button !== 0) return;
      const { store } = ctx;
      const hit = hitTest(e.screen);
      if (!hit) {
        store.setSelection(null);
        return;
      }
      if (hit.kind === 'route') {
        store.setSelection({ type: 'route', id: hit.routeId });
        setHover(hit);
        return;
      }
      if (hit.kind === 'measure') {
        store.setSelection({ type: 'measure', id: hit.measureId });
        setHover(hit);
        return;
      }
      if (hit.kind === 'corner' && e.alt) {
        deleteCorner(hit.routeId, hit.pointId);
        return;
      }
      press = { ...hit, start: e.screen, dragging: false, newId: createId('p'), routes: null, target: null };
      ctx.tools.notifyHistory();
    },

    pointerMove(e) {
      if (!press) {
        const hit = hitTest(e.screen);
        setHover(hit);
        updateSegment(hit, e.screen);
        return;
      }
      if (!press.dragging && distance(press.start, e.screen) < DRAG_START_PX) return;
      if (!press.dragging) {
        press.dragging = true;
        if (press.kind === 'measure-end') ctx.measuresLayer.setDimmed(true);
        else if (press.kind !== 'marker') ctx.routesLayer.setDimmed(true);
        hint();
      }
      updateDrag(e);
    },

    pointerUp(e) {
      if (!press) return;
      const done = press;
      const { store } = ctx;
      if (done.dragging && !updateDrag(e)) return;
      endPress();
      if (!done.dragging) {
        if (done.kind === 'measure-end') store.setSelection({ type: 'measure', id: done.measureId });
        else if (done.kind === 'corner') store.setSelection({ type: 'point', id: done.pointId, routeId: done.routeId });
        else if (done.kind === 'marker') store.setSelection({ type: 'marker', id: done.markerId, routeId: done.routeId });
        return;
      }
      if (done.kind === 'measure-end') {
        const end = done.end;
        const target = { x: done.target.x, y: done.target.y };
        const other = page().measures.find((x) => x.id === done.measureId)[end === 'a' ? 'b' : 'a'];
        if (distance(target, other) * ctx.viewport.scale < 1) {
          ctx.toast.info('A measurement needs two different points.');
          return;
        }
        store.commit(store.activeDocId, 'Move measurement end', (doc) => {
          const m = doc.pages[store.activePageIndex].measures.find((x) => x.id === done.measureId);
          if (m) m[end] = target;
        });
        store.setSelection({ type: 'measure', id: done.measureId });
        setHover(hitTest(e.screen));
        return;
      }
      if (done.kind === 'marker') {
        const kind = page().routes.find((r) => r.id === done.routeId).markers.find((m) => m.id === done.markerId).kind;
        const place = done.target;
        editRoute(`Move ${kind}`, done.routeId, (r) => moveMarker(r, done.markerId, place));
        store.setSelection({ type: 'marker', id: done.markerId, routeId: done.routeId });
        setHover(hitTest(e.screen));
        return;
      }
      const target = { x: done.target.x, y: done.target.y };
      const before = page();
      store.commit(store.activeDocId, done.kind === 'corner' ? 'Move corner' : 'Insert corner', (doc) => {
        const draft = doc.pages[store.activePageIndex];
        for (const moved of routesMovedTo(draft, done, target, done.alone)) draft.routes[draft.routes.findIndex((r) => r.id === moved.id)] = moved;
      });
      store.setSelection({ type: 'point', id: done.kind === 'corner' ? done.pointId : done.newId, routeId: done.routeId });
      if (!announceJunction(ctx, before, done.routeId) && done.kind === 'corner') {
        const pts = page().routes.find((r) => r.id === done.routeId)?.points ?? [];
        const at = pts.findIndex((p) => p.id === done.pointId);
        if (at === 0 || at === pts.length - 1) reportNearMiss(ctx, done.routeId, [at === 0 ? 'start' : 'end']);
      }
      hint(); // the same point stays selected, but what is joined to it may have changed
      setHover(hitTest(e.screen));
    },

    // While a handle is held, undo and redo wait: they must not change the route under the pointer.
    ownsHistory: () => !!press,

    pointerCancel() {
      if (press) endPress();
    },

    doubleClick(e) {
      const hit = hitTest(e.screen);
      if (!hit || hit.kind !== 'corner' || !ctx.tools.has('trace')) return;
      const route = page().routes.find((r) => r.id === hit.routeId);
      const side = route && endOf(route, hit.pointId);
      if (!side) return;
      ctx.tools.use('trace');
      ctx.tools.active.continueRoute(route.id, side);
    },

    key(e) {
      const sel = ctx.store.selection;
      if (e.key === 'Escape') {
        if (press) {
          endPress();
          return true;
        }
        if (sel?.type === 'point' || sel?.type === 'marker') ctx.store.setSelection({ type: 'route', id: sel.routeId });
        else if (sel) ctx.store.setSelection(null);
        else return false;
        return true;
      }
      if (e.key !== 'Delete' && e.key !== 'Backspace') return false;
      if (press || !sel) return false;
      if (sel.type === 'measure') deleteMeasure(sel.id);
      else if (sel.type === 'point') deleteCorner(sel.routeId, sel.id);
      else if (sel.type === 'marker') {
        const kind = page().routes.find((r) => r.id === sel.routeId)?.markers.find((m) => m.id === sel.id)?.kind ?? 'fitting';
        editRoute(`Remove ${kind}`, sel.routeId, (r) => removeMarker(r, sel.id));
      }
      else if (sel.type === 'route') deleteRoute(sel.id);
      else return false;
      return true;
    },
  };
}
