import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chooseSnap, snapToRoutes } from '../../js/snap/routes.js';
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
  assert.equal(snapToRoutes([A], { x: 50, y: 1 }, 6, { ignoreRoutes: ['a'] }), null);
  const own = snapToRoutes([A], { x: 3, y: 3 }, 6, { ignoreRoutes: ['a'], extraEnds: [{ x: 0, y: 0 }] });
  assert.deepEqual([own.x, own.y, own.kind, own.route], [0, 0, 'end', null]);
  assert.equal(snapToRoutes([A], { x: 50, y: 1 }, 6, { ignoreRoutes: ['a'], extraEnds: [{ x: 0, y: 0 }] }), null);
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
  assert.equal(snap.query(near, 6, { routes: { ignoreRoutes: ['a'] } }), null);
  assert.equal(snap.query(near, 6, { routes: true, enabled: false }), null, 'Alt');
  snap.enabled = false;
  assert.equal(snap.query(near, 6, { routes: true }), null, 'the Snap toggle');
});

/** An engine with drawing lines, routes and a page that has been read. */
async function engineWith(lines, routes) {
  const snap = createSnap({ extract: async () => Float32Array.from(lines) });
  snap.setPage('d', 0, { getViewport: () => ({ width: 1000, height: 1000 }) });
  await snap.whenReady();
  snap.setRoutes(() => routes);
  return snap;
}

test('a pointer on a drawn pipe next to a traced route keeps its own pipe (the route is 12 pt away, radius 50 pt)', async () => {
  const traced = route('a', 'Route 1', [[100, 100], [400, 100]]);
  const snap = await engineWith([100, 112, 400, 112], [traced]);
  for (const x of [150, 250, 330]) {
    const hit = snap.query({ x, y: 112 }, 50, { routes: true });
    assert.equal(hit.y, 112, `x ${x}: stays on the pipe under the pointer`);
    assert.equal(hit.route, undefined);
  }
  // Between them, nearer the route (4 pt) than the drawn pipe (8 pt), it goes to the route.
  const off = snap.query({ x: 250, y: 104 }, 50, { routes: true });
  assert.equal(off.route.id, 'a');
});

test('the nearer of a route and a drawing line wins, the route with a bonus of at most 2 px of 10', () => {
  const traced = route('a', 'Route 1', [[0, 0], [100, 0]]);
  const hit = (x, y, kind = 'line') => ({ x, y, kind });
  const along = snapToRoutes([traced], { x: 50, y: 4 }, 10);
  // drawing line 5 away, route 4 away: the route.
  assert.equal(chooseSnap({ x: 50, y: 4 }, 10, along, hit(50, 9), [traced]), along);
  // drawing line 3.5 away, route 4 away: the bonus is 2 (of 10), but at most half the route distance: the route costs 2.
  assert.equal(chooseSnap({ x: 50, y: 4 }, 10, along, hit(50, 7.5), [traced]), along);
  // drawing line 1.5 away, route 4 away: the line.
  assert.equal(chooseSnap({ x: 50, y: 4 }, 10, along, hit(50, 5.5), [traced]).y, 5.5);
  assert.equal(chooseSnap({ x: 50, y: 4 }, 10, null, hit(50, 5.5), [traced]).y, 5.5);
  assert.equal(chooseSnap({ x: 50, y: 4 }, 10, along, null, [traced]), along);
});

test('a drawn end or crossing that lies on the route wins over the plain place along it, and lands exactly on the route', () => {
  const main = route('a', 'Route 1', [[0, 0], [100, 0]]);
  const pointer = { x: 70, y: 2 }; // 20 along from the drawn T at (50, 0)
  const along = snapToRoutes([main], pointer, 30);
  assert.equal(along.kind, 'line');
  const tee = chooseSnap(pointer, 30, along, { x: 50, y: 0.4, kind: 'cross' }, [main]);
  assert.deepEqual([tee.x, tee.y, tee.kind, tee.route.id], [50, 0, 'cross', 'a']);
  // A drawn crossing that is not on the route does not take over.
  assert.equal(chooseSnap(pointer, 30, along, { x: 50, y: 6, kind: 'cross' }, [main]).route.id, 'a');
});
