// Fitting tool: two clicks place a tee: the first on a route pins it there, the second says which way its third opening points.
//
// A ghost tee follows the pointer to the nearest place on a route (a corner is preferred when close). Where several
// routes are within reach, the selected one is the target, even when another is nearer or on top; with none of them
// selected the nearest wins. The ghost has the colour of the target and names it when more than one route is in reach.
// The first click pins a ghost tee and commits nothing. While it is pinned the pointer chooses the direction live: on a straight
// stretch the side of the pipe the pointer is on (the branch leaves left or right), on a corner the nearer of the two ways
// the third opening can go (ahead: it continues the incoming leg, the route leaves through the branch; behind: it continues
// the outgoing leg backwards, the route comes in through the branch). The ghost is drawn in its final direction with a dashed
// stub along the third opening. The second click anywhere places the tee as one undo step. Esc cancels the pin (a second Esc
// leaves the tool); so does a change of page, file or tool, or the route going away. Clicking an existing tee removes it: the ghost turns into a red ring first, so it is clear what a click
// will do, and a toast with Undo follows. A tee that is counted automatically (another route starts on this one) cannot
// be placed twice, moved or removed: a click says why it is there. The same goes for the end of a route that is at
// such a junction: the passing route has the tee, so a click on that end says so and places nothing. With a tee selected in this tool or in the select tool,
// Delete removes it too. Clicking away from every route only shows a hint. Placing a tee does not change the selection,
// unless nothing was selected. Right-click on a corner offers what its elbow counts as (ui/elbow-menu.js).

import { distance } from '../core/geometry.js';
import { elbowState, addMarker, placementAt, removeMarker } from '../core/fittings.js';
import { junctionTeeAtEnd, routeFittings, teeShapeAt } from '../core/junctions.js';
import { branchFor, branchToward, teeFrame } from '../core/tee-branch.js';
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
const AIM_MIN_PX = 6; // the pointer this near a pinned tee keeps the last choice of direction
const STUB_PX = 30; // the dashed stub that shows where the third opening points

const ZOOM_IN = 'Zoom in to place another tee here.';
const HINT = 'Click a route to place a tee, then click where its branch points. Click a tee to remove it. Esc leaves the tool.';
const PINNED_HINTS = { straight: 'Click on the side the branch leaves. Esc cancels.', branch: 'Click where the third opening points. Esc cancels.' };

export function createFittingTool() {
  let ctx = null;
  let stageEl = null;
  /** What is under the pointer: { type: 'place'|'marker'|'auto'|'small'|'none', route?, place?, marker?, tee?, inReach? }. */
  let hover = { type: 'none' };
  let pointer = null;
  let awayHint = false;
  /** The tee pinned by the first click: { routeId, place, route, shape, branch }, or null. `shape` is `teeShapeAt` for the place. */
  let pin = null;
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

  /** Brings a pinned tee up to date with the page: false (and the pin is dropped) when its route or place is gone. */
  function syncPin() {
    if (!pin) return false;
    const route = page()?.routes.find((r) => r.id === pin.routeId);
    const i = route ? route.points.findIndex((p) => p.id === pin.place.pointId) : -1;
    if (i < 0 || i >= route.points.length - 1) {
      pin = null;
      return false;
    }
    const at = markerPosition(route, pin.place); // the route may have moved under the pin (an undo, say)
    if (!at) {
      pin = null;
      return false;
    }
    pin.place.x = at.x;
    pin.place.y = at.y;
    pin.route = route;
    pin.shape = teeShapeAt(route, pin.place);
    pin.branch = branchFor(pin.shape.kind, pin.branch) ?? (pin.shape.kind === 'straight' ? 'right' : 'ahead');
    return true;
  }

  /** Chooses the direction from where the pointer is, unless it is too near the pinned tee to tell. */
  function aim(screen) {
    const s = ctx.viewport.toScreen(pin.place);
    if (Math.hypot(screen.x - s.x, screen.y - s.y) < AIM_MIN_PX) return;
    const angle = (Math.atan2(screen.y - s.y, screen.x - s.x) * 180) / Math.PI;
    pin.branch = branchToward(pin.route, pin.shape, pin.shape.byPoint, angle) ?? pin.branch;
  }

  function hintText() {
    if (pin) return PINNED_HINTS[pin.shape.kind];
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
    stageEl.style.cursor = next.type === 'place' || next.type === 'pinned' ? 'crosshair' : next.type === 'none' ? 'default' : next.type === 'small' || next.type === 'auto' ? 'not-allowed' : 'pointer';
    if (awayHint && next.type !== 'none') awayHint = false;
    if (!awayHint) ctx.status.hint(hintText());
    ctx.overlay.invalidate('fitting');
  }

  const refresh = () => {
    if (syncPin()) {
      if (pointer) aim(pointer); // a view or shape change under a still pointer can change which way it points
      setHover({ type: 'pinned', route: pin.route });
    } else setHover(pointer ? pick(pointer) : { type: 'none' });
  };

  function draw(g) {
    const { viewport } = ctx;
    if (hover.type === 'pinned') {
      const s = viewport.toScreen(pin.place);
      const { route, shape, branch } = pin;
      const frame = teeFrame(route, shape, shape.byPoint, branch);
      const to = { x: s.x + Math.cos((frame.third * Math.PI) / 180) * STUB_PX, y: s.y + Math.sin((frame.third * Math.PI) / 180) * STUB_PX };
      svg('line', { class: 'tee-stub', x1: s.x, y1: s.y, x2: to.x, y2: to.y, stroke: route.color, 'stroke-width': 2.4, 'stroke-dasharray': '5 4', 'stroke-linecap': 'round' }, g);
      drawTeeSymbol(g, route.color, shape.kind, { ...s, stem: frame.stem, state: 'ghost' });
    } else if (hover.type === 'place') {
      const s = viewport.toScreen(hover.place);
      const i = hover.route.points.findIndex((p) => p.id === hover.place.pointId);
      const a = viewport.toScreen(hover.route.points[i]);
      const b = viewport.toScreen(hover.route.points[i + 1]);
      const angle = (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI;
      drawTeeSymbol(g, hover.route.color, teeShapeAt(hover.route, hover.place).kind, { ...s, angle, state: 'ghost' });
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

  /** The second click: places the pinned tee with the chosen direction as one undo step. */
  function placeTee({ route, place, branch }) {
    const { store } = ctx;
    pin = null;
    const before = kindUnder(route, place);
    commitRoute(store, 'Place tee', route.id, (r) => addMarker(r, 'tee', place, undefined, branch));
    const note = teePlacedNote(before);
    if (note && kindUnder(store.activePage().routes.find((r) => r.id === route.id), place) === 'none') toastWithUndo(ctx, note, { timeout: 6000 });
    if (!store.selection) store.setSelection({ type: 'route', id: route.id });
    refresh();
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
        pin = null;
        pointer = null;
        refresh();
      }));
      awayHint = false;
      lastPress = null;
      pin = null;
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
      pin = null;
      pointer = null;
      stageEl.style.cursor = '';
      ctx.status.hint('');
    },

    pointerMove(e) {
      pointer = e.screen;
      if (pin) {
        aim(e.screen);
        setHover({ type: 'pinned', route: pin.route });
        return;
      }
      setHover(pick(e.screen));
    },

    pointerDown(e) {
      if (e.button !== 0) return;
      pointer = e.screen;
      const now = e.original.timeStamp;
      if (lastPress && now - lastPress.time < DOUBLE_CLICK_MS && distance(e.screen, lastPress.screen) < DOUBLE_CLICK_PX) return;
      lastPress = { screen: e.screen, time: now };
      const { store } = ctx;
      if (pin) {
        placeTee(pin);
        return;
      }
      const hit = pick(e.screen);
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
      pin = { routeId: hit.route.id, place: hit.place, route: hit.route, shape: null, branch: null };
      syncPin();
      aim(e.screen);
      refresh();
    },

    key(e) {
      if (e.ctrlKey || e.metaKey || e.altKey) return false;
      if (e.key === 'Escape') {
        if (pin) {
          pin = null;
          refresh();
          return true;
        }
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
