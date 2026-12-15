// Pure 2D geometry in page space (points, y down). No dependencies, no side effects.
// Every function copes with zero-length segments and duplicate points and never returns NaN for finite input.

/**
 * @typedef {{ x: number, y: number }} Pt
 * @typedef {{ x: number, y: number, t: number, distance: number }} Projection
 * @typedef {{ x: number, y: number, t: number, distance: number, index: number, along: number }} PolylineProjection
 * @typedef {{ minX: number, minY: number, maxX: number, maxY: number, width: number, height: number }} BBox
 */

/** Lengths below this (in points) count as zero. */
export const EPS = 1e-9;

const RAD = Math.PI / 180;
const DEG = 180 / Math.PI;

/** Distance between two points. @param {Pt} a @param {Pt} b */
export function distance(a, b) {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

/** Total length of a polyline. Fewer than two points give 0. @param {Pt[]} points */
export function polylineLength(points) {
  let sum = 0;
  for (let i = 1; i < points.length; i++) sum += distance(points[i - 1], points[i]);
  return sum;
}

/**
 * Length from the first point to each point. Same length as `points`; the first entry is 0.
 * @param {Pt[]} points @returns {number[]}
 */
export function cumulativeLengths(points) {
  const out = [];
  let sum = 0;
  for (let i = 0; i < points.length; i++) {
    if (i > 0) sum += distance(points[i - 1], points[i]);
    out.push(sum);
  }
  return out;
}

/** Point at parameter t along a to b (t is not clamped). @param {Pt} a @param {Pt} b @param {number} t @returns {Pt} */
export function pointAt(a, b, t) {
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
}

/**
 * Nearest point on the segment a-b to p. `t` is clamped to 0..1 and is 0 for a zero-length segment.
 * @param {Pt} p @param {Pt} a @param {Pt} b @returns {Projection}
 */
export function projectOnSegment(p, a, b) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  let t = 0;
  if (len2 > EPS * EPS) t = Math.min(1, Math.max(0, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2));
  const q = { x: a.x + dx * t, y: a.y + dy * t };
  return { x: q.x, y: q.y, t, distance: distance(p, q) };
}

/** Distance from p to the segment a-b, for hit testing. @param {Pt} p @param {Pt} a @param {Pt} b */
export function distanceToSegment(p, a, b) {
  return projectOnSegment(p, a, b).distance;
}

/**
 * Nearest point on a polyline. `index` is the segment (points[index] to points[index + 1]), `t` the position on
 * that segment and `along` the length from the first point. Ties go to the earlier segment.
 * A single point gives index 0, t 0. No points gives null.
 * @param {Pt} p @param {Pt[]} points @returns {PolylineProjection|null}
 */
export function projectOnPolyline(p, points) {
  if (points.length === 0) return null;
  if (points.length === 1) return { x: points[0].x, y: points[0].y, t: 0, distance: distance(p, points[0]), index: 0, along: 0 };
  let best = null;
  let before = 0;
  for (let i = 0; i < points.length - 1; i++) {
    const seg = distance(points[i], points[i + 1]);
    const pr = projectOnSegment(p, points[i], points[i + 1]);
    if (!best || pr.distance < best.distance - EPS) best = { ...pr, index: i, along: before + pr.t * seg };
    before += seg;
  }
  return best;
}

/**
 * Where two segments cross. Returns null for parallel, collinear or non-touching segments.
 * `t` is the position on a-b and `u` on c-d, both 0..1.
 * @param {Pt} a @param {Pt} b @param {Pt} c @param {Pt} d @returns {{ x: number, y: number, t: number, u: number }|null}
 */
export function segmentIntersection(a, b, c, d) {
  const rx = b.x - a.x;
  const ry = b.y - a.y;
  const sx = d.x - c.x;
  const sy = d.y - c.y;
  const denom = rx * sy - ry * sx;
  if (Math.abs(denom) < EPS) return null;
  const t = ((c.x - a.x) * sy - (c.y - a.y) * sx) / denom;
  const u = ((c.x - a.x) * ry - (c.y - a.y) * rx) / denom;
  const slack = 1e-12;
  if (t < -slack || t > 1 + slack || u < -slack || u > 1 + slack) return null;
  const tc = Math.min(1, Math.max(0, t));
  return { x: a.x + rx * tc, y: a.y + ry * tc, t: tc, u: Math.min(1, Math.max(0, u)) };
}

/**
 * Direction of a to b in degrees, -180 to 180, measured on the page: 0 is to the right, 90 is down (y grows downwards).
 * A zero-length segment gives 0.
 * @param {Pt} a @param {Pt} b
 */
export function segmentAngle(a, b) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  if (Math.hypot(dx, dy) <= EPS) return 0;
  return Math.atan2(dy, dx) * DEG;
}

/** Wrap an angle in degrees to -180 (exclusive) to 180 (inclusive). @param {number} deg */
export function normalizeAngle(deg) {
  let a = deg % 360;
  if (a > 180) a -= 360;
  else if (a <= -180) a += 360;
  return a === 0 ? 0 : a;
}

/**
 * Signed change of direction at b when walking a, b, c, in degrees, -180 (exclusive) to 180. 0 is straight on,
 * 90 a right-angle turn (positive turns clockwise on screen), near 180 a doubling back. If either segment has
 * zero length there is no direction to compare and the result is 0.
 * @param {Pt} a @param {Pt} b @param {Pt} c
 */
export function turnAngle(a, b, c) {
  if (distance(a, b) <= EPS || distance(b, c) <= EPS) return 0;
  return normalizeAngle(segmentAngle(b, c) - segmentAngle(a, b));
}

/**
 * Project `to` onto the nearest allowed direction through `from`. It is a projection, not a rotation, so the result
 * stays close to the cursor and is never longer than the original. Allowed directions are `baseAngle + k * stepDeg`.
 * Use `baseAngle = 0` for page-axis locking, or the previous segment's angle to lock relative to it.
 * If `to` equals `from` it is returned unchanged.
 * @param {Pt} from @param {Pt} to @param {number} [stepDeg=45] @param {number} [baseAngle=0] degrees
 * @returns {Pt}
 */
export function lockAngle(from, to, stepDeg = 45, baseAngle = 0) {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  if (Math.hypot(dx, dy) <= EPS || !(stepDeg > 0) || !Number.isFinite(stepDeg)) return { x: to.x, y: to.y };
  const rel = Math.atan2(dy, dx) * DEG - baseAngle;
  const snapped = (Math.round(rel / stepDeg) * stepDeg + baseAngle) * RAD;
  const ux = Math.cos(snapped);
  const uy = Math.sin(snapped);
  const len = dx * ux + dy * uy;
  return { x: from.x + ux * len, y: from.y + uy * len };
}

/**
 * Smallest box around the points. No points gives null.
 * @param {Pt[]} points @returns {BBox|null}
 */
export function boundingBox(points) {
  if (points.length === 0) return null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of points) {
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
  }
  return { minX, minY, maxX, maxY, width: maxX - minX, height: maxY - minY };
}
