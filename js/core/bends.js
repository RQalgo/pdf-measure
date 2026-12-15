// Elbow detection from a route's corner points. Pure and never cached: call it whenever the route changes.

import { EPS, distance, normalizeAngle, segmentAngle } from './geometry.js';

/** Turns below this many degrees are a straight joint, not an elbow. */
export const STRAIGHT_BELOW_DEG = 15;
/** Turns up to and including this are 45 degree elbows; above it they are 90 degree elbows. */
export const ELBOW_45_MAX_DEG = 67.5;
/** Turns above this are the pipe doubling back on itself, which is not an elbow. */
export const DOUBLING_BACK_ABOVE_DEG = 150;
/** Default for `mergeWithinPt`: about 1 mm on paper. */
export const DEFAULT_MERGE_WITHIN_PT = 3;

/**
 * @typedef {'90'|'45'|'none'} BendKind
 * @typedef {{ angle: number, kind: BendKind, auto: boolean }} BendInfo
 */

/**
 * Classify a turn. `angle` is the absolute turn in degrees (0 straight on, 180 doubling back).
 * @param {number} angle @returns {BendKind}
 */
export function classifyTurn(angle) {
  const a = Math.abs(angle);
  if (a < STRAIGHT_BELOW_DEG - 1e-9) return 'none';
  if (a <= ELBOW_45_MAX_DEG + 1e-9) return '45';
  if (a <= DOUBLING_BACK_ABOVE_DEG + 1e-9) return '90';
  return 'none';
}

/**
 * Count elbows on a route.
 *
 * Every interior point gets an entry in `byPoint`; the two end points never do and never count.
 * - `angle` is the size of the turn in degrees (0 to 180); `kind` is '90', '45' or 'none'; `auto` is false when the
 *   user's correction in `route.bends[pointId]` decided it (corrections always win, including '90' on a straight point).
 * - Automatic rule: under 15 degrees is straight, 15 to 67.5 is a 45, over 67.5 up to 150 is a 90, over 150 is a
 *   doubling back and counts as none.
 * - Merging: a swept bend traced as several short segments, or a small jog from imprecise clicking, is one elbow. Turns
 *   at consecutive points that are joined by a segment shorter than `mergeWithinPt` are added up (with their signs, so
 *   a jog that turns one way and straight back cancels) and judged as one turn. The merged elbow is reported at the
 *   point with the largest single turn; the others in the group are 'none'. Points with a user correction are never
 *   merged and break a group. A duplicate of the previous point (zero-length segment) adds no turn of its own.
 *
 * @param {{ points: { id: string, x: number, y: number }[], bends?: Record<string, BendKind> }} route
 * @param {{ mergeWithinPt?: number }} [options] default `DEFAULT_MERGE_WITHIN_PT`
 * @returns {{ count90: number, count45: number, byPoint: Map<string, BendInfo> }}
 */
export function elbows(route, { mergeWithinPt = DEFAULT_MERGE_WITHIN_PT } = {}) {
  const pts = route.points ?? [];
  const bends = route.bends ?? {};
  const byPoint = new Map();
  let count90 = 0;
  let count45 = 0;
  const count = (kind) => {
    if (kind === '90') count90 += 1;
    else if (kind === '45') count45 += 1;
  };

  // Signed turn at each interior point, using the nearest different points either side.
  const turns = new Array(pts.length).fill(0);
  for (let i = 1; i < pts.length - 1; i++) {
    if (distance(pts[i - 1], pts[i]) <= EPS) continue; // duplicate: the turn belongs to the first copy
    let j = i + 1;
    while (j < pts.length - 1 && distance(pts[i], pts[j]) <= EPS) j++;
    if (distance(pts[i], pts[j]) <= EPS) continue;
    turns[i] = normalizeAngle(segmentAngle(pts[i], pts[j]) - segmentAngle(pts[i - 1], pts[i]));
  }

  const overridden = (i) => Object.hasOwn(bends, pts[i].id);
  let i = 1;
  while (i < pts.length - 1) {
    if (overridden(i)) {
      const kind = bends[pts[i].id];
      byPoint.set(pts[i].id, { angle: Math.abs(turns[i]), kind, auto: false });
      count(kind);
      i += 1;
      continue;
    }
    let end = i;
    while (end + 1 < pts.length - 1 && !overridden(end + 1) && distance(pts[end], pts[end + 1]) < mergeWithinPt) end++;
    let total = 0;
    let lead = i;
    for (let k = i; k <= end; k++) {
      total += turns[k];
      if (Math.abs(turns[k]) > Math.abs(turns[lead])) lead = k;
    }
    const angle = Math.abs(normalizeAngle(total));
    const kind = classifyTurn(angle);
    for (let k = i; k <= end; k++) {
      if (k === lead) byPoint.set(pts[k].id, { angle, kind, auto: true });
      else byPoint.set(pts[k].id, { angle: Math.abs(turns[k]), kind: 'none', auto: true });
    }
    count(kind);
    i = end + 1;
  }
  return { count90, count45, byPoint };
}
