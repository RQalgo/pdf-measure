// The pipe size (DN) the user typed for a run of a route. Pure. It is kept on the route as a marker `{ kind: 'size', pointId, t, dn }`
// in the middle of the run, so it follows the pipe through every edit. It is never drawn, clicked or counted (core/valves.js).
// A run cut in two by a new corner or tee keeps its size on the half the marker is on; the other half is empty.

import { distance } from './geometry.js';
import { createMarker } from './model.js';

/** @typedef {{ from: number, to: number }} Span  page points along the route, `runSpan` of a row of `runRows` */

/** The size markers of a route with how far along it each is. */
function sizeMarks(route) {
  const marks = route.markers.filter((m) => m.kind === 'size');
  if (!marks.length) return [];
  const starts = new Map();
  let at = 0;
  route.points.forEach((p, i) => {
    const next = route.points[i + 1];
    const len = next ? distance(p, next) : 0;
    starts.set(p.id, { at, len });
    at += len;
  });
  return marks.filter((m) => starts.has(m.pointId)).map((marker) => {
    const { at: start, len } = starts.get(marker.pointId);
    return { marker, at: start + marker.t * len };
  });
}

const within = (span) => (mark) => mark.at >= span.from && mark.at <= span.to;

/** The size of the run at `span`, or null. Where an edit left two in one run, the one nearest its middle. @param {import('./model.js').Route} route @param {Span} span */
export function runSize(route, span) {
  const off = (mark) => Math.abs(mark.at - (span.from + span.to) / 2);
  const marks = sizeMarks(route).filter(within(span));
  return marks.length ? marks.reduce((a, b) => (off(b) < off(a) ? b : a)).marker.dn : null;
}

/** The route with the size of the run at `span` set, or cleared with null. @param {import('./model.js').Route} route @param {Span} span @param {number|null} dn */
export function setRunSize(route, span, dn) {
  const gone = new Set(sizeMarks(route).filter(within(span)).map((mark) => mark.marker.id));
  const markers = route.markers.filter((m) => !gone.has(m.id));
  if (dn == null) return { ...route, markers };
  let left = (span.from + span.to) / 2;
  const pts = route.points;
  let i = 0;
  while (i < pts.length - 2 && left > distance(pts[i], pts[i + 1])) left -= distance(pts[i], pts[i++ + 1]);
  const t = Math.min(1, left / (distance(pts[i], pts[i + 1]) || 1));
  return { ...route, markers: [...markers, createMarker({ kind: 'size', pointId: pts[i].id, t, dn })] };
}
