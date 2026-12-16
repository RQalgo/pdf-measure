// Fitting tool: click on a route to place a tee or a valve there.
//
// A ghost of the fitting follows the pointer to the nearest place on a route (a corner is preferred when close).
// Click places it. Clicking an existing fitting removes it: the ghost turns into a red ring first, so it is clear
// what a click will do, and a toast with Undo follows. (Alt+click would be hidden and easy to forget.) With a fitting
// selected in this tool or in the select tool, Delete removes it too. Clicking away from every route only shows a hint.
// Keys 1 and 2, or the switch at the top of the stage, choose tee or valve. Elbow tags of the route under the pointer
// can be clicked to cycle what the elbow counts as; right-click on a corner offers the choices.

import { distance } from '../core/geometry.js';
import { addMarker, elbowState, nextElbowChoice, placementAt, removeMarker, setElbow } from '../core/fittings.js';
import { markerPosition } from '../core/route-edit.js';
import { drawMarkerSymbol, elbowTagSpots, fittingsShown, labelBoxes } from '../view/fittings-layer.js';
import { svg } from '../view/overlay.js';
import { FITTING_KEYS } from '../ui/shortcuts.js';
import { teePlacedNote, teeRemovedNote } from '../core/elbow-words.js';
import { toastWithUndo } from '../ui/undo-toast.js';
import { commitRoute } from './route-commit.js';

const ROUTE_HIT_PX = 14; // how near a route the pointer must be to place on it
const CORNER_SNAP_PX = 9; // a corner this near wins over the nearest point on a segment
const MARKER_HIT_PX = 11;
const TAG_PAD_PX = 2; // a tag is hit on its own shape, a little enlarged
const TAG_YIELD_PX = 3; // a pipe or fitting this close to the pointer wins over a tag under it
const DOUBLE_CLICK_MS = 500; // a second press this soon, at the same place, is the other half of a double-click
const DOUBLE_CLICK_PX = 4;

const KINDS = { tee: { name: 'tee', label: 'Tee', key: FITTING_KEYS.tee }, valve: { name: 'valve', label: 'Valve', key: FITTING_KEYS.valve } };
const ELBOW_NAMES = { auto: 'Automatic', 90: '90°', 45: '45°', none: 'not an elbow' };

const hintFor = (kind) => `Click a route to place a ${kind}. Click a fitting to remove it. 1 Tee, 2 Valve. Esc leaves the tool.`;

export function createFittingTool() {
  let ctx = null;
  let stageEl = null;
  let kind = 'tee';
  /** What is under the pointer: { type: 'place'|'marker'|'tag'|'none', route?, place?, marker?, spot? }. */
  let hover = { type: 'none' };
  let pointer = null;
  let switchEl = null;
  let awayHint = false;
  /** The last accepted press, to ignore the second press of a double-click. */
  let lastPress = null;
  let cleanups = [];

  const page = () => ctx.store.activePage();

  /** Routes whose elbow tags are on show: the selected one and the hovered one. */
  function taggedRoutes() {
    const sel = ctx.store.selection;
    const ids = new Set([sel && sel.type !== 'measure' ? (sel.type === 'route' ? sel.id : sel.routeId) : null, ctx.routesLayer.hoverId]);
    return (page()?.routes ?? []).filter((r) => ids.has(r.id));
  }

  function pick(screen) {
    const current = page();
    if (!current) return { type: 'none' };
    const { viewport } = ctx;
    let near = null; // the nearest fitting, else the nearest place on a route
    for (const route of current.routes) {
      if (!fittingsShown(route, viewport)) continue; // hidden fittings take no clicks
      for (const marker of route.markers) {
        const pos = markerPosition(route, marker);
        const d = pos ? distance(screen, viewport.toScreen(pos)) : Infinity;
        if (d <= MARKER_HIT_PX && (!near || d < near.d)) near = { d, hit: { type: 'marker', route, marker } };
      }
    }
    if (!near) {
      const pt = viewport.toPage(screen);
      current.routes.forEach((route, order) => {
        const place = placementAt(route, pt, { cornerRadiusPt: CORNER_SNAP_PX / viewport.scale });
        if (!place) return;
        const d = distance(screen, viewport.toScreen(place)) - order * 0.001;
        if (d > ROUTE_HIT_PX || (near && d >= near.d)) return;
        near = { d, hit: fittingsShown(route, viewport) ? { type: 'place', route, place } : { type: 'small', route } };
      });
    }
    // An elbow tag wins only under the pointer, and not over a pipe or fitting right at the pointer.
    if (!near || near.d > TAG_YIELD_PX) {
      const avoid = labelBoxes(ctx.overlay.root);
      for (const route of taggedRoutes()) {
        for (const spot of elbowTagSpots(route, viewport, avoid)) {
          if (Math.abs(screen.x - spot.x) <= spot.w / 2 + TAG_PAD_PX && Math.abs(screen.y - spot.y) <= spot.h / 2 + TAG_PAD_PX) return { type: 'tag', route, spot };
        }
      }
    }
    return near ? near.hit : { type: 'none' };
  }

  function hintText() {
    if (hover.type === 'marker') return `Click to remove this ${hover.marker.kind}.`;
    if (hover.type === 'tag') return 'Click to change this elbow. Right-click to choose.';
    if (hover.type === 'small') return 'Zoom in to place fittings here.';
    return hintFor(kind);
  }

  function setHover(next) {
    hover = next;
    ctx.routesLayer.setHover(next.route ? next.route.id : null);
    ctx.fittingsLayer.setHoverMarker(next.type === 'marker' ? next.marker.id : null);
    ctx.fittingsLayer.setHoverTag(next.type === 'tag' ? next.spot.pointId : null);
    stageEl.style.cursor = next.type === 'place' ? 'crosshair' : next.type === 'none' ? 'default' : next.type === 'small' ? 'not-allowed' : 'pointer';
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
      drawMarkerSymbol(g, kind, hover.route.color, { ...s, angle, state: 'ghost' });
      svg('circle', { cx: s.x, cy: s.y, r: 15, fill: 'none', stroke: hover.route.color, 'stroke-width': 1.4, 'stroke-dasharray': '3 3' }, g);
    } else if (hover.type === 'marker') {
      const s = viewport.toScreen(markerPosition(hover.route, hover.marker));
      svg('circle', { cx: s.x, cy: s.y, r: 16, fill: 'none', stroke: '#b42318', 'stroke-width': 2.2 }, g);
      svg('path', { d: `M${s.x - 4.5} ${s.y - 4.5}l9 9M${s.x + 4.5} ${s.y - 4.5}l-9 9`, stroke: '#b42318', 'stroke-width': 2, 'stroke-linecap': 'round' }, g);
    }
  }

  function buildSwitch() {
    switchEl = document.createElement('div');
    switchEl.className = 'fitting-switch';
    switchEl.setAttribute('role', 'group');
    switchEl.setAttribute('aria-label', 'Fitting to place');
    const buttons = {};
    for (const def of Object.values(KINDS)) {
      const b = document.createElement('button');
      b.type = 'button';
      b.dataset.kind = def.name;
      b.title = `${def.label} (${def.key})`;
      const glyph = svg('svg', { width: 26, height: 22, viewBox: '-13 -11 26 22', 'aria-hidden': 'true' });
      drawMarkerSymbol(glyph, def.name, '#1b1f24', { x: 0, y: 0 });
      const text = document.createElement('span');
      text.textContent = def.label;
      const key = document.createElement('kbd');
      key.textContent = def.key;
      b.append(glyph, text, key);
      b.addEventListener('click', () => choose(def.name));
      buttons[def.name] = b;
      switchEl.appendChild(b);
    }
    // The switch sits on the stage; its pointer events must not reach the tools as clicks on the drawing.
    for (const type of ['pointerdown', 'pointermove', 'pointerup', 'pointercancel', 'dblclick']) {
      switchEl.addEventListener(type, (ev) => ev.stopPropagation());
    }
    switchEl.refresh = () => {
      for (const [name, b] of Object.entries(buttons)) b.setAttribute('aria-pressed', String(name === kind));
    };
    switchEl.refresh();
    stageEl.appendChild(switchEl);
  }

  function choose(next) {
    kind = next;
    switchEl?.refresh();
    ctx.status.hint(hintText());
    ctx.overlay.invalidate('fitting');
  }

  /** What the corner under a marker counts as ('none' when the marker is not on a corner). */
  function kindUnder(route, marker) {
    const k = route.points.findIndex((p) => p.id === marker.pointId);
    const id = marker.t >= 1 - 1e-6 ? route.points[k + 1]?.id : marker.t <= 1e-6 ? marker.pointId : null;
    return (id && elbowState(route, id)?.kind) || 'none';
  }

  function removeFitting(route, marker) {
    const was = marker.kind === 'tee' ? kindUnder(route, marker) : 'none';
    commitRoute(ctx.store, `Remove ${marker.kind}`, route.id, (r) => removeMarker(r, marker.id));
    const after = ctx.store.activePage()?.routes.find((r) => r.id === route.id);
    // Only when the elbow was not counted before: a corner the user set to 90 was counted all along.
    const now = after ? kindUnder(after, marker) : 'none';
    const note = marker.kind === 'tee' && now !== was ? teeRemovedNote(now) : null;
    toastWithUndo(ctx, note ?? `${KINDS[marker.kind].label} removed`, { timeout: note ? 6000 : 4000 });
  }

  return {
    id: 'fitting',
    cursor: 'crosshair',
    snaps: false,

    get kind() { return kind; },

    activate(context) {
      ctx = context;
      stageEl = ctx.overlay.root.parentElement;
      ctx.overlay.addLayer('fitting', draw, { z: 22 });
      buildSwitch();
      const leave = () => {
        pointer = null;
        refresh();
      };
      stageEl.addEventListener('pointerleave', leave);
      cleanups.push(() => stageEl.removeEventListener('pointerleave', leave));
      cleanups.push(ctx.store.on('page', refresh));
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
      switchEl?.remove();
      switchEl = null;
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
        ctx.status.hint(any ? `No route here. Click on a route to place a ${kind}.` : 'There is no route on this page yet. Press T to trace one.');
        setHover(hit);
        return;
      }
      if (hit.type === 'tag') {
        const state = elbowState(hit.route, hit.spot.pointId);
        const next = nextElbowChoice(state);
        commitRoute(store, 'Change elbow', hit.route.id, (r) => setElbow(r, hit.spot.pointId, next));
        ctx.status.hint(`Elbow set to ${ELBOW_NAMES[next]}.`);
        awayHint = true;
        refresh();
        return;
      }
      if (hit.type === 'marker') {
        removeFitting(hit.route, hit.marker);
        refresh();
        return;
      }
      const before = kind === 'tee' ? kindUnder(hit.route, { ...hit.place }) : 'none';
      commitRoute(store, `Place ${kind}`, hit.route.id, (r) => addMarker(r, kind, hit.place));
      const note = kind === 'tee' ? teePlacedNote(before) : null;
      if (note && kindUnder(store.activePage().routes.find((r) => r.id === hit.route.id), hit.place) === 'none') toastWithUndo(ctx, note, { timeout: 6000 });
      store.setSelection({ type: 'route', id: hit.route.id });
      refresh();
    },

    key(e) {
      if (e.ctrlKey || e.metaKey || e.altKey) return false;
      const def = Object.values(KINDS).find((k) => k.key === e.key);
      if (def) {
        choose(def.name);
        return true;
      }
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
