// Pure logic for fittings: where a tee or valve goes on a route, and corrections to counted elbows.
// Every function returns a new route and leaves its input alone, so they work on a store draft or a live preview.

import { classifyTurn, elbows } from './bends.js';
import { distance, EPS, pointAt, projectOnPolyline } from './geometry.js';
import { createMarker } from './model.js';

/** @typedef {import('./model.js').Route} Route */
/** @typedef {{ x: number, y: number }} Pt */
/** @typedef {{ pointId: string, t: number, x: number, y: number, distance: number }} Placement */
/** @typedef {'auto'|'90'|'45'|'none'} ElbowChoice */

/** The choices for an elbow, in the order the cycle goes through them. */
export const ELBOW_CHOICES = ['auto', '90', '45', 'none'];

/**
 * The nearest place on the route to `pt`, as a marker position. A place on a corner always reads as t = 0 on the
 * segment that starts there, except the last corner, which cannot start a segment and reads as t = 1 on the one before.
 * With `cornerRadiusPt`, a corner within that distance wins over the nearest point on a segment.
 * @param {Route} route @param {Pt} pt @param {{ cornerRadiusPt?: number }} [options]
 * @returns {Placement|null}
 */
export function placementAt(route, pt, { cornerRadiusPt = 0 } = {}) {
  const pts = route.points;
  const near = projectOnPolyline(pt, pts);
  if (!near || pts.length < 2) return null;
  let index = near.index;
  let t = near.t;
  let dist = near.distance;
  let corner = -1;
  if (cornerRadiusPt > 0) {
    pts.forEach((p, i) => {
      const d = distance(pt, p);
      if (d <= cornerRadiusPt && (corner < 0 || d < distance(pt, pts[corner]))) corner = i;
    });
  }
  if (corner >= 0) {
    index = Math.min(corner, pts.length - 2);
    t = corner > index ? 1 : 0;
    dist = distance(pt, pts[corner]);
  } else if (t >= 1 - EPS && index < pts.length - 2) {
    index += 1;
    t = 0;
  }
  const at = pointAt(pts[index], pts[index + 1], t);
  return { pointId: pts[index].id, t, x: at.x, y: at.y, distance: dist };
}

/** Adds a tee or a valve. @param {Route} route @param {'tee'|'valve'} kind @param {{ pointId: string, t: number }} place @param {string} [id] */
export function addMarker(route, kind, place, id) {
  return { ...route, markers: [...route.markers, createMarker({ id, kind, pointId: place.pointId, t: place.t })] };
}

/** @param {Route} route @param {string} markerId */
export function removeMarker(route, markerId) {
  return { ...route, markers: route.markers.filter((m) => m.id !== markerId) };
}

/** @param {Route} route @param {string} markerId @param {{ pointId: string, t: number }} place */
export function moveMarker(route, markerId, place) {
  return { ...route, markers: route.markers.map((m) => (m.id === markerId ? { ...m, pointId: place.pointId, t: place.t } : m)) };
}

/**
 * What is counted at a corner. A swept bend is one elbow: every point of its group answers with the group's lead.
 * `auto` is false when a correction decides; `choice` is that correction or 'auto'; `autoKind` is what the geometry
 * alone would give. Null for an end of the route.
 * @param {Route} route @param {string} pointId
 * @returns {{ lead: string, group: string[], angle: number, kind: '90'|'45'|'none', tee: boolean, autoKind: '90'|'45'|'none', choice: ElbowChoice }|null}
 */
export function elbowState(route, pointId) {
  const { byPoint } = elbows(route);
  const info = byPoint.get(pointId);
  if (!info) return null;
  const lead = byPoint.get(info.lead);
  return {
    lead: info.lead, group: info.group, angle: info.angle, kind: lead.kind, tee: info.tee,
    autoKind: info.tee ? 'none' : classifyTurn(info.angle),
    choice: lead.auto ? 'auto' : lead.kind,
  };
}

/**
 * Sets what a corner counts as. 'auto' removes every correction in its group; the others replace them with one on
 * the lead point, so correcting a swept bend never touches its neighbours.
 * @param {Route} route @param {string} pointId @param {ElbowChoice} choice
 */
export function setElbow(route, pointId, choice) {
  const state = elbowState(route, pointId);
  if (!state) return route;
  const bends = { ...route.bends };
  for (const id of state.group) delete bends[id];
  if (choice !== 'auto') bends[state.lead] = choice;
  return { ...route, bends };
}

/**
 * The next choice when cycling: Automatic, 90, 45, Not an elbow, and round again. A choice that would count the
 * same as Automatic does is skipped, so every click changes the count.
 * @param {{ choice: ElbowChoice, autoKind: string }} state
 * @returns {ElbowChoice}
 */
export function nextElbowChoice(state) {
  const start = ELBOW_CHOICES.indexOf(state.choice);
  for (let step = 1; step <= ELBOW_CHOICES.length; step++) {
    const next = ELBOW_CHOICES[(start + step) % ELBOW_CHOICES.length];
    if (next !== state.autoKind) return next;
  }
  return 'auto';
}

/**
 * The elbows to tag on a route: every counted one, and every corner the user has corrected to "not an elbow".
 * @param {Route} route
 * @returns {{ pointId: string, kind: '90'|'45'|'none', auto: boolean }[]}
 */
export function elbowTags(route) {
  const tags = [];
  for (const [id, info] of elbows(route).byPoint) {
    if (id === info.lead && (info.kind !== 'none' || !info.auto)) tags.push({ pointId: id, kind: info.kind, auto: info.auto });
  }
  return tags;
}
