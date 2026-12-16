// Junctions and the fitting counts of a route. Pure and never cached: call it whenever the page changes.
//
// Where the END of one route lies on another route that PASSES THROUGH that place (a corner, or anywhere along a
// segment, but not at the other route's own end), the passing route has one tee there, counted by itself. The branch
// route gets nothing at its end. At a corner (a counted elbow, including a swept bend) the tee is a "tee (branch)" and
// replaces the elbow; on a straight stretch, or a turn under 15 degrees, it is a "tee (straight)". A tee placed by
// hand follows the same shape rule, and counts once where it sits on an automatic junction.
//
// Touching means within JUNCTION_TOUCH_PT on paper, whatever the zoom. Routes that only meet end to end, and routes
// that merely cross, have no junction. A correction at a corner (route.bends) wins over the automatic tee there.
// Nothing here is stored.

import { elbows } from './bends.js';
import { distance, projectOnPolyline } from './geometry.js';
import { markerPosition } from './route-edit.js';
import { activeMarkers } from './valves.js';

/** A route end this close (page points) to another route touches it. */
export const JUNCTION_TOUCH_PT = 1;

/**
 * @typedef {import('./model.js').Route} Route
 * @typedef {'straight'|'branch'} TeeKind
 * @typedef {{ routeId: string, name: string, end: 'start'|'end' }} Branch
 * @typedef {{ kind: TeeKind, auto: boolean, x: number, y: number, index: number, markerId: string|null, pointId: string|null,
 *             branches: Branch[] }} TeeInfo
 *   `index` is the segment the tee is on (the one that starts at points[index]); an automatic tee on a corner sits on the
 *   segment that starts there (or, at the last interior corner, the one before is never needed since ends are skipped).
 *   `pointId` is the corner a tee sits on, else null. `branches` lists the routes that start or end at an automatic tee.
 */

const bounds = (pts, pad) => {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of pts) {
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
  }
  return { minX: minX - pad, minY: minY - pad, maxX: maxX + pad, maxY: maxY + pad };
};
const inside = (b, p) => p.x >= b.minX && p.x <= b.maxX && p.y >= b.minY && p.y <= b.maxY;

/**
 * Automatic tees on `route` before they are checked against tees placed by hand.
 * `info` is `elbows(route)` for the route, passed in so it is worked out once.
 * @param {{ routes: Route[] }} page @param {Route} route @param {ReturnType<typeof elbows>} info
 * @returns {TeeInfo[]}
 */
function automaticTees(page, route, info) {
  const pts = route.points;
  if (pts.length < 2) return [];
  const box = bounds(pts, JUNCTION_TOUCH_PT);
  const first = pts[0];
  const last = pts.at(-1);
  /** @type {TeeInfo[]} */
  const tees = [];
  const byGroup = new Map();
  for (const other of page.routes) {
    if (other.id === route.id || other.points.length < 2) continue;
    for (const end of ['start', 'end']) {
      const p = end === 'start' ? other.points[0] : other.points.at(-1);
      if (!inside(box, p)) continue;
      const near = projectOnPolyline(p, pts);
      if (!near || near.distance > JUNCTION_TOUCH_PT) continue;
      if (distance(p, first) <= JUNCTION_TOUCH_PT || distance(p, last) <= JUNCTION_TOUCH_PT) continue; // end to end
      const branch = { routeId: other.id, name: other.name, end };
      const i = near.index;
      // A corner the place is on, or a short stretch inside one swept bend.
      let k = -1;
      if (distance(p, pts[i]) <= JUNCTION_TOUCH_PT) k = i;
      else if (distance(p, pts[i + 1]) <= JUNCTION_TOUCH_PT) k = i + 1;
      let corner = k >= 0 ? info.byPoint.get(pts[k].id) : undefined;
      if (!corner && k < 0) {
        const a = info.byPoint.get(pts[i].id);
        const b = info.byPoint.get(pts[i + 1].id);
        if (a && b && a.lead === b.lead) corner = a;
      }
      if (corner) {
        if (!corner.auto) continue; // a correction wins over the automatic tee
        const existing = byGroup.get(corner.lead);
        if (existing) {
          existing.branches.push(branch);
          continue;
        }
        const lead = pts.findIndex((q) => q.id === corner.lead);
        const tee = {
          kind: corner.shape === 'none' ? 'straight' : 'branch', auto: true, x: pts[lead].x, y: pts[lead].y,
          index: Math.min(lead, pts.length - 2), markerId: null, pointId: corner.lead, branches: [branch],
        };
        byGroup.set(corner.lead, tee);
        tees.push(tee);
        continue;
      }
      const same = tees.find((t) => !t.pointId && distance(t, p) <= JUNCTION_TOUCH_PT);
      if (same) {
        same.branches.push(branch);
        continue;
      }
      tees.push({ kind: 'straight', auto: true, x: near.x, y: near.y, index: i, markerId: null, pointId: null, branches: [branch] });
    }
  }
  return tees;
}

/** The point id a hand-placed tee sits on when it is on a corner (t = 0 on a point, or t = 1 on the one before), else null. */
function markerCorner(route, marker) {
  const pts = route.points;
  const k = pts.findIndex((p) => p.id === marker.pointId);
  if (k < 0) return null;
  if (marker.t <= 1e-6) return pts[k].id;
  if (marker.t >= 1 - 1e-6 && k + 1 < pts.length) return pts[k + 1].id;
  return null;
}

/**
 * Everything a route counts as fittings, with where each tee is. Elbows are the counted ones after tees replace them.
 * @param {{ routes: Route[] }} page the page the route is on (its other routes make the junctions)
 * @param {Route} route
 * @param {Parameters<typeof elbows>[1]} [options] passed to `elbows`
 * @returns {{ count90: number, count45: number, teesStraight: number, teesBranch: number, tees: TeeInfo[], byPoint: ReturnType<typeof elbows>['byPoint'] }}
 */
export function routeFittings(page, route, options) {
  const base = elbows(route, options);
  const pts = route.points;
  const auto = automaticTees(page, route, base);
  /** @type {TeeInfo[]} */
  const placed = [];
  for (const marker of activeMarkers(route)) {
    if (marker.kind !== 'tee') continue;
    const at = markerPosition(route, marker);
    if (!at) continue;
    const pointId = markerCorner(route, marker);
    const info = pointId ? base.byPoint.get(pointId) : undefined;
    placed.push({
      kind: info && info.shape !== 'none' ? 'branch' : 'straight', auto: false, x: at.x, y: at.y,
      index: pts.findIndex((p) => p.id === marker.pointId), markerId: marker.id, pointId, branches: [],
    });
  }
  // A tee placed by hand at an automatic junction counts once: the placed one is kept.
  const counted = auto.filter((a) => !placed.some((m) => (a.pointId && m.pointId && base.byPoint.get(m.pointId)?.lead === a.pointId)
    || distance(a, m) <= JUNCTION_TOUCH_PT));
  const tees = [...placed, ...counted];
  const cornerTees = new Set(counted.filter((t) => t.pointId).flatMap((t) => base.byPoint.get(t.pointId).group));
  const final = cornerTees.size ? elbows(route, { ...options, teePoints: cornerTees }) : base;
  return {
    count90: final.count90, count45: final.count45, tees, byPoint: final.byPoint,
    teesStraight: tees.filter((t) => t.kind === 'straight').length,
    teesBranch: tees.filter((t) => t.kind === 'branch').length,
  };
}

/**
 * The tees on a route that exist because another route starts or ends on it. For drawing and for words.
 * @param {{ routes: Route[] }} page @param {Route} route @returns {TeeInfo[]}
 */
export function junctionTees(page, route) {
  return routeFittings(page, route).tees.filter((t) => t.auto);
}

/**
 * Every automatic junction on a page as keys that name who joins whom, so two states of a page can be compared.
 * @param {{ routes: Route[] }} page
 * @returns {Map<string, { passing: Route, branch: Branch, kind: TeeKind }>}
 */
export function junctionKeys(page) {
  const out = new Map();
  for (const route of page.routes) {
    for (const tee of junctionTees(page, route)) {
      for (const b of tee.branches) out.set(`${route.id}|${b.routeId}|${b.end}`, { passing: route, branch: b, kind: tee.kind });
    }
  }
  return out;
}

/**
 * The kind of tee a hand-placed tee at `place` would be on this route: on a corner (a counted elbow) a branch, else straight.
 * @param {Route} route @param {{ pointId: string, t: number }} place @returns {TeeKind}
 */
export function teeKindAt(route, place) {
  const pointId = markerCorner(route, place);
  const info = pointId ? elbows(route).byPoint.get(pointId) : undefined;
  return info && info.shape !== 'none' ? 'branch' : 'straight';
}
