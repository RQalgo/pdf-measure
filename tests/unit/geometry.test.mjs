import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  boundingBox, cumulativeLengths, distance, distanceToSegment, lockAngle, normalizeAngle, pointAt, polylineLength,
  projectOnPolyline, projectOnSegment, segmentAngle, segmentIntersection, turnAngle,
} from '../../js/core/geometry.js';

const P = (x, y) => ({ x, y });
const near = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) <= eps, `${a} is not within ${eps} of ${b}`);
const nearPt = (p, x, y, eps = 1e-9) => { near(p.x, x, eps); near(p.y, y, eps); };

test('distance and polyline length', () => {
  assert.equal(distance(P(0, 0), P(3, 4)), 5);
  assert.equal(polylineLength([P(0, 0), P(3, 4), P(3, 14)]), 15);
  assert.equal(polylineLength([P(1, 1)]), 0);
  assert.equal(polylineLength([]), 0);
});

test('cumulative lengths start at zero and end at the total', () => {
  const pts = [P(0, 0), P(3, 4), P(3, 14)];
  assert.deepEqual(cumulativeLengths(pts), [0, 5, 15]);
  assert.deepEqual(cumulativeLengths([]), []);
  assert.deepEqual(cumulativeLengths([P(2, 2), P(2, 2), P(2, 2)]), [0, 0, 0]);
});

test('point at t', () => {
  nearPt(pointAt(P(0, 0), P(10, 20), 0.25), 2.5, 5);
  nearPt(pointAt(P(1, 1), P(1, 1), 0.5), 1, 1);
});

test('projection onto a segment gives t, clamps at the ends and handles zero length', () => {
  const r = projectOnSegment(P(4, 3), P(0, 0), P(10, 0));
  nearPt(r, 4, 0); near(r.t, 0.4); near(r.distance, 3);
  assert.equal(projectOnSegment(P(-5, 2), P(0, 0), P(10, 0)).t, 0);
  assert.equal(projectOnSegment(P(15, 2), P(0, 0), P(10, 0)).t, 1);
  const z = projectOnSegment(P(3, 4), P(1, 1), P(1, 1));
  assert.deepEqual([z.x, z.y, z.t], [1, 1, 0]);
  near(z.distance, Math.hypot(2, 3));
  near(distanceToSegment(P(5, -7), P(0, 0), P(10, 0)), 7);
  near(distanceToSegment(P(13, 4), P(0, 0), P(10, 0)), 5);
});

test('projection onto a polyline picks the nearest segment and reports length along it', () => {
  const pts = [P(0, 0), P(10, 0), P(10, 10)];
  const r = projectOnPolyline(P(12, 4), pts);
  assert.equal(r.index, 1);
  nearPt(r, 10, 4); near(r.t, 0.4); near(r.distance, 2); near(r.along, 14);
  const first = projectOnPolyline(P(3, -1), pts);
  assert.equal(first.index, 0); near(first.along, 3);
  // equidistant from both segments: the earlier one wins
  assert.equal(projectOnPolyline(P(11, -1), pts).index, 0);
  assert.equal(projectOnPolyline(P(1, 1), []), null);
  const one = projectOnPolyline(P(4, 5), [P(1, 1)]);
  assert.deepEqual([one.index, one.t, one.along], [0, 0, 0]);
  near(one.distance, 5);
  const dup = projectOnPolyline(P(5, 1), [P(0, 0), P(0, 0), P(10, 0)]);
  assert.equal(dup.index, 1); near(dup.along, 5);
});

test('segment intersection', () => {
  const x = segmentIntersection(P(0, 0), P(10, 10), P(0, 10), P(10, 0));
  nearPt(x, 5, 5); near(x.t, 0.5); near(x.u, 0.5);
  assert.equal(segmentIntersection(P(0, 0), P(1, 1), P(0, 10), P(10, 0)), null, 'would cross only if extended');
  assert.equal(segmentIntersection(P(0, 0), P(10, 0), P(0, 5), P(10, 5)), null, 'parallel');
  assert.equal(segmentIntersection(P(0, 0), P(10, 0), P(2, 0), P(8, 0)), null, 'collinear');
  assert.equal(segmentIntersection(P(1, 1), P(1, 1), P(0, 0), P(2, 2)), null, 'zero length');
  const touch = segmentIntersection(P(0, 0), P(10, 0), P(10, 0), P(10, 10));
  nearPt(touch, 10, 0); // shared end point counts
});

test('segment angle is measured on the page, y down', () => {
  near(segmentAngle(P(0, 0), P(1, 0)), 0);
  near(segmentAngle(P(0, 0), P(0, 1)), 90);
  near(segmentAngle(P(0, 0), P(0, -1)), -90);
  near(segmentAngle(P(0, 0), P(-1, 0)), 180);
  assert.equal(segmentAngle(P(2, 2), P(2, 2)), 0);
});

test('normalizeAngle wraps into (-180, 180]', () => {
  assert.equal(normalizeAngle(190), -170);
  assert.equal(normalizeAngle(-190), 170);
  assert.equal(normalizeAngle(180), 180);
  assert.equal(normalizeAngle(-180), 180);
  assert.equal(normalizeAngle(720), 0);
  assert.ok(Object.is(normalizeAngle(-360), 0));
});

test('turn angle is signed and zero without a direction', () => {
  near(turnAngle(P(0, 0), P(10, 0), P(20, 0)), 0);
  near(turnAngle(P(0, 0), P(10, 0), P(10, 10)), 90, 1e-9);
  near(turnAngle(P(0, 0), P(10, 0), P(10, -10)), -90, 1e-9);
  near(turnAngle(P(0, 0), P(10, 0), P(20, 10)), 45, 1e-9);
  near(Math.abs(turnAngle(P(0, 0), P(10, 0), P(0, 0.0001))), 180, 0.01);
  assert.equal(turnAngle(P(0, 0), P(0, 0), P(10, 10)), 0);
  assert.equal(turnAngle(P(0, 0), P(10, 10), P(10, 10)), 0);
});

test('lockAngle details', () => {
  const from = P(100, 100);
  nearPt(lockAngle(from, P(150, 108)), 150, 100);
  nearPt(lockAngle(from, P(104, 160)), 100, 160);
  const d = lockAngle(from, P(160, 148)); // 38.7 degrees: nearest is 45
  near(d.x - 100, d.y - 100);
  assert.ok(Math.hypot(d.x - 100, d.y - 100) <= Math.hypot(60, 48) + 1e-9);
  // projection keeps the point close to the cursor
  assert.ok(distance(d, P(160, 148)) < distance(P(160, 148), from));
  nearPt(lockAngle(from, P(40, 100)), 40, 100);
  nearPt(lockAngle(from, P(100, 40)), 100, 40);
  // step of 90 only allows axes
  nearPt(lockAngle(from, P(160, 148), 90), 160, 100);
  // zero length, and no NaN
  assert.deepEqual(lockAngle(from, from), { x: 100, y: 100 });
  assert.deepEqual(lockAngle(from, P(100, 100)), from);
});

test('lockAngle can be relative to a base angle', () => {
  const from = P(0, 0);
  // previous segment points at 30 degrees; a cursor near 32 degrees locks to it
  const base = 30;
  const to = P(100 * Math.cos(32 * Math.PI / 180), 100 * Math.sin(32 * Math.PI / 180));
  const r = lockAngle(from, to, 90, base);
  near(segmentAngle(from, r), 30, 1e-9);
  // 45 steps from 30 degrees: 30, 75, 120 ...; a cursor at 70 degrees goes to 75
  const c = P(Math.cos(70 * Math.PI / 180), Math.sin(70 * Math.PI / 180));
  near(segmentAngle(from, lockAngle(from, c, 45, 30)), 75, 1e-9);
  // 90 steps from 30: perpendicular at 120
  near(segmentAngle(from, lockAngle(from, P(Math.cos(2), Math.sin(2)), 90, 30)), 120, 1e-9);
});

test('lockAngle ignores a step that is not a usable number', () => {
  const from = P(0, 0);
  for (const step of [Infinity, NaN, 0, -45]) assert.deepEqual(lockAngle(from, P(7, 3), step), { x: 7, y: 3 });
});

test('bounding box', () => {
  const b = boundingBox([P(3, 4), P(-1, 10), P(5, 0)]);
  assert.deepEqual(b, { minX: -1, minY: 0, maxX: 5, maxY: 10, width: 6, height: 10 });
  assert.equal(boundingBox([]), null);
  assert.deepEqual(boundingBox([P(2, 2)]), { minX: 2, minY: 2, maxX: 2, maxY: 2, width: 0, height: 0 });
});

test('degenerate input never produces NaN', () => {
  const z = P(5, 5);
  const values = [
    distance(z, z), polylineLength([z, z, z]), projectOnSegment(z, z, z).t, projectOnSegment(z, z, z).distance,
    projectOnPolyline(z, [z, z]).along, segmentAngle(z, z), turnAngle(z, z, z), lockAngle(z, z).x, distanceToSegment(z, z, z),
  ];
  for (const v of values) assert.ok(Number.isFinite(v));
});
