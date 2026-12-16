// Where a new or dragged corner ends up, given the cursor, a snap hit and the Shift key. Pure.
//
// Without Shift the corner goes to the snap hit, or the cursor. With Shift it is locked to 45 degree steps
// from the previous corner: relative to the page axes, or relative to the direction of the segment before it,
// whichever is the closer match for where the cursor points. A snap hit then cannot pull it off that direction.
// Point hits (end, cross) set how far along the locked direction it goes; a line hit gives the place where that
// line crosses the locked direction, found by asking `query` about a second point on the same line.

import { EPS, distance, lockAngle, normalizeAngle, segmentAngle } from './geometry.js';

const STEP_DEG = 45;
const MIN_CROSSING_SIN = 0.25; // lines closer to parallel than about 15 degrees give no crossing
const MAX_CROSSING_RADII = 4; // a crossing further than this many snap radii from the hit is not used
const JOINS_PT = 1; // a locked point this near the hit that names a route lies on that route
const CORNER_RADII = 0.4; // a locked direction that passes this near (4 px of a 10 px radius) a route corner ends on it

/**
 * @typedef {{ x: number, y: number }} Pt
 * @typedef {{ x: number, y: number, kind: string }} SnapHit
 * @typedef {{ x: number, y: number, locked: boolean, angle: number|null, snapped: SnapHit|null, joins: { id: string, name: string }|null }} Constrained
 *   `joins` is the route the point lies on or ends at, when it was snapped to one (also while locked).
 */

/** Direction (degrees) of the 45 degree step nearest to `angle`, counted from `base`. */
const stepError = (angle, base) => {
  const rel = normalizeAngle(angle - base);
  return Math.abs(rel - Math.round(rel / STEP_DEG) * STEP_DEG);
};

/** The locked direction, in degrees, for a cursor at `angle`: page axes, or the previous segment's directions if closer. */
function lockedDirection(angle, prevAngle) {
  const axis = Math.round(angle / STEP_DEG) * STEP_DEG;
  if (prevAngle === null || stepError(angle, prevAngle) >= stepError(angle, 0) - 1e-9) return axis;
  return prevAngle + Math.round(normalizeAngle(angle - prevAngle) / STEP_DEG) * STEP_DEG;
}

/** Where `line` (through `hit`, found by a second query) crosses the ray from `from` along `u`, or null. */
function crossing(from, u, hit, query, radiusPt) {
  const n = { x: -u.y, y: u.x };
  const other = query({ x: hit.x + n.x * radiusPt, y: hit.y + n.y * radiusPt });
  if (!other || (other.kind !== 'line' && other.kind !== 'mid')) return null;
  const dx = other.x - hit.x;
  const dy = other.y - hit.y;
  const len = Math.hypot(dx, dy);
  if (len <= EPS) return null; // the line runs along the ray (or nothing else answered): no crossing
  const d = { x: dx / len, y: dy / len };
  const denom = u.x * d.y - u.y * d.x;
  if (Math.abs(denom) < MIN_CROSSING_SIN) return null;
  const t = ((hit.x - from.x) * d.y - (hit.y - from.y) * d.x) / denom;
  const x = { x: from.x + u.x * t, y: from.y + u.y * t };
  return distance(x, hit) <= MAX_CROSSING_RADII * radiusPt ? x : null;
}

/**
 * @param {{ from: Pt|null, prev?: Pt|null, cursor: Pt, hit?: SnapHit|null, shift?: boolean,
 *           query?: ((pt: Pt) => SnapHit|null)|null, radiusPt?: number,
 *           corners?: ((pt: Pt) => { x: number, y: number, route: { id: string, name: string }|null }[])|null }} input
 *   `from` is the corner the new one is measured from, `prev` the one before it (for the previous direction),
 *   `query` asks the snap engine about another point, `radiusPt` is its search radius in page points, `corners` lists
 *   the corners and ends of routes near a point (for locking onto them).
 * @returns {Constrained}
 */
export function constrain({ from, prev = null, cursor, hit = null, shift = false, query = null, radiusPt = 0, corners = null }) {
  const plain = () => (hit
    ? { x: hit.x, y: hit.y, locked: false, angle: null, snapped: hit, joins: hit.route ?? null }
    : { x: cursor.x, y: cursor.y, locked: false, angle: null, snapped: null, joins: null });
  if (!shift || !from || distance(from, cursor) <= EPS) return plain();

  const prevAngle = prev && distance(prev, from) > EPS ? segmentAngle(prev, from) : null;
  const angle = lockedDirection(segmentAngle(from, cursor), prevAngle);
  const rad = (angle * Math.PI) / 180;
  const u = { x: Math.cos(rad), y: Math.sin(rad) };
  const along = (p) => (p.x - from.x) * u.x + (p.y - from.y) * u.y;
  const at = (s) => ({ x: from.x + u.x * s, y: from.y + u.y * s });

  if (corners) {
    let best = null;
    for (const c of corners(cursor)) {
      const s = along(c);
      const off = Math.abs((c.x - from.x) * u.y - (c.y - from.y) * u.x);
      if (s > EPS && off <= CORNER_RADII * radiusPt && (!best || off < best.off)) best = { c, off };
    }
    if (best) return { x: best.c.x, y: best.c.y, locked: true, angle, snapped: { x: best.c.x, y: best.c.y, kind: 'end', route: best.c.route }, joins: best.c.route };
  }
  if (!hit) return { ...lockAngle(from, cursor, STEP_DEG, angle), locked: true, angle, snapped: null, joins: null };
  if ((hit.kind === 'line' || hit.kind === 'mid') && query) {
    const x = crossing(from, u, hit, query, radiusPt);
    if (x) return { ...x, locked: true, angle, snapped: hit, joins: hit.route ?? null };
  }
  const end = at(along(hit));
  return { ...end, locked: true, angle, snapped: hit, joins: hit.route && distance(end, hit) <= JOINS_PT ? hit.route : null };
}
