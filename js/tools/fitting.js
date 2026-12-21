// Fitting tool: click on a route to place a tee there.
//
// A ghost tee follows the pointer to the nearest place on a route (a corner is preferred when close). Where several
// routes are within reach, the selected one is the target, even when another is nearer or on top; with none of them
// selected the nearest wins. The ghost has the colour of the target and names it when more than one route is in reach.
// Click places. Clicking an existing tee removes it: the ghost turns into a red ring first, so it is clear what a click
// will do, and a toast with Undo follows. A tee that is counted automatically (another route starts on this one) cannot
// be placed twice, moved or removed: a click says why it is there. The same goes for the end of a route that is at
// such a junction: the passing route has the tee, so a click on that end says so and places nothing. With a tee selected in this tool or in the select tool,
// Delete removes it too. Clicking away from every route only shows a hint. Placing a tee does not change the selection,
// unless nothing was selected. Right-click on a corner offers what its elbow counts as (ui/elbow-menu.js).

import { distance } from '../core/geometry.js';
import { elbowState, addMarker, placementAt, removeMarker } from '../core/fittings.js';
import { junctionTeeAtEnd, routeFittings, teeKindAt } from '../core/junctions.js';
import { autoTeeNote } from '../core/junction-words.js';
import { markerPosition } from '../core/route-edit.js';
import { activeMarkers } from '../core/valves.js';
import { drawLabel } from '../view/routes-layer.js';
import { drawTeeSymbol, fittingsShown } from '../view/fittings-layer.js';
import { svg } from '../view/overlay.js';
import { teePlacedNote, teeRemovedNote } from '../core/elbow-words.js';
import { toastWithUndo } from '../ui/undo-toast.js';
import { commitRoute } from './route-commit.js';

const ROUTE_HIT_PX = 14; // how near a route the pointer must be to place on it
const CORNER_SNAP_PX = 9; // a corner this near wins over the nearest point on a segment
const APART_PX = 3; // nearer than this to a tee, zooming in cannot separate the pointer from it
const TEE_ZONE_PX = 14; // a click this near a tee's symbol means that tee
const DOUBLE_CLICK_MS = 500; // a second press at the same place, this soon, is the other half of a double-click
const DOUBLE_CLICK_PX = 4;

const ZOOM_IN = 'Zoom in to place another tee here.';
const HINT = 'Click a route to place a tee. Click a tee to remove it. Esc leaves the tool.';

export function createFittingTool() {
  let ctx = null;
  let stageEl = null;
  /** What is under the pointer: { type: 'place'|'marker'|'auto'|'small'|'none', route?, place?, marker?, tee?, inReach? }. */
  let hover = { type: 'none' };
  let pointer = null;
  let awayHint = false;
  /** The last accepted press, to ignore the second press of a double-click. */
  let lastPress = null;
  let cleanups = [];

  const page = () => ctx.store.activePage();
  const selectedRouteId = () => {
    const sel = ctx.store.selection;
    return sel && sel.type !== 'measure' ? (sel.type === 'route' ? sel.id : sel.routeId) : null;
  };

  /** What a click at this screen point would do. The selected route wins when it is within reach. */
  function pick(screen) {
    const current = page();
    if (!current) return { type: 'none' };
    const { viewport } = ctx;
    const pt = viewport.toPage(screen);
    const cornerRadiusPt = CORNER_SNAP_PX / viewport.scale;
    const selectedId = selectedRouteId();
    const reach = [];
    current.routes.forEach((route, order) => {
      const place = placementAt(route, pt, { cornerRadiusPt });
      if (!place) return;
      const d = distance(screen, viewport.toScreen(place)) - order * 0.001;
      if (d <= ROUTE_HIT_PX) reach.push({ route, place, d });
    });
    const target = reach.find((r) => r.route.id === selectedId);
    // A tee symbol near the pointer is what a click means, so a second tee is never placed beside it (or on a branch just off
    // its end). With a route selected and the pointer on it, only that route's own tees count, plus an automatic tee that the
    // selected route makes as the branch: a tee on another route never takes the click. Without that, any route's tee within
    // the zone does. Zooming in moves the symbols apart.
    let nearTee = null;
    const counts = (route, tee) => !target || route === target.route || (tee.auto && tee.branches.some((br) => br.routeId === target.route.id));
    for (const route of current.routes) {
      if (!fittingsShown(route, viewport)) continue; // hidden fittings take no clicks
      for (const tee of routeFittings(current, route).tees) {
        const d = distance(screen, viewport.toScreen(tee));
        if (d > TEE_ZONE_PX || (nearTee && d >= nearTee.d) || !counts(route, tee)) continue;
        const marker = tee.auto ? null : activeMarkers(route).find((m) => m.id === tee.markerId);
        if (tee.auto) nearTee = { d, type: 'auto', route, tee };
        else if (marker) nearTee = { d, type: 'marker', route, marker };
      }
    }
    // Zooming in only helps when the pointer is some way from the tee: on it, or on a branch's own end, nothing separates them.
    if (nearTee) return { ...nearTee, apart: nearTee.d >= APART_PX, inReach: reach.length };
    // A tee on a route's own end that is a junction is counted by the passing route: a click there says so instead.
    const placeOn = (route, place) => {
      const joined = junctionTeeAtEnd(current, route, place);
      if (joined) return { type: 'auto', route: joined.route, tee: joined.tee, inReach: reach.length };
      return { type: fittingsShown(route, viewport) ? 'place' : 'small', route, place, inReach: reach.length };
    };
    if (target) return placeOn(target.route, target.place);
    if (!reach.length) return { type: 'none' };
    const nearest = reach.reduce((a, b) => (b.d < a.d ? b : a));
    return placeOn(nearest.route, nearest.place);
  }

  function hintText() {
    const more = hover.apart ? ` ${ZOOM_IN}` : '';
    if (hover.type === 'marker') return `Click to remove this tee.${more}`;
    if (hover.type === 'auto') return `${autoTeeNote(hover.tee)}${more}`;
    if (hover.type === 'small') return 'Zoom in to place tees here.';
    return HINT;
  }

  function setHover(next) {
    hover = next;
    ctx.routesLayer.setHover(next.route ? next.route.id : null);
    ctx.fittingsLayer.setHoverMarker(next.type === 'marker' ? next.marker.id : null);
    stageEl.style.cursor = next.type === 'place' ? 'crosshair' : next.type === 'none' ? 'default' : next.type === 'small' || next.type === 'auto' ? 'not-allowed' : 'pointer';
    if (awayHint && next.type !== 'none') awayHint = false;
    if (!awayHint) ctx.status.hint(hintText());
    ctx.overlay.invalidate('fitting');
  }

  const refresh = () => setHover(pointer ? pick(pointer) : { type: 'none' });

  function draw(g) {
    const { viewport } = ctx;
    if (hover.type === 'place') {
      const s = viewport.toScreen(hover.place);
      const i = hover.route.points.findIndex((p) => p.id === hover.place.pointId);
      const a = viewport.toScreen(hover.route.points[i]);
      const b = viewport.toScreen(hover.route.points[i + 1]);
      const angle = (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI;
      drawTeeSymbol(g, hover.route.color, teeKindAt(hover.route, hover.place), { ...s, angle, state: 'ghost' });
      svg('circle', { cx: s.x, cy: s.y, r: 15, fill: 'none', stroke: hover.route.color, 'stroke-width': 1.4, 'stroke-dasharray': '3 3' }, g);
      if (hover.inReach > 1) {
        const label = drawLabel(g, [hover.route.name], { color: hover.route.color });
        const right = s.x + 22 + label.width / 2;
        label.moveTo(right + label.width / 2 > viewport.stageWidth - 4 ? s.x - 22 - label.width / 2 : right, Math.max(label.height / 2 + 2, s.y - 20));
      }
    } else if (hover.type === 'auto') {
      const s = viewport.toScreen(hover.tee);
      svg('circle', { cx: s.x, cy: s.y, r: 16, fill: 'none', stroke: '#667085', 'stroke-width': 2, 'stroke-dasharray': '3 3' }, g);
    } else if (hover.type === 'marker') {
      const s = viewport.toScreen(markerPosition(hover.route, hover.marker));
      svg('circle', { cx: s.x, cy: s.y, r: 16, fill: 'none', stroke: '#b42318', 'stroke-width': 2.2 }, g);
      svg('path', { d: `M${s.x - 4.5} ${s.y - 4.5}l9 9M${s.x + 4.5} ${s.y - 4.5}l-9 9`, stroke: '#b42318', 'stroke-width': 2, 'stroke-linecap': 'round' }, g);
    }
  }

  /** What the corner under a marker counts as ('none' when the marker is not on a corner). */
  function kindUnder(route, marker) {
    const k = route.points.findIndex((p) => p.id === marker.pointId);
    const id = marker.t >= 1 - 1e-6 ? route.points[k + 1]?.id : marker.t <= 1e-6 ? marker.pointId : null;
    return (id && elbowState(route, id, page())?.kind) || 'none';
  }

  function removeFitting(route, marker) {
    const was = kindUnder(route, marker);
    commitRoute(ctx.store, 'Remove tee', route.id, (r) => removeMarker(r, marker.id));
    const after = ctx.store.activePage()?.routes.find((r) => r.id === route.id);
    // Only when the elbow was not counted before: a corner the user set to 90 was counted all along.
    const now = after ? kindUnder(after, marker) : 'none';
    const note = now !== was ? teeRemovedNote(now) : null;
    toastWithUndo(ctx, note ?? 'Tee removed', { timeout: note ? 6000 : 4000 });
  }

  return {
    id: 'fitting',
    cursor: 'crosshair',
    snaps: false,

    activate(context) {
      ctx = context;
      stageEl = ctx.overlay.root.parentElement;
      ctx.overlay.addLayer('fitting', draw, { z: 22 });
      const leave = () => {
        pointer = null;
        refresh();
      };
      stageEl.addEventListener('pointerleave', leave);
      cleanups.push(() => stageEl.removeEventListener('pointerleave', leave));
      cleanups.push(ctx.store.on('page', refresh));
      cleanups.push(ctx.store.on('selection', refresh)); // the target of a click follows the selected route
      cleanups.push(ctx.viewport.on('change', refresh)); // what is under a still pointer changes when the view does
      cleanups.push(ctx.store.on('active', () => {
        pointer = null;
        refresh();
      }));
      awayHint = false;
      lastPress = null;
      refresh();
      ctx.status.hint(hintText());
    },

    deactivate() {
      for (const fn of cleanups) fn();
      cleanups = [];
      ctx.routesLayer.setHover(null);
      ctx.fittingsLayer.setHoverMarker(null);
      ctx.overlay.removeLayer('fitting');
      hover = { type: 'none' };
      pointer = null;
      stageEl.style.cursor = '';
      ctx.status.hint('');
    },

    pointerMove(e) {
      pointer = e.screen;
      setHover(pick(e.screen));
    },

    pointerDown(e) {
      if (e.button !== 0) return;
      pointer = e.screen;
      const now = e.original.timeStamp;
      if (lastPress && now - lastPress.time < DOUBLE_CLICK_MS && distance(e.screen, lastPress.screen) < DOUBLE_CLICK_PX) return;
      lastPress = { screen: e.screen, time: now };
      const hit = pick(e.screen);
      const { store } = ctx;
      if (hit.type === 'small') return; // the hint is already showing
      if (hit.type === 'none') {
        awayHint = true;
        const any = page()?.routes.length;
        ctx.status.hint(any ? 'No route here. Click on a route to place a tee.' : 'There is no route on this page yet. Press T to trace one.');
        setHover(hit);
        return;
      }
      if (hit.type === 'auto') {
        ctx.toast.info(autoTeeNote(hit.tee));
        return;
      }
      if (hit.type === 'marker') {
        removeFitting(hit.route, hit.marker);
        refresh();
        return;
      }
      const before = kindUnder(hit.route, { ...hit.place });
      commitRoute(store, 'Place tee', hit.route.id, (r) => addMarker(r, 'tee', hit.place));
      const note = teePlacedNote(before);
      if (note && kindUnder(store.activePage().routes.find((r) => r.id === hit.route.id), hit.place) === 'none') toastWithUndo(ctx, note, { timeout: 6000 });
      if (!store.selection) store.setSelection({ type: 'route', id: hit.route.id });
      refresh();
    },

    key(e) {
      if (e.ctrlKey || e.metaKey || e.altKey) return false;
      if (e.key === 'Escape') {
        ctx.tools.use('select');
        return true;
      }
      const sel = ctx.store.selection;
      if ((e.key === 'Delete' || e.key === 'Backspace') && sel?.type === 'marker') {
        const route = page()?.routes.find((r) => r.id === sel.routeId);
        const marker = route?.markers.find((m) => m.id === sel.id);
        if (!marker) return false;
        removeFitting(route, marker);
        return true;
      }
      return false;
    },
  };
}
