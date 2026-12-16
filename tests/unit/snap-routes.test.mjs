import { test } from 'node:test';
import assert from 'node:assert/strict';
import { snapToRoutes } from '../../js/snap/routes.js';
import { createSnap } from '../../js/snap/index.js';

const route = (id, name, pts) => ({ id, name, points: pts.map(([x, y], i) => ({ id: `${id}${i}`, x, y })) });
const A = route('a', 'Route 1', [[0, 0], [100, 0], [100, 100]]);
const B = route('b', 'Route 2', [[200, 0], [300, 0]]);

test('ends and corners come first, then anywhere along a route', () => {
  assert.deepEqual(snapToRoutes([A, B], { x: 98, y: 3 }, 6), { x: 100, y: 0, kind: 'end', route: { id: 'a', name: 'Route 1' } });
  const along = snapToRoutes([A, B], { x: 40, y: 4 }, 6);
  assert.deepEqual([along.x, along.y, along.kind, along.route.id], [40, 0, 'line', 'a']);
  assert.deepEqual(along.line, { x1: 0, y1: 0, x2: 100, y2: 0 });
  assert.equal(snapToRoutes([A, B], { x: 40, y: 8 }, 6), null);
});

test('a corner within the radius wins over a place along another route that is nearer', () => {
  const C = route('c', 'Route 3', [[96, -20], [96, 20]]);
  const hit = snapToRoutes([C, A], { x: 96, y: 2 }, 6);
  assert.equal(hit.kind, 'end', 'the corner of Route 1 at 4 pt beats Route 3 at 0 pt');
  assert.equal(hit.route.id, 'a');
});

test('the route being drawn never snaps to itself, except closing on a point it names', () => {
  assert.equal(snapToRoutes([A], { x: 50, y: 1 }, 6, { ignoreRoute: 'a' }), null);
  const own = snapToRoutes([A], { x: 3, y: 3 }, 6, { ignoreRoute: 'a', extraEnds: [{ x: 0, y: 0 }] });
  assert.deepEqual([own.x, own.y, own.kind, own.route], [0, 0, 'end', null]);
  assert.equal(snapToRoutes([A], { x: 50, y: 1 }, 6, { ignoreRoute: 'a', extraEnds: [{ x: 0, y: 0 }] }), null);
});

test('the radius is in page points, so it does not depend on the zoom or the paper size', () => {
  const small = snapToRoutes([A], { x: 100.5, y: 0.5 }, 1);
  assert.equal(small.kind, 'end');
  assert.equal(snapToRoutes([A], { x: 103, y: 3 }, 1), null);
});

test('the snap engine: routes only when asked, win over lines, work with no lines, obey the toggle', () => {
  const snap = createSnap({ extract: async () => new Float32Array([0, 0, 100, 0]) });
  snap.setRoutes(() => [A, B]);
  const near = { x: 40, y: 3 };
  assert.equal(snap.query(near, 6), null, 'no lines read and routes not asked for');
  assert.equal(snap.query(near, 6, { routes: true }).route.id, 'a');
  assert.equal(snap.query(near, 6, { routes: { ignoreRoute: 'a' } }), null);
  assert.equal(snap.query(near, 6, { routes: true, enabled: false }), null, 'Alt');
  snap.enabled = false;
  assert.equal(snap.query(near, 6, { routes: true }), null, 'the Snap toggle');
});
