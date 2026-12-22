// Snapping to routes already on the page: their ends and corners first, then anywhere along them. Pure.
// The hit has the shape of a line snap (`end` for an end or corner, `line` with the segment for a place along a route)
// plus `route: { id, name }`, so a tool can say what it joins. They work on scans, where there are no lines at all;
// next to a drawing the nearer of the two wins, with a small bonus for the route (see chooseSnap).

import { distance, projectOnPolyline, projectOnSegment } from '../core/geometry.js';

/**
 * @typedef {{ x: number, y: number, kind: 'end'|'line', line?: { x1: number, y1: number, x2: number, y2: number }, route: { id: string, name: string }|null }} RouteSnapHit
 */

/**
 * @param {{ id: string, name: string, points: { x: number, y: number }[] }[]} routes the routes of the page
 * @param {{ x: number, y: number }} pt the pointer, in page points
 * @param {number} radiusPt how far away a route may be
 * @param {{ ignoreRoutes?: string[], extraEnds?: { x: number, y: number }[] }} [options]
 *   `ignoreRoutes` are routes that are never snapped to (the one being drawn, or those being dragged); `extraEnds` are
 *   points that may still be closed on, such as the drawn route's own start.
 * @returns {RouteSnapHit|null}
 */
export function snapToRoutes(routes, pt, radiusPt, { ignoreRoutes = [], extraEnds = [] } = {}) {
  let corner = null;
  for (const e of extraEnds) {
    const d = distance(pt, e);
    if (d <= radiusPt && (!corner || d < corner.d)) corner = { d, x: e.x, y: e.y, route: null };
  }
  let along = null;
  for (const route of routes) {
    if (ignoreRoutes.includes(route.id)) continue;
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

/** The bonus a route hit gets over a drawing hit, as a fraction of the snap radius (2 px of the usual 10). */
const ROUTE_BONUS = 0.2;
/** A pointer this near (fraction of the snap radius, half a pixel of ten) to a drawing line is on it. */
export const ON_LINE = 0.05;
/** A drawing end or crossing this close (page points) to a route lies on it. */
const ON_ROUTE_PT = 1;

/**
 * Chooses between the best route hit and the best drawing hit for a pointer. The nearer wins, and a route gets a bonus of
 * at most 2 px of a 10 px radius (never more than half its own distance, so a route cannot pull the pointer off a drawing
 * line that is right under it; and a pointer on a drawing line keeps that line unless a route is as close). A drawing end or crossing that lies on the route that was hit wins over a plain place
 * along that route, and the result is placed exactly on the route. Pure.
 * @param {{ x: number, y: number }} pt the pointer, page points
 * @param {number} radiusPt
 * @param {RouteSnapHit|null} routeHit
 * @param {{ x: number, y: number, kind: string }|null} drawHit
 * @param {{ id: string, points: { x: number, y: number }[] }[]} routes
 * @param {boolean} [onLine] the pointer is on a drawing line: a route then wins only when it is as close (see ON_LINE)
 */
export function chooseSnap(pt, radiusPt, routeHit, drawHit, routes, onLine = false) {
  if (!routeHit || !drawHit) return routeHit ?? drawHit;
  if (onLine && distance(pt, routeHit) > ON_LINE * radiusPt) return drawHit;
  if (routeHit.kind === 'line' && (drawHit.kind === 'end' || drawHit.kind === 'cross')) {
    const route = routes.find((r) => r.id === routeHit.route.id);
    const near = route && projectOnPolyline(drawHit, route.points);
    if (near && near.distance <= ON_ROUTE_PT) return { ...drawHit, x: near.x, y: near.y, route: routeHit.route };
  }
  const d = distance(pt, routeHit);
  const cost = Math.max(d - ROUTE_BONUS * radiusPt, d / 2);
  return cost < distance(pt, drawHit) ? routeHit : drawHit;
}

/**
 * The corners and ends of the routes within the radius of a point, for locking a direction onto them.
 * @param {{ id: string, name: string, points: { x: number, y: number }[] }[]} routes
 * @param {{ x: number, y: number }} pt @param {number} radiusPt
 * @param {{ ignoreRoutes?: string[], extraEnds?: { x: number, y: number }[] }} [options]
 * @returns {{ x: number, y: number, route: { id: string, name: string }|null }[]}
 */
export function routeCornersNear(routes, pt, radiusPt, { ignoreRoutes = [], extraEnds = [] } = {}) {
  const out = extraEnds.filter((e) => distance(pt, e) <= radiusPt).map((e) => ({ x: e.x, y: e.y, route: null }));
  for (const route of routes) {
    if (ignoreRoutes.includes(route.id)) continue;
    for (const p of route.points) {
      if (Math.abs(p.x - pt.x) <= radiusPt && Math.abs(p.y - pt.y) <= radiusPt && distance(pt, p) <= radiusPt) out.push({ x: p.x, y: p.y, route: { id: route.id, name: route.name } });
    }
  }
  return out;
}
