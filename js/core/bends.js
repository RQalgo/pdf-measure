// Elbow detection from a route's corner points. Pure and never cached: call it whenever the route changes.

import { distance, normalizeAngle, segmentAngle } from './geometry.js';

/** How near t = 0 or 1 a marker counts as being on a corner. */
const T_EPS = 1e-6;

/** Turns below this many degrees are a straight joint, not an elbow. */
export const STRAIGHT_BELOW_DEG = 15;
/** Turns up to and including this are 45 degree elbows; above it they are 90 degree elbows. */
export const ELBOW_45_MAX_DEG = 67.5;
/** Turns above this are the pipe doubling back on itself, which is not an elbow. */
export const DOUBLING_BACK_ABOVE_DEG = 150;
/** Points closer than this (page points; 9, 18 and 35 mm real at 1:50, 1:100, 1:200) are one click. */
export const DEFAULT_NOISE_PT = 0.5;
/** A swept bend is made of turns each smaller than this many degrees. */
export const SWEPT_TURN_BELOW_DEG = 40;
/** Segments up to this long (page points) can join the turns of a swept bend. */
export const DEFAULT_MERGE_WITHIN_PT = 3;

/**
 * @typedef {'90'|'45'|'none'} BendKind
 * @typedef {{ angle: number, kind: BendKind, shape: BendKind, auto: boolean, lead: string, group: string[], tee: boolean }} BendInfo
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
 * The ids of the points a hand-placed tee sits on. A marker at t = 0 sits on the point that starts its segment, one at
 * t = 1 on the point that ends it. Valves are not tees and are ignored.
 * @param {{ points: { id: string }[], markers?: { kind: string, pointId: string, t: number }[] }} route
 * @returns {Set<string>}
 */
export function teeCorners(route) {
  const pts = route.points ?? [];
  const ids = new Set();
  for (const m of route.markers ?? []) {
    if (m.kind !== 'tee') continue;
    const k = pts.findIndex((p) => p.id === m.pointId);
    if (k < 0) continue;
    if (m.t <= T_EPS) ids.add(pts[k].id);
    else if (m.t >= 1 - T_EPS && k + 1 < pts.length) ids.add(pts[k + 1].id);
  }
  return ids;
}

/**
 * Count elbows on a route.
 *
 * Rules, in order:
 * 1. Noise: consecutive points closer than `noisePt` (0.5 by default) to the point that started the run are one
 *    click and act as one corner. This includes the ends, so a stray extra click beside the end of a route is not an
 *    elbow. The end points themselves, and anything that joins them, never count.
 * 2. Swept bend: neighbouring corners are one elbow only if they turn the same way, each turns less than 40 degrees,
 *    and the segment between them is `mergeWithinPt` (3 by default) or shorter. Their turns are added and judged as one.
 *    Nothing else is merged or cancelled: every other turn is its own elbow, even two a few millimetres apart.
 * 3. A group's size decides its kind: under 15 degrees none, 15 to 67.5 a '45', over 67.5 up to 150 a '90', over 150 a
 *    doubling back, which is none.
 * 4. User corrections: if any point of a group (including the points of a noise run) has an entry in `route.bends`,
 *    that entry decides the whole group, so correcting what is shown never changes a neighbour. The entry of the
 *    group's lead point is used if it has one, otherwise the first one along the route.
 * 5. A tee on a corner replaces its elbow: where a route turns at a tee, the tee is the fitting. If any point of a
 *    group has a tee on it and no correction decides, the group counts no elbow (`tee` is true on every member).
 *    Valves change nothing. Nothing is stored: removing or moving the tee brings the elbow back. `teePoints` names
 *    more points that count as having a tee (the automatic tees of junctions, see junctions.js).
 *
 * `byPoint` has an entry for every point that is not part of an end. For a group of several points all entries share
 * `group` (the point ids, in route order) and `lead`; the elbow is counted once and `kind` is the group's kind only on
 * the lead point (the corner with the largest turn); the other points say 'none'. To draw each counted elbow once, draw
 * the entries where the key equals `lead` and `kind` is not 'none'. `angle` is the group's total turn in degrees (0 to 180)
 * on every member. `auto` is false when a correction decided it. `shape` is what the corner is by its turn and any
 * correction alone, ignoring tees: '90' or '45' make it a corner, 'none' a straight joint.
 *
 * @param {{ points: { id: string, x: number, y: number }[], bends?: Record<string, BendKind> }} route
 * @param {{ mergeWithinPt?: number, noisePt?: number, teePoints?: Set<string> }} [options]
 * @returns {{ count90: number, count45: number, byPoint: Map<string, BendInfo> }}
 */
export function elbows(route, { mergeWithinPt = DEFAULT_MERGE_WITHIN_PT, noisePt = DEFAULT_NOISE_PT, teePoints = null } = {}) {
  const pts = route.points ?? [];
  const bends = route.bends ?? {};
  const tees = teeCorners(route);
  if (teePoints) for (const id of teePoints) tees.add(id);
  const byPoint = new Map();
  let count90 = 0;
  let count45 = 0;

  // Rule 1: runs of points that are one click.
  /** @type {{ x: number, y: number, ids: string[] }[]} */
  const corners = [];
  for (const p of pts) {
    const last = corners.at(-1);
    if (last && distance(last, p) < noisePt) last.ids.push(p.id);
    else corners.push({ x: p.x, y: p.y, ids: [p.id] });
  }
  if (corners.length < 3) return { count90, count45, byPoint };

  const turns = corners.map((c, i) => {
    if (i === 0 || i === corners.length - 1) return 0;
    return normalizeAngle(segmentAngle(c, corners[i + 1]) - segmentAngle(corners[i - 1], c));
  });

  // Rule 2: groups of consecutive interior corners.
  let i = 1;
  while (i < corners.length - 1) {
    let end = i;
    while (
      end + 1 < corners.length - 1
      && Math.abs(turns[end]) < SWEPT_TURN_BELOW_DEG && Math.abs(turns[end + 1]) < SWEPT_TURN_BELOW_DEG
      && Math.sign(turns[end]) === Math.sign(turns[end + 1])
      && distance(corners[end], corners[end + 1]) <= mergeWithinPt
    ) end++;

    let total = 0;
    let lead = i;
    for (let k = i; k <= end; k++) {
      total += turns[k];
      if (Math.abs(turns[k]) > Math.abs(turns[lead])) lead = k;
    }
    const ids = corners.slice(i, end + 1).flatMap((c) => c.ids);
    const leadId = corners[lead].ids[0];
    const angle = Math.abs(normalizeAngle(total));

    // Rules 3 and 4.
    const decidedBy = Object.hasOwn(bends, leadId) ? leadId : ids.find((id) => Object.hasOwn(bends, id));
    const auto = decidedBy === undefined;
    const tee = ids.some((id) => tees.has(id));
    const shape = auto ? classifyTurn(angle) : bends[decidedBy];
    const kind = auto && tee ? 'none' : shape;
    if (kind === '90') count90 += 1;
    else if (kind === '45') count45 += 1;
    for (const id of ids) byPoint.set(id, { angle, kind: id === leadId ? kind : 'none', shape, auto, lead: leadId, group: ids, tee });
    i = end + 1;
  }
  return { count90, count45, byPoint };
}
