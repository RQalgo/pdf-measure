// Which way the third opening of a tee points. Pure geometry on page points (page y grows downwards, so a positive
// angle turns right on the drawing). A tee marker stores this as `branch`, relative to the route's direction of travel:
//   tee (straight): 'left' | 'right'   the side of the pipe the third opening leaves on
//   tee (branch):   'ahead'            the third opening continues the incoming leg straight on (inlet at straight:
//                                      the route comes in on the run and leaves through the branch)
//                   'behind'           the third opening continues the outgoing leg backwards (inlet at branch: the
//                                      route comes in through the branch and leaves along the run)
// A value that does not fit the tee's current shape is kept in the data but means no direction.

import { normalizeAngle, segmentAngle } from './geometry.js';

/** @typedef {'left'|'right'|'ahead'|'behind'} TeeBranch */

export const BRANCH_VALUES = ['left', 'right', 'ahead', 'behind'];
const FITS = { straight: ['left', 'right'], branch: ['ahead', 'behind'] };
const SWAPPED = { left: 'right', right: 'left', ahead: 'behind', behind: 'ahead' };

/** The branch when it fits a tee of this kind, else undefined. @param {'straight'|'branch'} kind @param {any} branch @returns {TeeBranch|undefined} */
export const branchFor = (kind, branch) => (FITS[kind]?.includes(branch) ? branch : undefined);

/** The same third opening seen when the route is walked the other way. @param {TeeBranch} branch */
export const reverseBranch = (branch) => SWAPPED[branch] ?? branch;

/**
 * The directions (degrees on the page) a tee sits between. `corner` is true when it is on a corner (or a swept bend):
 * `in` is the way the route arrives, `out` the way it leaves. Otherwise `in` and `out` are the pipe's direction.
 * `dir` is the direction of travel through the tee: for a near-straight joint, halfway between `in` and `out`.
 * @param {{ points: { id: string, x: number, y: number }[] }} route
 * @param {{ kind: 'straight'|'branch', index: number, pointId: string|null }} tee
 * @param {Map<string, { group: string[] }>} byPoint `elbows(route).byPoint`
 */
export function teeLegs(route, tee, byPoint) {
  const pts = route.points;
  let legs = null;
  const info = tee.pointId ? byPoint?.get(tee.pointId) : undefined;
  if (info) {
    const first = pts.findIndex((p) => p.id === info.group[0]);
    const last = pts.findIndex((p) => p.id === info.group.at(-1));
    if (first >= 1 && last >= 0 && last < pts.length - 1) legs = [segmentAngle(pts[first - 1], pts[first]), segmentAngle(pts[last], pts[last + 1])];
  } else if (!tee.pointId && tee.kind === 'branch' && tee.index === 0 && pts.length >= 3) {
    legs = [segmentAngle(pts.at(-2), pts.at(-1)), segmentAngle(pts[0], pts[1])]; // the start of a closed loop
  }
  if (legs) return { in: legs[0], out: legs[1], dir: legs[0] + normalizeAngle(legs[1] - legs[0]) / 2, corner: true };
  const i = Math.max(0, Math.min(tee.index, pts.length - 2));
  const dir = segmentAngle(pts[i], pts[i + 1]);
  return { in: dir, out: dir, dir, corner: false };
}

/** The direction of the third opening for a tee with this branch, or null when it does not fit or cannot be told. */
function thirdOf(legs, kind, branch) {
  if (kind === 'straight') return branch === 'right' ? legs.dir + 90 : branch === 'left' ? legs.dir - 90 : null;
  if (!legs.corner) return null;
  return branch === 'ahead' ? legs.in : branch === 'behind' ? legs.out + 180 : null;
}

/**
 * How a tee with a direction is drawn: `run` is the direction of the bar of the T, `stem` where its stem points, `third`
 * where the third opening points. Null when the tee has no direction (none stored, or one that does not fit its shape).
 * @returns {{ run: number, stem: number, third: number }|null}
 */
export function teeFrame(route, tee, byPoint, branch) {
  const fit = branchFor(tee.kind, branch);
  if (!fit) return null;
  const legs = teeLegs(route, tee, byPoint);
  const third = thirdOf(legs, tee.kind, fit);
  if (third == null) return null;
  const n = normalizeAngle;
  if (tee.kind === 'straight') return { run: n(legs.dir), stem: n(third), third: n(third) };
  return fit === 'ahead' ? { run: n(legs.in), stem: n(legs.out), third: n(third) } : { run: n(legs.out), stem: n(legs.in + 180), third: n(third) };
}

/**
 * The branch of a tee whose third opening points in `angle` (degrees on the page): the side it is on for a straight tee,
 * the nearer of the two candidate third openings for a corner tee. Undefined when there is no telling (along the pipe).
 * @returns {TeeBranch|undefined}
 */
export function branchToward(route, tee, byPoint, angle) {
  const legs = teeLegs(route, tee, byPoint);
  if (tee.kind === 'straight') {
    const turn = normalizeAngle(angle - legs.dir);
    return Math.abs(turn) < 1e-6 || Math.abs(turn) > 180 - 1e-6 ? undefined : turn > 0 ? 'right' : 'left';
  }
  if (!legs.corner) return undefined;
  const away = (a) => Math.abs(normalizeAngle(angle - a));
  const ahead = away(legs.in);
  const behind = away(legs.out + 180);
  return ahead === behind ? undefined : ahead < behind ? 'ahead' : 'behind';
}
