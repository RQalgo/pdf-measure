// Fitting tool: click on a route to place a tee or a valve there.
//
// A ghost of the fitting follows the pointer to the nearest place on a route (a corner is preferred when close).
// Click places it. Clicking an existing fitting removes it: the ghost turns into a red ring first, so it is clear
// what a click will do, and Undo brings it back. (Alt+click would be hidden and easy to forget.) With a fitting
// selected in this tool or in the select tool, Delete removes it too. Clicking away from every route only shows a hint.
// Keys 1 and 2, or the switch at the top of the stage, choose tee or valve. Elbow tags of the route under the pointer
// can be clicked to cycle what the elbow counts as; right-click on a corner offers the choices.

import { distance } from '../core/geometry.js';
import { addMarker, elbowState, nextElbowChoice, placementAt, removeMarker, setElbow } from '../core/fittings.js';
import { markerPosition } from '../core/route-edit.js';
import { drawMarkerSymbol, elbowTagSpots } from '../view/fittings-layer.js';
import { svg } from '../view/overlay.js';
import { commitRoute } from './route-commit.js';

const ROUTE_HIT_PX = 14; // how near a route the pointer must be to place on it
const CORNER_SNAP_PX = 9; // a corner this near wins over the nearest point on a segment
const MARKER_HIT_PX = 11;
const TAG_HIT_PX = 12;

const KINDS = { tee: { name: 'tee', label: 'Tee', key: '1' }, valve: { name: 'valve', label: 'Valve', key: '2' } };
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
    let best = null;
    for (const route of taggedRoutes()) {
      for (const spot of elbowTagSpots(route, ctx.viewport)) {
        const d = distance(screen, spot);
        if (d <= TAG_HIT_PX && (!best || d < best.d)) best = { d, hit: { type: 'tag', route, spot } };
      }
    }
    if (best) return best.hit;
    for (const route of current.routes) {
      for (const marker of route.markers) {
        const pos = markerPosition(route, marker);
        const d = pos ? distance(screen, ctx.viewport.toScreen(pos)) : Infinity;
        if (d <= MARKER_HIT_PX && (!best || d < best.d)) best = { d, hit: { type: 'marker', route, marker } };
      }
    }
    if (best) return best.hit;
    const pt = ctx.viewport.toPage(screen);
    const scale = ctx.viewport.scale;
    current.routes.forEach((route, order) => {
      const place = placementAt(route, pt, { cornerRadiusPt: CORNER_SNAP_PX / scale });
      if (!place) return;
      const d = distance(screen, ctx.viewport.toScreen(place)) - order * 0.001;
      if (d <= ROUTE_HIT_PX && (!best || d < best.d)) best = { d, hit: { type: 'place', route, place } };
    });
    return best ? best.hit : { type: 'none' };
  }

  function hintText() {
    if (hover.type === 'marker') return `Click to remove this ${hover.marker.kind}.`;
    if (hover.type === 'tag') return 'Click to change this elbow. Right-click to choose.';
    return hintFor(kind);
  }

  function setHover(next) {
    hover = next;
    ctx.routesLayer.setHover(next.route ? next.route.id : null);
    ctx.fittingsLayer.setHoverMarker(next.type === 'marker' ? next.marker.id : null);
    stageEl.style.cursor = next.type === 'place' ? 'crosshair' : next.type === 'none' ? 'default' : 'pointer';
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

  function removeFitting(route, marker) {
    commitRoute(ctx.store, `Remove ${marker.kind}`, route.id, (r) => removeMarker(r, marker.id));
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
      cleanups.push(ctx.store.on('active', () => {
        pointer = null;
        refresh();
      }));
      awayHint = false;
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
      const hit = pick(e.screen);
      const { store } = ctx;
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
      commitRoute(store, `Place ${kind}`, hit.route.id, (r) => addMarker(r, kind, hit.place));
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
