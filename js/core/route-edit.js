// Pure edits of a route's corner points. Every function returns a new route and leaves its input alone, so they
// work on a store draft or on a live preview alike.
//
// Markers sit on a segment as { pointId, t }: t is the position on the segment that starts at pointId. When a corner
// is inserted or removed the segments change, so each affected marker is moved to the nearest spot on the new
// segments: it keeps its place on the drawing as well as the new shape allows. A marker whose segment disappears
// with an end corner is dropped. `bends` only keeps entries for points that are still corners in the middle of the route.

import { EPS, pointAt, projectOnSegment } from './geometry.js';
import { createRoutePt } from './model.js';

/** @typedef {import('./model.js').Route} Route */
/** @typedef {{ x: number, y: number }} Pt */

const indexOfPoint = (route, pointId) => route.points.findIndex((p) => p.id === pointId);

/** Drops `bends` entries of points that are gone or have become ends. */
export function pruneBends(route) {
  const interior = new Set(route.points.slice(1, -1).map((p) => p.id));
  const bends = {};
  for (const [id, kind] of Object.entries(route.bends ?? {})) if (interior.has(id)) bends[id] = kind;
  return { ...route, bends };
}

/** Where a marker is on the page. @param {Route} route @param {{ pointId: string, t: number }} marker @returns {Pt|null} */
export function markerPosition(route, marker) {
  const i = indexOfPoint(route, marker.pointId);
  if (i < 0) return null;
  const a = route.points[i];
  const b = route.points[i + 1];
  return b ? pointAt(a, b, marker.t) : { x: a.x, y: a.y };
}

/**
 * Adds a corner on the segment that starts at points[index]. The new point goes at `pt`, which may be away from the
 * segment (dragging a midpoint handle). Markers of that segment stay where they are on the drawing.
 * @param {Route} route @param {number} index @param {Pt} pt @param {string} [id]
 * @returns {Route}
 */
export function insertPoint(route, index, pt, id) {
  const pts = route.points;
  if (!Number.isInteger(index) || index < 0 || index >= pts.length - 1) throw new RangeError(`No segment ${index}`);
  const a = pts[index];
  const b = pts[index + 1];
  const p = createRoutePt({ id, x: pt.x, y: pt.y });
  const markers = route.markers.map((m) => {
    if (m.pointId !== a.id) return m;
    const pos = pointAt(a, b, m.t);
    const first = projectOnSegment(pos, a, p);
    const second = projectOnSegment(pos, p, b);
    return first.distance < second.distance - EPS ? { ...m, t: first.t } : { ...m, pointId: p.id, t: second.t };
  });
  return pruneBends({ ...route, points: [...pts.slice(0, index + 1), p, ...pts.slice(index + 1)], markers });
}

/**
 * Removes a corner. A route needs two points, so this throws for a route that has only two.
 * Markers on the two segments around an inner corner are placed on the segment that joins its neighbours, at the
 * nearest spot. Removing an end drops the markers of the segment that goes with it, except one sitting on the corner next to that end, which stays there.
 * @param {Route} route @param {string} pointId
 * @returns {Route}
 */
export function removePoint(route, pointId) {
  const pts = route.points;
  const i = indexOfPoint(route, pointId);
  if (i < 0) throw new RangeError(`No point ${pointId}`);
  if (pts.length <= 2) throw new RangeError('A route needs at least two points');
  const p = pts[i];
  let markers;
  if (i === 0) markers = route.markers.filter((m) => m.pointId !== p.id);
  else if (i === pts.length - 1) {
    // A fitting on the corner before the new end (t = 0) is still on the pipe: it moves to the end of the segment before.
    const before = pts[i - 1];
    markers = route.markers.flatMap((m) => {
      if (m.pointId !== before.id) return [m];
      return m.t === 0 && i >= 2 ? [{ ...m, pointId: pts[i - 2].id, t: 1 }] : [];
    });
  }
  else {
    const a = pts[i - 1];
    const c = pts[i + 1];
    markers = route.markers.map((m) => {
      if (m.pointId !== a.id && m.pointId !== p.id) return m;
      const pos = m.pointId === a.id ? pointAt(a, p, m.t) : pointAt(p, c, m.t);
      return { ...m, pointId: a.id, t: projectOnSegment(pos, a, c).t };
    });
  }
  return pruneBends({ ...route, points: pts.filter((q) => q.id !== pointId), markers });
}

/**
 * Moves a corner. Markers keep their position along their segments, so they follow the pipe.
 * @param {Route} route @param {string} pointId @param {Pt} pt
 * @returns {Route}
 */
export function movePoint(route, pointId, pt) {
  if (indexOfPoint(route, pointId) < 0) throw new RangeError(`No point ${pointId}`);
  return { ...route, points: route.points.map((p) => (p.id === pointId ? { ...p, x: pt.x, y: pt.y } : p)) };
}

/** Adds a corner after the last point. @param {Route} route @param {Pt} pt @param {string} [id] @returns {Route} */
export function appendPoint(route, pt, id) {
  return pruneBends({ ...route, points: [...route.points, createRoutePt({ id, x: pt.x, y: pt.y })] });
}

/** Adds a corner before the first point. @param {Route} route @param {Pt} pt @param {string} [id] @returns {Route} */
export function prependPoint(route, pt, id) {
  return pruneBends({ ...route, points: [createRoutePt({ id, x: pt.x, y: pt.y }), ...route.points] });
}
