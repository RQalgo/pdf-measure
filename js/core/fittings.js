// Pure logic for fittings: where a tee goes on a route, and corrections to counted elbows.
// Every function returns a new route and leaves its input alone, so they work on a store draft or a live preview.

import { classifyTurn, elbows } from './bends.js';
import { routeFittings } from './junctions.js';
import { distance, EPS, pointAt, projectOnPolyline } from './geometry.js';
import { createMarker } from './model.js';

/** @typedef {import('./model.js').Route} Route */
/** @typedef {{ x: number, y: number }} Pt */
/** @typedef {{ pointId: string, t: number, x: number, y: number, distance: number }} Placement */
/** @typedef {'auto'|'90'|'45'|'none'} ElbowChoice */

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

/** Adds a marker (the fitting tool places tees). @param {Route} route @param {'tee'|'valve'} kind @param {{ pointId: string, t: number }} place @param {string} [id] @param {import('./tee-branch.js').TeeBranch} [branch] which way a tee's third opening points */
export function addMarker(route, kind, place, id, branch) {
  return { ...route, markers: [...route.markers, createMarker({ id, kind, pointId: place.pointId, t: place.t, branch })] };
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
 * alone would give, 'none' where a tee replaces the elbow. `tee` is the kind of tee at the corner, 'straight' or 'branch',
 * or null: a tee placed by hand or, when `page` is given, one that another route starting here gives. Null for an end of the route.
 * @param {Route} route @param {string} pointId @param {{ routes: Route[] }} [page] the page, so junctions are taken into account
 * @returns {{ lead: string, group: string[], angle: number, kind: '90'|'45'|'none', tee: 'straight'|'branch'|null, autoKind: '90'|'45'|'none', choice: ElbowChoice }|null}
 */
export function elbowState(route, pointId, page = { routes: [] }) {
  const { byPoint, tees } = routeFittings(page, route);
  const info = byPoint.get(pointId);
  if (!info) return null;
  const lead = byPoint.get(info.lead);
  return {
    lead: info.lead, group: info.group, angle: info.angle, kind: lead.kind,
    tee: tees.find((t) => t.pointId && info.group.includes(t.pointId))?.kind ?? null,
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
