// Draws the tees and valves of every route, and the elbow tags of the selected or hovered route.
// Everything is sized in screen pixels, so it looks the same at any zoom. A route that is tiny on screen shows
// no fittings: they would only cover it.

import { distance } from '../core/geometry.js';
import { elbowTags } from '../core/fittings.js';
import { markerPosition } from '../core/route-edit.js';
import { svg } from './overlay.js';

export const MIN_ROUTE_SCREEN_PX = 48; // route length on screen below which its fittings are hidden
const TAG_OFFSET_PX = 17; // how far a tag sits from its corner, on the outside of the turn
const INK = '#1b1f24';
const ACCENT = '#0b62b5';
const DANGER = '#b42318';

/** Length of a route on screen. */
const screenLength = (pts) => pts.reduce((sum, p, i) => sum + (i ? distance(pts[i - 1], p) : 0), 0);

/** Whether the fittings of a route are drawn, and so can be clicked, at this zoom. */
export function fittingsShown(route, viewport) {
  return screenLength(route.points.map((p) => viewport.toScreen(p))) >= MIN_ROUTE_SCREEN_PX;
}

/** The route labels on screen, as boxes relative to the overlay, so elbow tags can keep clear of them. */
export function labelBoxes(root) {
  if (!root) return [];
  const origin = root.getBoundingClientRect();
  return [...root.querySelectorAll('[data-layer=routes] .label')].map((g) => {
    const r = g.getBoundingClientRect();
    return { x: r.left - origin.left, y: r.top - origin.top, w: r.width, h: r.height };
  });
}

const tagSize = (kind) => ({ w: kind === 'none' ? 17 : 24, h: 16 });
const covers = (box, spot, size) => spot.x - size.w / 2 < box.x + box.w && spot.x + size.w / 2 > box.x
  && spot.y - size.h / 2 < box.y + box.h && spot.y + size.h / 2 > box.y;

/**
 * Draws a tee or a valve centred on a screen point. A tee is a round badge with a T. A valve is a rounded badge with
 * the two-triangle valve symbol, turned along the pipe (`angle`, degrees on screen).
 * @param {SVGElement} parent @param {'tee'|'valve'} kind @param {string} color the route colour
 * @param {{ x: number, y: number, angle?: number, state?: 'normal'|'hover'|'selected'|'ghost'|'remove' }} at
 */
export function drawMarkerSymbol(parent, kind, color, { x, y, angle = 0, state = 'normal' }) {
  const g = svg('g', { class: `marker marker-${kind}`, 'data-kind': kind, 'data-state': state }, parent);
  g.setAttribute('transform', `translate(${x.toFixed(1)} ${y.toFixed(1)})`);
  if (state === 'ghost') g.setAttribute('opacity', '0.65');
  const flip = angle > 90 || angle <= -90 ? 180 : 0; // keep the symbol upright
  const along = svg('g', { transform: `rotate(${(angle + flip).toFixed(1)})` });
  if (state === 'selected' || state === 'hover' || state === 'remove') {
    const ring = state === 'remove' ? DANGER : ACCENT;
    svg('circle', { r: 15, fill: ring, 'fill-opacity': 0.14, stroke: ring, 'stroke-width': state === 'hover' ? 1.5 : 2.4 }, g);
  }
  const edge = { fill: '#ffffff', 'fill-opacity': 0.96, stroke: INK, 'stroke-opacity': 0.55, 'stroke-width': 1 };
  if (kind === 'tee') {
    svg('circle', { r: 10, ...edge }, g);
    svg('circle', { r: 8, fill: 'none', stroke: color, 'stroke-width': 2 }, g);
    svg('path', { d: 'M-4.5 -3.2H4.5M0 -3.2V5', fill: 'none', stroke: color, 'stroke-width': 2.4, 'stroke-linecap': 'round' }, g);
  } else {
    svg('rect', { x: -12, y: -8.5, width: 24, height: 17, rx: 4, ...edge }, along);
    svg('rect', { x: -10, y: -6.5, width: 20, height: 13, rx: 2.5, fill: 'none', stroke: color, 'stroke-width': 2 }, along);
    svg('path', { d: 'M-6 -3.6L0 0L-6 3.6ZM6 -3.6L0 0L6 3.6Z', fill: color, stroke: color, 'stroke-width': 1, 'stroke-linejoin': 'round' }, along);
    g.appendChild(along);
  }
  return g;
}

/** Direction of the pipe at a marker, in degrees on screen. */
function angleAt(route, marker, viewport) {
  const i = route.points.findIndex((p) => p.id === marker.pointId);
  const a = route.points[i];
  const b = route.points[i + 1];
  if (!a || !b) return 0;
  const sa = viewport.toScreen(a);
  const sb = viewport.toScreen(b);
  return (Math.atan2(sb.y - sa.y, sb.x - sa.x) * 180) / Math.PI;
}

/**
 * Where the elbow tags of a route are on screen: beside each tagged corner, on the outside of its turn. A tag that
 * would cover a box in `avoid` (a route label) goes to the inside of the turn, to either side, or further out.
 * @param {import('../core/model.js').Route} route @param {{ toScreen: Function }} viewport
 * @param {{ x: number, y: number, w: number, h: number }[]} [avoid]
 * @returns {{ pointId: string, kind: '90'|'45'|'none', auto: boolean, x: number, y: number, w: number, h: number, corner: { x: number, y: number } }[]}
 */
export function elbowTagSpots(route, viewport, avoid = []) {
  const spots = [];
  for (const tag of elbowTags(route)) {
    const i = route.points.findIndex((p) => p.id === tag.pointId);
    if (i <= 0 || i >= route.points.length - 1) continue;
    const c = viewport.toScreen(route.points[i]);
    const unit = (p) => {
      const s = viewport.toScreen(p);
      const d = distance(c, s) || 1;
      return { x: (s.x - c.x) / d, y: (s.y - c.y) / d };
    };
    const u = unit(route.points[i - 1]);
    const v = unit(route.points[i + 1]);
    // Away from the inside of the turn; on a straight joint, to the side of the pipe.
    let dx = -(u.x + v.x);
    let dy = -(u.y + v.y);
    if (Math.hypot(dx, dy) < 0.2) {
      dx = -v.y;
      dy = v.x;
    }
    const d = Math.hypot(dx, dy) || 1;
    dx /= d;
    dy /= d;
    const size = tagSize(tag.kind);
    const tries = [[dx, dy, 1], [-dx, -dy, 1], [-dy, dx, 1], [dy, -dx, 1], [dx, dy, 1.8], [-dy, dx, 1.8], [dy, -dx, 1.8]];
    const at = tries.map(([x, y, k]) => ({ x: c.x + x * TAG_OFFSET_PX * k, y: c.y + y * TAG_OFFSET_PX * k }));
    const spot = at.find((p) => !avoid.some((box) => covers(box, p, size))) ?? at[0];
    spots.push({ ...tag, ...size, x: spot.x, y: spot.y, corner: c });
  }
  return spots;
}

function drawTag(parent, spot, color, hot) {
  const text = spot.kind === 'none' ? '×' : spot.kind;
  const w = spot.w;
  const g = svg('g', {
    class: 'elbow-tag', 'data-point-id': spot.pointId, 'data-kind': spot.kind, 'data-auto': String(spot.auto), 'data-hot': String(hot),
    transform: `translate(${spot.x.toFixed(1)} ${spot.y.toFixed(1)})`,
  }, parent);
  // A counted elbow is a light tag. One the user changed is a dark tag with a light edge, so the two never look alike.
  svg('rect', {
    x: -w / 2, y: -8, width: w, height: 16, rx: 8,
    fill: spot.auto ? '#ffffff' : INK, 'fill-opacity': 0.95, stroke: spot.auto ? color : '#ffffff', 'stroke-width': spot.auto ? 1.4 : 1.2,
  }, g);
  if (hot) svg('rect', { x: -w / 2 - 2.5, y: -10.5, width: w + 5, height: 21, rx: 10.5, fill: 'none', stroke: ACCENT, 'stroke-width': 2 }, g);
  const label = svg('text', {
    x: 0, y: 0, 'text-anchor': 'middle', 'dominant-baseline': 'central', 'font-size': 11, 'font-weight': 700,
    'font-family': 'system-ui, -apple-system, "Segoe UI", Roboto, Arial, sans-serif', fill: spot.auto ? INK : '#ffffff',
  }, g);
  label.textContent = text;
}

/**
 * @param {{ store: ReturnType<typeof import('../core/store.js').createStore>,
 *           viewport: ReturnType<typeof import('./viewport.js').createViewport>,
 *           overlay: ReturnType<typeof import('./overlay.js').createOverlay>,
 *           routesLayer: { hoverId: string|null } }} deps
 */
export function createFittingsLayer({ store, viewport, overlay, routesLayer }) {
  let hoverMarkerId = null;
  let preview = null;
  let hoverTagId = null;

  function draw(g) {
    const page = store.activePage();
    if (!page) return;
    const sel = store.selection;
    const selectedRouteId = sel && sel.type !== 'measure' ? (sel.type === 'route' ? sel.id : sel.routeId) : null;
    const selectedMarkerId = sel?.type === 'marker' ? sel.id : null;
    const routes = [...page.routes].sort((a, b) => Number(a.id === selectedRouteId) - Number(b.id === selectedRouteId));
    for (const route of routes) {
      if (!fittingsShown(route, viewport)) continue;
      for (const marker of route.markers) {
        const place = preview && preview.markerId === marker.id ? { ...marker, ...preview } : marker;
        const pos = markerPosition(route, place);
        if (!pos) continue;
        const s = viewport.toScreen(pos);
        const state = marker.id === selectedMarkerId ? 'selected' : marker.id === hoverMarkerId ? 'hover' : 'normal';
        const symbol = drawMarkerSymbol(g, marker.kind, route.color, { ...s, angle: angleAt(route, place, viewport), state });
        symbol.dataset.markerId = marker.id;
        symbol.dataset.routeId = route.id;
      }
    }
    const tagged = new Set([selectedRouteId, routesLayer.hoverId]);
    const avoid = labelBoxes(overlay.root);
    for (const route of page.routes) {
      if (!tagged.has(route.id)) continue;
      for (const spot of elbowTagSpots(route, viewport, avoid)) drawTag(g, spot, route.color, spot.pointId === hoverTagId);
    }
  }

  overlay.addLayer('fittings', draw, { z: 12 });

  return {
    /** Highlights one marker (or none) while the pointer is over it. */
    setHoverMarker(id) {
      if (id === hoverMarkerId) return;
      hoverMarkerId = id;
      overlay.invalidate('fittings');
    },
    /** Rings the elbow tag of this corner (or none) while the pointer is over it. */
    setHoverTag(id) {
      if (id === hoverTagId) return;
      hoverTagId = id;
      overlay.invalidate('fittings');
    },
    /** Shows a marker at another place on its route while it is dragged: `{ markerId, pointId, t }`, or null. */
    setMarkerPreview(next) {
      preview = next;
      overlay.invalidate('fittings');
    },
  };
}
