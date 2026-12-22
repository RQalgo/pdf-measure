import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { elbows } from '../../js/core/bends.js';
import { polylineLength } from '../../js/core/geometry.js';
import {
  appendPoint, carryBranches, chooseEnds, endPairs, insertPoint, joinedPoints, markerPosition, meetInMiddle, mergeRoutes, movePoint, movePoints, planMerge, prependPoint, pruneBends,
  removePoint, reverseRoute, splitRoute,
} from '../../js/core/route-edit.js';
import { routeFittings } from '../../js/core/junctions.js';

const route = (pts, extra = {}) => ({
  id: 'r1', name: 'Route 1', color: '#000', scaleId: null,
  points: pts.map(([x, y], i) => ({ id: `p${i}`, x, y })), bends: {}, markers: [], ...extra,
});
const near = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) <= eps, `${a} vs ${b}`);
const nearPt = (a, b, eps = 1e-9) => { near(a.x, b.x, eps); near(a.y, b.y, eps); };

describe('insertPoint', () => {
  test('adds a corner after the given point and leaves the input alone', () => {
    const r = route([[0, 0], [10, 0], [10, 10]]);
    const copy = structuredClone(r);
    const out = insertPoint(r, 0, { x: 4, y: 0 }, 'new');
    assert.deepEqual(out.points.map((p) => p.id), ['p0', 'new', 'p1', 'p2']);
    assert.deepEqual(r, copy);
    assert.throws(() => insertPoint(r, 2, { x: 0, y: 0 }), RangeError);
    assert.throws(() => insertPoint(r, -1, { x: 0, y: 0 }), RangeError);
  });

  test('a corner on the segment keeps every marker exactly where it was', () => {
    const r = route([[0, 0], [10, 0], [10, 10]], { markers: [
      { id: 'm1', kind: 'tee', pointId: 'p0', t: 0.2 },
      { id: 'm2', kind: 'valve', pointId: 'p0', t: 0.9 },
      { id: 'm3', kind: 'tee', pointId: 'p1', t: 0.5 },
    ] });
    const out = insertPoint(r, 0, { x: 5, y: 0 }, 'n');
    const at = (id) => markerPosition(out, out.markers.find((m) => m.id === id));
    nearPt(at('m1'), { x: 2, y: 0 });
    nearPt(at('m2'), { x: 9, y: 0 });
    nearPt(at('m3'), { x: 10, y: 5 });
    assert.equal(out.markers.find((m) => m.id === 'm1').pointId, 'p0');
    assert.equal(out.markers.find((m) => m.id === 'm2').pointId, 'n');
    assert.equal(out.markers.find((m) => m.id === 'm3').pointId, 'p1');
  });

  test('a corner dragged off the segment puts each marker on the nearest new segment', () => {
    const r = route([[0, 0], [10, 0]], { markers: [{ id: 'm1', kind: 'tee', pointId: 'p0', t: 0.1 }, { id: 'm2', kind: 'tee', pointId: 'p0', t: 0.9 }] });
    const out = insertPoint(r, 0, { x: 5, y: 8 }, 'n');
    assert.equal(out.markers[0].pointId, 'p0');
    assert.equal(out.markers[1].pointId, 'n');
    for (const m of out.markers) {
      assert.ok(m.t >= 0 && m.t <= 1);
      const pos = markerPosition(out, m);
      const orig = { x: m.id === 'm1' ? 1 : 9, y: 0 };
      assert.ok(Math.hypot(pos.x - orig.x, pos.y - orig.y) < 4, 'stays near its old place');
    }
  });

  test('bend corrections of other points survive', () => {
    const r = route([[0, 0], [10, 0], [10, 10], [20, 10]], { bends: { p1: '45', p2: 'none' } });
    assert.deepEqual(insertPoint(r, 1, { x: 10, y: 5 }).bends, { p1: '45', p2: 'none' });
  });
});

describe('removePoint', () => {
  test('refuses to leave fewer than two points or to remove an unknown point', () => {
    assert.throws(() => removePoint(route([[0, 0], [1, 1]]), 'p0'), /two points/);
    assert.throws(() => removePoint(route([[0, 0], [1, 1], [2, 2]]), 'nope'), /No point/);
  });

  test('removing a straight-through corner keeps markers at the same place', () => {
    const r = route([[0, 0], [5, 0], [10, 0]], { markers: [
      { id: 'a', kind: 'tee', pointId: 'p0', t: 0.5 },
      { id: 'b', kind: 'valve', pointId: 'p1', t: 0.5 },
    ] });
    const out = removePoint(r, 'p1');
    assert.deepEqual(out.points.map((p) => p.id), ['p0', 'p2']);
    nearPt(markerPosition(out, out.markers[0]), { x: 2.5, y: 0 });
    nearPt(markerPosition(out, out.markers[1]), { x: 7.5, y: 0 });
    assert.ok(out.markers.every((m) => m.pointId === 'p0'));
  });

  test('removing an elbow moves markers to the nearest spot on the shortcut', () => {
    const r = route([[0, 0], [10, 0], [10, 10]], { markers: [{ id: 'a', kind: 'tee', pointId: 'p1', t: 1 }] });
    const out = removePoint(r, 'p1');
    const pos = markerPosition(out, out.markers[0]);
    nearPt(pos, { x: 10, y: 10 }); // (10, 10) lies on the diagonal, which now ends there
  });

  test('removing an end drops the markers of the segment that goes with it', () => {
    const r = route([[0, 0], [10, 0], [10, 10]], { markers: [
      { id: 'a', kind: 'tee', pointId: 'p0', t: 0.5 },
      { id: 'b', kind: 'tee', pointId: 'p1', t: 0.5 },
    ] });
    assert.deepEqual(removePoint(r, 'p0').markers.map((m) => m.id), ['b']);
    assert.deepEqual(removePoint(r, 'p2').markers.map((m) => m.id), ['a']);
  });

  test('bends of the removed point go, and entries on points that become ends go too', () => {
    const r = route([[0, 0], [10, 0], [10, 10], [20, 10]], { bends: { p1: '90', p2: '45' } });
    assert.deepEqual(removePoint(r, 'p2').bends, { p1: '90' });
    assert.deepEqual(removePoint(r, 'p1').bends, { p2: '45' });
    assert.deepEqual(removePoint(route([[0, 0], [10, 0], [10, 10]], { bends: { p1: '90' } }), 'p2').bends, {}, 'p1 became an end');
    const longer = route([[0, 0], [10, 0], [10, 10], [20, 10], [20, 20]], { bends: { p1: '90', p2: '45', p3: 'none' } });
    assert.deepEqual(removePoint(longer, 'p2').bends, { p1: '90', p3: 'none' });
    assert.deepEqual(removePoint(longer, 'p4').bends, { p1: '90', p2: '45' });
  });
});

describe('movePoint, appendPoint, prependPoint', () => {
  test('movePoint keeps ids and markers along the segment', () => {
    const r = route([[0, 0], [10, 0], [10, 10]], { markers: [{ id: 'a', kind: 'tee', pointId: 'p0', t: 0.5 }] });
    const out = movePoint(r, 'p1', { x: 20, y: 0 });
    assert.deepEqual(out.points.map((p) => p.id), ['p0', 'p1', 'p2']);
    assert.deepEqual(out.points[1], { id: 'p1', x: 20, y: 0 });
    assert.deepEqual(out.markers, r.markers);
    assert.equal(r.points[1].x, 10);
    assert.throws(() => movePoint(r, 'zz', { x: 0, y: 0 }), RangeError);
  });

  test('append and prepend add at the ends and keep existing corrections', () => {
    const r = route([[0, 0], [10, 0], [10, 5]], { bends: { p1: '90' } });
    const a = appendPoint(r, { x: 10, y: 10 }, 'z');
    assert.deepEqual(a.points.map((p) => p.id), ['p0', 'p1', 'p2', 'z']);
    assert.deepEqual(a.bends, { p1: '90' });
    const b = prependPoint(r, { x: -5, y: 0 }, 'y');
    assert.deepEqual(b.points.map((p) => p.id), ['y', 'p0', 'p1', 'p2']);
    assert.ok(appendPoint(r, { x: 1, y: 1 }).points.at(-1).id, 'gets an id when none is given');
  });
});

describe('pruneBends', () => {
  test('keeps only inner points', () => {
    const r = route([[0, 0], [1, 0], [1, 1]], { bends: { p0: '90', p1: '90', p2: '45', gone: 'none' } });
    assert.deepEqual(pruneBends(r).bends, { p1: '90' });
  });
});

describe('removePoint and a fitting on the corner next to the end', () => {
  const base = () => route([[0, 0], [10, 0], [10, 10], [20, 10]]);
  test('removing the last corner moves a t = 0 fitting on the corner before it to the end of the segment before; others go', () => {
    const r = base();
    r.markers = [{ id: 'a', kind: 'tee', pointId: 'p2', t: 0 }, { id: 'b', kind: 'valve', pointId: 'p2', t: 0.5 }];
    const out = removePoint(r, 'p3');
    assert.deepEqual(out.markers, [{ id: 'a', kind: 'tee', pointId: 'p1', t: 1 }]);
    nearPt(markerPosition(out, out.markers[0]), { x: 10, y: 10 });
  });
  test('removing the first corner keeps a fitting on the corner after it', () => {
    const r = base();
    r.markers = [{ id: 'a', kind: 'tee', pointId: 'p1', t: 0 }, { id: 'b', kind: 'valve', pointId: 'p0', t: 0.5 }];
    assert.deepEqual(removePoint(r, 'p0').markers, [{ id: 'a', kind: 'tee', pointId: 'p1', t: 0 }]);
  });
});

// ---------------------------------------------------------------- split and merge


const len = (r) => polylineLength(r.points);
const fittingSpots = (r) => r.markers.map((m) => ({ id: m.id, ...markerPosition(r, m) })).sort((a, b) => a.id.localeCompare(b.id));

/** A small seeded random generator, so a failing case can be rerun. */
function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

function randomRoute(rand, { scaleId = 's1', prefix = 'p', id = 'r1' } = {}) {
  const n = 2 + Math.floor(rand() * 7);
  const pts = [];
  let x = rand() * 500;
  let y = rand() * 500;
  for (let i = 0; i < n; i++) {
    pts.push({ id: `${prefix}${i}`, x, y });
    const turn = [0, 0.5, 1, 2][Math.floor(rand() * 4)];
    x += (rand() < 0.5 ? 1 : -1) * (5 + rand() * 120);
    y += (rand() < 0.5 ? 1 : -1) * (turn ? 5 + rand() * 120 : 0);
  }
  const markers = [];
  const count = Math.floor(rand() * 6);
  for (let i = 0; i < count; i++) {
    const k = Math.floor(rand() * (n - 1));
    const t = [0, 1, rand(), rand()][Math.floor(rand() * 4)];
    markers.push({ id: `m${i}`, kind: rand() < 0.5 ? 'tee' : 'valve', pointId: `${prefix}${k}`, t });
  }
  return { id, name: 'Route 1', color: '#00a152', scaleId, points: pts, bends: {}, markers };
}

const counts = (r) => {
  const e = elbows(r);
  return { c90: e.count90, c45: e.count45, tees: r.markers.filter((m) => m.kind === 'tee').length, valves: r.markers.filter((m) => m.kind === 'valve').length };
};

describe('splitRoute', () => {
  const r = () => route([[0, 0], [100, 0], [100, 50], [200, 50]], { scaleId: 's1', markers: [
    { id: 'm1', kind: 'tee', pointId: 'p0', t: 0.5 },
    { id: 'm2', kind: 'valve', pointId: 'p1', t: 0 },
    { id: 'm3', kind: 'tee', pointId: 'p1', t: 0.5 },
    { id: 'm4', kind: 'valve', pointId: 'p2', t: 1 },
  ] });

  test('at a corner: lengths add up, the elbow is dropped and the fitting on the corner goes to the first part', () => {
    const out = splitRoute(r(), 'p1', { page: { routes: [r()] } });
    assert.equal(out.atCorner, true);
    assert.deepEqual(out.first.points.map((p) => p.id), ['p0', 'p1']);
    assert.equal(out.second.points.length, 3);
    assert.notEqual(out.second.points[0].id, 'p1');
    nearPt(out.second.points[0], { x: 100, y: 0 });
    near(len(out.first) + len(out.second), 250);
    assert.deepEqual(out.first.markers.map((m) => m.id).sort(), ['m1', 'm2']);
    assert.deepEqual(out.second.markers.map((m) => m.id).sort(), ['m3', 'm4']);
    assert.deepEqual(out.lost, { count90: 1, count45: 0 }, 'the 90 at the cut is no longer counted');
    assert.equal(elbows(out.first).count90 + elbows(out.second).count90, 1, 'the other elbow stays');
    nearPt(markerPosition(out.first, out.first.markers.find((m) => m.id === 'm2')), { x: 100, y: 0 });
  });

  test('first part keeps id, name, colour and scale; the second gets the next name and colour and the same scale', () => {
    const base = r();
    const out = splitRoute(base, 'p2', { page: { routes: [base] } });
    assert.equal(out.first.id, 'r1');
    assert.equal(out.first.name, 'Route 1');
    assert.equal(out.first.color, '#000');
    assert.notEqual(out.second.id, 'r1');
    assert.equal(out.second.name, 'Route 2');
    assert.notEqual(out.second.color, out.first.color);
    assert.equal(out.second.scaleId, 's1');
    assert.equal(splitRoute(base, 'p2', { id: 'chosen' }).second.id, 'chosen');
  });

  test('the name is the next free one on the page, not just the next after this route', () => {
    const base = r();
    const page = { routes: [base, { ...base, id: 'x', name: 'Route 7', color: '#00a152' }] };
    assert.equal(splitRoute(base, 'p1', { page }).second.name, 'Route 8');
  });

  test('mid segment: a fitting at the cut goes to the first part, the others stay where they were drawn', () => {
    const base = r();
    const out = splitRoute(base, { pointId: 'p0', t: 0.5 });
    assert.equal(out.atCorner, false);
    assert.deepEqual(out.first.markers.map((m) => m.id), ['m1']);
    assert.deepEqual(out.second.markers.map((m) => m.id).sort(), ['m2', 'm3', 'm4']);
    nearPt(markerPosition(out.first, out.first.markers[0]), { x: 50, y: 0 });
    const spots = [...fittingSpots(out.first), ...fittingSpots(out.second)].sort((a, b) => a.id.localeCompare(b.id));
    const was = fittingSpots(base);
    spots.forEach((s, i) => nearPt(s, was[i]));
    assert.deepEqual(out.lost, { count90: 0, count45: 0 });
    near(len(out.first), 50);
    near(len(out.second), 200);
  });

  test('splitting at an end does nothing', () => {
    assert.equal(splitRoute(r(), 'p0'), null);
    assert.equal(splitRoute(r(), 'p3'), null);
    assert.equal(splitRoute(r(), { pointId: 'p0', t: 0 }), null);
    assert.equal(splitRoute(r(), { pointId: 'p2', t: 1 }), null);
    assert.throws(() => splitRoute(r(), 'nope'), RangeError);
  });

  test('t of 1 is the next corner and t of 0 is this corner', () => {
    const a = splitRoute(r(), { pointId: 'p0', t: 1 });
    const b = splitRoute(r(), 'p1');
    assert.equal(a.atCorner, true);
    assert.deepEqual(a.first.points.map((p) => p.id), b.first.points.map((p) => p.id));
  });

  test('corrections stay with their corners', () => {
    const base = route([[0, 0], [100, 0], [100, 50], [200, 50], [200, 0], [300, 0]], { bends: { p2: 'none', p3: '45' } });
    const out = splitRoute(base, 'p3');
    assert.deepEqual(out.first.bends, { p2: 'none' });
    assert.deepEqual(out.second.bends, {});
    const out2 = splitRoute(base, { pointId: 'p0', t: 0.3 });
    assert.deepEqual(out2.second.bends, { p2: 'none', p3: '45' });
    assert.deepEqual(out2.first.bends, {});
  });

  test('the input is not changed', () => {
    const base = r();
    const copy = structuredClone(base);
    splitRoute(base, 'p1');
    splitRoute(base, { pointId: 'p1', t: 0.4 });
    assert.deepEqual(base, copy);
  });

  test('random routes: lengths add up exactly and every fitting is on exactly one part, where it was drawn', () => {
    const rand = rng(12345);
    for (let run = 0; run < 400; run++) {
      const base = randomRoute(rand);
      const k = Math.floor(rand() * (base.points.length - 1));
      const at = rand() < 0.4 ? base.points[k].id : { pointId: base.points[k].id, t: [0, 1, rand(), rand(), rand()][Math.floor(rand() * 5)] };
      const out = splitRoute(base, at);
      if (!out) {
        const id = typeof at === 'string' ? at : at.pointId;
        const t = typeof at === 'string' ? 0 : at.t;
        assert.ok((id === base.points[0].id && t === 0) || (id === base.points.at(-1).id) || (t === 1 && k === base.points.length - 2), `run ${run}: only an end gives null`);
        continue;
      }
      near(len(out.first) + len(out.second), len(base), 1e-9 * Math.max(1, len(base)));
      assert.equal(out.first.markers.length + out.second.markers.length, base.markers.length, `run ${run}: no fitting lost or doubled`);
      const was = fittingSpots(base);
      const now = [...fittingSpots(out.first), ...fittingSpots(out.second)].sort((a, b) => a.id.localeCompare(b.id));
      now.forEach((s, i) => nearPt(s, was[i], 1e-7));
      for (const part of [out.first, out.second]) {
        for (const m of part.markers) {
          const k2 = part.points.findIndex((p) => p.id === m.pointId);
          assert.ok(k2 >= 0 && k2 < part.points.length - 1, `run ${run}: a fitting sits on a segment of its own part`);
          assert.ok(m.t >= 0 && m.t <= 1);
        }
      }
    }
  });

  test('random routes: split then merge gives back the same length, fittings and elbow counts', () => {
    const rand = rng(777);
    for (let run = 0; run < 400; run++) {
      const base = randomRoute(rand);
      const k = Math.floor(rand() * (base.points.length - 1));
      const at = rand() < 0.5 ? base.points[k].id : { pointId: base.points[k].id, t: 0.05 + rand() * 0.9 };
      const out = splitRoute(base, at);
      if (!out) continue;
      const { route: back, added } = mergeRoutes(out.first, out.second);
      assert.equal(added, 0);
      near(len(back), len(base), 1e-9 * Math.max(1, len(base)));
      assert.deepEqual(counts(back), counts(base), `run ${run}`);
      const was = fittingSpots(base);
      const now = fittingSpots(back);
      assert.equal(now.length, was.length);
      now.forEach((s, i) => nearPt(s, was[i], 1e-7));
      assert.equal(back.id, base.id);
    }
  });
});

describe('reverseRoute', () => {
  test('keeps every fitting in the same place', () => {
    const base = route([[0, 0], [100, 0], [100, 50]], { markers: [
      { id: 'a', kind: 'tee', pointId: 'p0', t: 0.25 },
      { id: 'b', kind: 'valve', pointId: 'p1', t: 0.5 },
      { id: 'c', kind: 'tee', pointId: 'p1', t: 1 },
      { id: 'd', kind: 'tee', pointId: 'p0', t: 0 },
    ] });
    const back = reverseRoute(base);
    assert.deepEqual(back.points.map((p) => p.id), ['p2', 'p1', 'p0']);
    const spots = fittingSpots(back);
    const was = fittingSpots(base);
    spots.forEach((s, i) => nearPt(s, was[i]));
    assert.deepEqual(reverseRoute(back).markers.map((m) => [m.id, m.pointId]).sort(), base.markers.map((m) => [m.id, m.pointId]).sort());
  });
});

describe('mergeRoutes', () => {
  const a = () => route([[0, 0], [100, 0], [100, 50]], { id: 'A', name: 'Route 1', color: '#aa0000', scaleId: 's1', markers: [{ id: 'ma', kind: 'tee', pointId: 'p0', t: 0.5 }] });
  const b = (pts, extra = {}) => ({
    ...route(pts, { id: 'B', name: 'Route 2', color: '#0000aa', scaleId: 's1', ...extra }),
    points: pts.map(([x, y], i) => ({ id: `q${i}`, x, y })),
  });
  const bm = [{ id: 'mb', kind: 'valve', pointId: 'q0', t: 0.5 }, { id: 'mc', kind: 'tee', pointId: 'q1', t: 0.2 }];

  test('all four end combinations join where the ends touch, and keep every fitting where it was', () => {
    for (const aEnd of ['start', 'end']) {
      for (const bEnd of ['start', 'end']) {
        const A = a();
        const joinPt = aEnd === 'end' ? [100, 50] : [0, 0];
        const far = bEnd === 'start' ? [[...joinPt], [joinPt[0] + 80, joinPt[1] + 40], [joinPt[0] + 80, joinPt[1] + 90]] : [[joinPt[0] + 80, joinPt[1] + 90], [joinPt[0] + 80, joinPt[1] + 40], [...joinPt]];
        const B = b(far, { markers: bm });
        const out = mergeRoutes(A, B, { aEnd, bEnd });
        const label = `${aEnd}/${bEnd}`;
        assert.equal(out.added, 0, label);
        assert.equal(out.route.id, 'A', label);
        assert.equal(out.route.name, 'Route 1');
        assert.equal(out.route.color, '#aa0000');
        assert.equal(out.route.points.length, 5, `${label}: the touching ends are one corner`);
        near(len(out.route), len(A) + len(B), 1e-9);
        assert.equal(out.route.markers.length, 3, label);
        const was = [...fittingSpots(A), ...fittingSpots(B)].sort((x, y) => x.id.localeCompare(y.id));
        fittingSpots(out.route).forEach((s, i) => nearPt(s, was[i], 1e-9));
        for (const m of out.route.markers) {
          const k = out.route.points.findIndex((p) => p.id === m.pointId);
          assert.ok(k >= 0 && k < out.route.points.length - 1, label);
        }
      }
    }
  });

  test('ends a hair apart (under 0.5 pt) become one corner', () => {
    const out = mergeRoutes(a(), b([[100.3, 50.2], [200, 50]]));
    assert.equal(out.route.points.length, 4);
    assert.equal(out.added, 0);
  });

  test('a gap is refused unless a straight piece is asked for, and then its length is reported and added', () => {
    const B = b([[130, 90], [200, 90]]);
    assert.throws(() => mergeRoutes(a(), B), RangeError);
    const out = mergeRoutes(a(), B, { join: 'straight' });
    near(out.added, 50);
    assert.equal(out.route.points.length, 5);
    near(len(out.route), len(a()) + len(B) + 50);
  });

  test('refuses different scales and a route joined to itself', () => {
    assert.throws(() => mergeRoutes(a(), { ...b([[100, 50], [200, 50]]), scaleId: 's2' }), /different scales/);
    assert.throws(() => mergeRoutes(a(), { ...b([[100, 50], [200, 50]]), scaleId: null }), /different scales/);
    assert.throws(() => mergeRoutes(a(), a()), /itself/);
  });

  test('elbow corrections of both routes stay with their corners and the join corner is a real elbow', () => {
    const A = route([[0, 0], [100, 0], [100, 50]], { id: 'A', scaleId: 's1', bends: { p1: 'none' } });
    const B = { ...route([[100, 50], [150, 50], [150, 0]], { id: 'B', scaleId: 's1', bends: { p1: '45' } }), points: [[100, 50], [150, 50], [150, 0]].map(([x, y], i) => ({ id: `q${i}`, x, y })), bends: { q1: '45' } };
    const out = mergeRoutes(A, B);
    assert.deepEqual(out.route.bends, { q1: '45', p1: 'none' });
    const e = elbows(out.route);
    assert.equal(e.count90, 1, 'the join corner (a 90) is counted; the two corrected ones are 0 and a 45');
    assert.equal(e.count45, 1);
  });
});

describe('choosing the ends to join', () => {
  const A = route([[0, 0], [100, 0]], { id: 'A' });
  const B = { ...route([[0, 0], [100, 0]], { id: 'B' }), points: [{ id: 'q0', x: 160, y: 0 }, { id: 'q1', x: 300, y: 0 }] };

  test('endPairs is nearest first', () => {
    const pairs = endPairs(A, B);
    assert.deepEqual([pairs[0].aEnd, pairs[0].bEnd], ['end', 'start']);
    near(pairs[0].gap, 60);
    assert.equal(pairs.length, 4);
  });

  test('the nearest pair is the default and pointing near an end picks that end', () => {
    assert.deepEqual(pick(null), ['end', 'start']);
    assert.deepEqual(pick({ x: 90, y: 3 }), ['end', 'start']);
    assert.deepEqual(pick({ x: 290, y: 3 }), ['end', 'end']);
    assert.deepEqual(pick({ x: 4, y: 3 }), ['start', 'start']);
    assert.deepEqual(pick({ x: 200, y: 40 }), ['end', 'start'], 'far from every end');
    function pick(pt) {
      const c = chooseEnds(A, B, pt, 12);
      return [c.aEnd, c.bEnd];
    }
  });

  test('an end touching the middle of the other route is a branch', () => {
    const T = { ...route([[0, 0], [100, 0]], { id: 'T' }), points: [{ id: 't0', x: 50, y: 0 }, { id: 't1', x: 50, y: 80 }] };
    assert.equal(meetInMiddle(A, T, 1), true);
    assert.equal(meetInMiddle(T, A, 1), true);
    assert.equal(meetInMiddle(A, B, 1), false);
    const end = { ...route([[0, 0], [100, 0]], { id: 'E' }), points: [{ id: 'e0', x: 100, y: 0 }, { id: 'e1', x: 100, y: 80 }] };
    assert.equal(meetInMiddle(A, end, 1), false, 'meeting at an end is not a branch');
  });
});

describe('planMerge', () => {
  const page = { scales: [{ id: 's1', n: 100 }, { id: 's2', n: 75 }], activeScaleId: 's1' };
  const A = route([[0, 0], [100, 0]], { id: 'A', name: 'Route 1', scaleId: 's1' });
  const B = (pts, extra = {}) => ({ ...route(pts, { id: 'B', name: 'Route 2', scaleId: 's1', ...extra }), points: pts.map(([x, y], i) => ({ id: `q${i}`, x, y })) });
  const options = { radiusPt: 10, tolPt: 3 };

  test('two own scales with the same ratio can be joined, and different ratios cannot', () => {
    const p = { scales: [{ id: 's1', n: 100 }, { id: 's2', n: 75 }, { id: 's3', n: 75 }, { id: 's4', n: 60 }], activeScaleId: 's1' };
    const a = { ...A, scaleId: 's2' };
    const b = B([[100, 0], [100, 50]], { scaleId: 's3' });
    assert.equal(planMerge(p, a, b, options).ok, true);
    assert.equal(mergeRoutes(a, b, { page: p }).route.scaleId, 's2');
    assert.throws(() => mergeRoutes(a, b), /different scales/, 'without the page, only the same entry counts');
    assert.equal(planMerge(p, a, B([[100, 0], [100, 50]], { scaleId: 's4' }), options).ok, false);
    assert.throws(() => mergeRoutes(a, B([[100, 0], [100, 50]], { scaleId: 's4' }), { page: p }), /different scales/);
  });

  test('touching ends and a gap are both fine and say which', () => {
    assert.deepEqual(planMerge(page, A, B([[100, 0], [100, 50]]), options), { ok: true, aEnd: 'end', bEnd: 'start', gap: 0, touching: true });
    const gap = planMerge(page, A, B([[130, 0], [200, 0]]), options);
    assert.equal(gap.ok, true);
    assert.equal(gap.touching, false);
    near(gap.gap, 30);
  });

  test('different scales are refused with both routes and what each uses, and a missing scale says which route has none', () => {
    const two = planMerge(page, A, B([[100, 0], [100, 50]], { scaleId: 's2' }), options);
    assert.equal(two.ok, false);
    assert.match(two.reason, /^Route 1 uses the page scale \(1:100\) and Route 2 has its own scale \(1:75\), so they can’t be joined into one length\. Give both the same scale first, with Scale for this route in the route\u2019s breakdown\.$/);
    assert.match(planMerge(page, B([[0, 0], [5, 0]], { scaleId: 's2' }), A, options).reason, /^Route 2 has its own scale \(1:75\) and Route 1 uses the page scale \(1:100\)/);
    const none = planMerge(page, A, B([[100, 0], [100, 50]], { scaleId: null }), options);
    assert.match(none.reason, /^Route 2 has no scale and Route 1 does/);
    const first = planMerge(page, { ...A, scaleId: null }, B([[100, 0], [100, 50]]), options);
    assert.match(first.reason, /^Route 1 has no scale and Route 2 does/);
    assert.equal(planMerge(page, { ...A, scaleId: null }, B([[100, 0], [100, 50]], { scaleId: null }), options).ok, true, 'two routes with no scale are the same');
  });

  test('a branch is refused unless the chosen ends touch', () => {
    const branch = B([[50, 0], [50, 80]]);
    const out = planMerge(page, A, branch, options);
    assert.equal(out.ok, false);
    assert.match(out.reason, /^These meet in the middle, so they can’t be one continuous line\. The totals already add them together\.$/);
    assert.equal(planMerge(page, A, B([[100, 0], [100, 80]]), options).ok, true);
  });
});

describe('review fixes', () => {
  const mk = (id, pts, prefix) => ({ ...route(pts, { id, scaleId: 's1' }), points: pts.map(([x, y], i) => ({ id: `${prefix}${i}`, x, y })) });

  test('a pair of ends that touches is used whatever the pointer is near, so a short piece is never laid back over its neighbour', () => {
    const A = mk('A', [[0, 0], [400, 0], [400, 100]], 'a');
    const B = mk('B', [[400, 100], [520, 100]], 'b'); // 120 long; its far end is 120 away
    // The pointer is right at B's far end, inside any pick zone, but A's end and B's start touch.
    const pick = chooseEnds(A, B, { x: 520, y: 100 }, 40);
    assert.deepEqual([pick.aEnd, pick.bEnd, pick.gap], ['end', 'start', 0]);
  });

  test('when two pairs touch (a closed loop) the pair nearest the pointer wins', () => {
    const A = mk('A', [[0, 0], [100, 0], [100, 100]], 'a');
    const B = mk('B', [[100, 100], [0, 100], [0, 0]], 'b');
    assert.deepEqual([chooseEnds(A, B, { x: 100, y: 100 }, 20).aEnd, chooseEnds(A, B, { x: 100, y: 100 }, 20).bEnd], ['end', 'start']);
    assert.deepEqual([chooseEnds(A, B, { x: 0, y: 0 }, 20).aEnd, chooseEnds(A, B, { x: 0, y: 0 }, 20).bEnd], ['start', 'end']);
  });

  test('with nothing touching, the pick zone around an end is at most a third of that route', () => {
    const A = mk('A', [[0, 0], [500, 0]], 'a');
    const B = mk('B', [[560, 0], [590, 0]], 'b'); // 30 long: its zone is 10, not 40
    // 25 from B's far end, which is outside its zone, so the nearest pair (A end, B start) is kept.
    const pick = chooseEnds(A, B, { x: 565, y: 0 }, 40);
    assert.deepEqual([pick.aEnd, pick.bEnd], ['end', 'start']);
    const near = chooseEnds(A, B, { x: 588, y: 0 }, 40);
    assert.deepEqual([near.aEnd, near.bEnd], ['end', 'end'], 'inside the zone the end that was pointed at is chosen');
  });

  test('closing ends a hair apart reports the change in length', () => {
    const A = mk('A', [[0, 0], [100, 0]], 'a');
    const B = mk('B', [[100.3, 0.2], [100.3, 60]], 'b');
    const out = mergeRoutes(A, B);
    near(out.closedBy, polylineLength(out.route.points) - polylineLength(A.points) - polylineLength(B.points), 1e-12);
    assert.ok(Math.abs(out.closedBy) > 0.1);
    assert.equal(mergeRoutes(A, mk('B2', [[100, 0], [100, 60]], 'c')).closedBy, 0);
  });

  test('a branch is judged by touching within the tolerance given, so pipes 12 pt apart are only a gap', () => {
    const A = mk('A', [[0, 0], [300, 0]], 'a');
    const B = mk('B', [[100, 12], [100, 80]], 'b');
    assert.equal(meetInMiddle(A, B, 1), false);
    assert.equal(planMerge({ scales: [] }, A, B, { radiusPt: 10, tolPt: 1 }).ok, true);
    assert.equal(meetInMiddle(A, mk('C', [[100, 0.8], [100, 80]], 'c'), 1), true);
  });
});

describe('joinedPoints and movePoints', () => {
  const r = (id, pts) => ({ ...route(pts), id, points: pts.map(([x, y], i) => ({ id: `${id}${i}`, x, y })) });
  const main = () => r('a', [[0, 0], [100, 0], [100, 100]]);
  const ids = (page, routeId, pointId) => joinedPoints(page, routeId, pointId).map((j) => j.pointId);
  const moved = (page, routeId, pointId, pt) => movePoints(page, [{ routeId, pointId }, ...joinedPoints(page, routeId, pointId)], pt);

  test('a branch end on a corner moves with it, from either route, and nothing else does', () => {
    const page = { routes: [main(), r('b', [[100, 0], [200, 0]]), r('c', [[0, 50], [50, 50]])] };
    const copy = structuredClone(page);
    assert.deepEqual(ids(page, 'a', 'a1'), ['b0']);
    assert.deepEqual(ids(page, 'b', 'b0'), ['a1']);
    const out = moved(page, 'a', 'a1', { x: 120, y: -20 });
    assert.deepEqual(out.map((x) => x.id), ['a', 'b']);
    assert.deepEqual([out[0].points[1], out[1].points[0]].map((p) => [p.x, p.y]), [[120, -20], [120, -20]]);
    assert.deepEqual(page, copy);
  });

  test('two corners, and three ends at one place', () => {
    assert.deepEqual(ids({ routes: [main(), r('b', [[50, -50], [100, 0], [150, 50]])] }, 'a', 'a1'), ['b1']);
    const ends = { routes: [r('a', [[0, 0], [100, 0]]), r('b', [[100, 0], [200, 0]]), r('c', [[100, 80], [100, 0]])] };
    assert.deepEqual(ids(ends, 'b', 'b0'), ['a1', 'c1']);
  });

  test('the two ends of a closed loop move together, dragged or joined to', () => {
    const loop = r('l', [[0, 0], [50, 0], [50, 50], [0, 0]]);
    const page = { routes: [loop, r('b', [[0, 0], [-50, 0]])] };
    assert.deepEqual(ids(page, 'l', 'l0'), ['l3', 'b0']);
    assert.deepEqual(ids(page, 'l', 'l3'), ['l0', 'b0']);
    assert.deepEqual(ids(page, 'b', 'b0'), ['l0', 'l3']);
    assert.deepEqual(ids(page, 'l', 'l1'), []);
    const [out] = moved({ routes: [loop] }, 'l', 'l3', { x: 5, y: 5 });
    assert.deepEqual([out.points[0].x, out.points[0].y, out.points[3].x, out.points[3].y], [5, 5, 5, 5]);
  });

  test('an end in the middle of a segment is no shared corner', () => {
    const page = { routes: [main(), r('b', [[50, 0], [50, 80]])] };
    assert.deepEqual(ids(page, 'b', 'b0'), []);
  });

  test('0.9 pt away joins and ends up exactly equal; 1.1 pt away stays; a corner of two close points keeps its shape', () => {
    const page = { routes: [main(), r('b', [[100.9, 0], [200, 0]]), r('c', [[101.1, 0], [200, 50]]), r('d', [[99.2, 0], [100.3, 0], [100, -90]])] };
    assert.deepEqual(ids(page, 'a', 'a1'), ['b0', 'd0', 'd1']);
    const out = moved(page, 'a', 'a1', { x: 7, y: 8 });
    assert.deepEqual(out.map((x) => x.id), ['a', 'b', 'd']);
    assert.deepEqual(out[1].points[0], { id: 'b0', x: 7, y: 8 });
    const [d0, d1] = out[2].points;
    assert.deepEqual([d1.x, d1.y], [7, 8]);
    assert.ok(Math.abs(d0.x - 5.9) < 1e-9 && d0.y === 8, 'still 1.1 pt before the other');
  });

  test('a route that passes the place twice moves there both times', () => {
    const twice = r('a', [[0, 0], [100, 0], [200, 0], [200, 100], [100, 100], [100, 0]]);
    const page = { routes: [twice, r('b', [[100, 0], [100, -50]])] };
    assert.deepEqual(ids(page, 'b', 'b0'), ['a1', 'a5']);
    assert.deepEqual(ids(page, 'a', 'a5'), ['a1', 'b0']);
  });

  test('dragging one of two close points of a route leaves its neighbour', () => {
    const page = { routes: [r('a', [[0, 0], [99.6, 0], [100, 0.7], [100, 100]]), r('b', [[100, 0], [200, 0]])] };
    assert.deepEqual(ids(page, 'a', 'a1'), ['b0']);
    assert.deepEqual(ids(page, 'b', 'b0'), ['a1', 'a2']);
  });

  test('routes of other pages are not looked at', () => {
    const pages = [{ routes: [main()] }, { routes: [r('b', [[100, 0], [200, 0]])] }];
    assert.deepEqual(ids(pages[0], 'a', 'a1'), []);
    assert.deepEqual(moved(pages[0], 'a', 'a1', { x: 1, y: 1 }).map((x) => x.id), ['a']);
  });
});

describe('carryBranches', () => {
  const r = (id, pts) => ({ ...route(pts), id, points: pts.map(([x, y], i) => ({ id: `${id}${i}`, x, y })) });
  const xy = (x) => x.points.map((p) => [p.x, p.y].map((v) => Math.round(v * 1e6) / 1e6));
  const main = () => r('a', [[0, 0], [100, 0], [100, 100]]);
  const drag = (page, id, pt, routeId = 'a') => carryBranches(page, movePoints(page, [{ routeId, pointId: id }], pt), [{ routeId, pointId: id }]);

  test('a branch partway along a moved pipe keeps its share of the length, its other end stays and the tee is still counted', () => {
    const page = { routes: [main(), r('b', [[25, 0], [25, -60]]), r('c', [[50, 80], [50, 0]]), r('d', [[300, 0], [300, 50]])] };
    const copy = structuredClone(page);
    const out = drag(page, 'a1', { x: 100, y: 40 });
    assert.deepEqual(out.map((x) => x.id), ['a', 'b', 'c']);
    assert.deepEqual(xy(out[1]), [[25, 10], [25, -60]]);
    assert.deepEqual(xy(out[2]), [[50, 80], [50, 20]]);
    assert.deepEqual(page, copy);
    assert.equal(routeFittings({ routes: out }, out[0]).teesStraight, routeFittings(page, page.routes[0]).teesStraight);
  });

  test('a branch on a piece that did not move stays exactly, and so does one that only runs along the pipe or stops short of it', () => {
    const page = { routes: [r('a', [[0, 0], [100, 0], [100, 100], [200, 100]]), r('b', [[150, 100.4], [150, 160]]), r('c', [[20, 0], [60, 0]]), r('d', [[50, 1.5], [50, 60]])] };
    assert.deepEqual(drag(page, 'a0', { x: 0, y: 50 }).map((x) => x.id), ['a']);
  });

  test('a branch 0.6 pt off the pipe keeps that distance; the close points at its end move together', () => {
    const page = { routes: [main(), r('b', [[50, 0.6], [50.4, 0.9], [50.4, 60]])] };
    assert.deepEqual(xy(drag(page, 'a0', { x: 0, y: 20 })[1]), [[50, 10.6], [50.4, 10.9], [50.4, 60]]);
  });

  test('an end just beside a dragged corner, too far from it to share it, follows as well', () => {
    const page = { routes: [main(), r('b', [[99.1, -0.9], [99.1, -60]])] };
    const out = drag(page, 'a1', { x: 140, y: 40 });
    assert.deepEqual(out.map((x) => x.id), ['a', 'b']);
    assert.equal(routeFittings({ routes: out }, out[0]).teesStraight + routeFittings({ routes: out }, out[0]).teesBranch, 1);
  });

  test('branches of a branch follow, and two pipes that both move give one place', () => {
    const page = { routes: [r('c', [[50, 40], [90, 40]]), r('b', [[50, 0], [50, 80]]), main()] };
    const out = drag(page, 'a0', { x: 0, y: 20 });
    assert.deepEqual(out.map((x) => x.id), ['a', 'b', 'c']);
    assert.deepEqual(xy(out[1]), [[50, 10], [50, 80]]);
    assert.deepEqual(xy(out[2]), [[50, 45], [90, 40]]);
  });

  test('the dragged end itself is not pulled back, a loop stays closed, and a ring of routes ends', () => {
    const page = { routes: [main(), r('b', [[50, 0], [50, 60]])] };
    assert.deepEqual(drag(page, 'b0', { x: 70, y: 10 }, 'b').map(xy), [[[70, 10], [50, 60]]]);
    const loop = { routes: [main(), r('l', [[50, 0], [80, -40], [20, -40], [50, 0]])] };
    const l = drag(loop, 'a0', { x: 0, y: 20 })[1];
    assert.deepEqual([xy(l)[0], xy(l)[3]], [[50, 10], [50, 10]]);
    const ring = { routes: [r('a', [[0, 0], [60, 0]]), r('b', [[50, -10], [50, 60]]), r('c', [[60, 50], [0, 50]]), r('d', [[10, 60], [10, 0]])] };
    ring.routes[0].points[1].x = 50; // a ends on b, b's other end is free, c starts past b, d ends on a
    for (const x of drag(ring, 'a0', { x: 0, y: 30 })) for (const p of x.points) assert.ok(Number.isFinite(p.x) && Math.abs(p.y) < 200);
  });

  test('a new corner pulled out of a pipe takes the branches on both sides of it along', () => {
    const page = { routes: [main(), r('b', [[25, 0], [25, -60]]), r('c', [[75, 0], [75, -60]])] };
    const out = carryBranches(page, [insertPoint(page.routes[0], 0, { x: 50, y: 40 }, 'new')]);
    assert.deepEqual(out.slice(1).map((x) => xy(x)[0]), [[25, 20], [75, 20]]);
    const end = carryBranches(page, [insertPoint(page.routes[0], 0, { x: -30, y: 40 }, 'new')]);
    for (const x of end) for (const p of x.points) assert.ok(Number.isFinite(p.x) && Number.isFinite(p.y));
  });
});
