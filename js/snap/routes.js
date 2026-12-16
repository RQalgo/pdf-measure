// Snapping to routes already on the page: their ends and corners first, then anywhere along them. Pure.
// The hit has the shape of a line snap (`end` for an end or corner, `line` with the segment for a place along a route)
// plus `route: { id, name }`, so a tool can say what it joins. These hits win over drawing lines within the radius,
// and work on scans, where there are no lines at all.

import { distance, projectOnSegment } from '../core/geometry.js';

/**
 * @typedef {{ x: number, y: number, kind: 'end'|'line', line?: { x1: number, y1: number, x2: number, y2: number }, route: { id: string, name: string }|null }} RouteSnapHit
 */

/**
 * @param {{ id: string, name: string, points: { x: number, y: number }[] }[]} routes the routes of the page
 * @param {{ x: number, y: number }} pt the pointer, in page points
 * @param {number} radiusPt how far away a route may be
 * @param {{ ignoreRoute?: string|null, extraEnds?: { x: number, y: number }[] }} [options]
 *   `ignoreRoute` is a route that never snaps to itself (the one being drawn or dragged); `extraEnds` are points of
 *   that route it may still close on, such as its own start.
 * @returns {RouteSnapHit|null}
 */
export function snapToRoutes(routes, pt, radiusPt, { ignoreRoute = null, extraEnds = [] } = {}) {
  let corner = null;
  for (const e of extraEnds) {
    const d = distance(pt, e);
    if (d <= radiusPt && (!corner || d < corner.d)) corner = { d, x: e.x, y: e.y, route: null };
  }
  let along = null;
  for (const route of routes) {
    if (route.id === ignoreRoute) continue;
    const pts = route.points;
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i];
      if (Math.abs(p.x - pt.x) > radiusPt || Math.abs(p.y - pt.y) > radiusPt) continue;
      const d = distance(pt, p);
      if (d <= radiusPt && (!corner || d < corner.d)) corner = { d, x: p.x, y: p.y, route: { id: route.id, name: route.name } };
    }
    if (corner) continue; // an end or corner already wins over any place along a route
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i];
      const b = pts[i + 1];
      if (Math.max(a.x, b.x) < pt.x - radiusPt || Math.min(a.x, b.x) > pt.x + radiusPt) continue;
      if (Math.max(a.y, b.y) < pt.y - radiusPt || Math.min(a.y, b.y) > pt.y + radiusPt) continue;
      const near = projectOnSegment(pt, a, b);
      if (near.distance <= radiusPt && (!along || near.distance < along.d)) {
        along = { d: near.distance, x: near.x, y: near.y, line: { x1: a.x, y1: a.y, x2: b.x, y2: b.y }, route: { id: route.id, name: route.name } };
      }
    }
  }
  if (corner) return { x: corner.x, y: corner.y, kind: 'end', route: corner.route };
  if (along) return { x: along.x, y: along.y, kind: 'line', line: along.line, route: along.route };
  return null;
}
