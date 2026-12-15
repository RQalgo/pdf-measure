import { test } from 'node:test';
import assert from 'node:assert/strict';
import { classifyTurn, elbows } from '../../js/core/bends.js';

/** A route from [x, y] pairs; point ids are p0, p1, ... */
const route = (coords, bends = {}) => ({ points: coords.map(([x, y], i) => ({ id: `p${i}`, x, y })), bends });
const dir = (deg, len = 100) => [len * Math.cos((deg * Math.PI) / 180), len * Math.sin((deg * Math.PI) / 180)];
/** A route that goes 100 pt in a first direction, then turns by `turn` degrees and goes 100 more. */
function withTurn(turn) {
  const [dx, dy] = dir(turn);
  return route([[0, 0], [100, 0], [100 + dx, dy]]);
}

test('classification boundaries', () => {
  const kinds = [[0, 'none'], [14.99, 'none'], [15, '45'], [45, '45'], [67.5, '45'], [67.51, '90'], [90, '90'], [150, '90'], [150.01, 'none'], [179, 'none'], [180, 'none']];
  for (const [angle, kind] of kinds) {
    assert.equal(classifyTurn(angle), kind, `${angle}`);
    assert.equal(classifyTurn(-angle), kind, `-${angle}`);
  }
});

test('turns on a route follow the same boundaries and report the angle', () => {
  for (const [turn, kind] of [[10, 'none'], [20, '45'], [45, '45'], [60, '45'], [75, '90'], [90, '90'], [120, '90'], [160, 'none'], [-45, '45'], [-90, '90']]) {
    const e = elbows(withTurn(turn));
    const info = e.byPoint.get('p1');
    assert.equal(info.kind, kind, `${turn}`);
    assert.equal(info.auto, true);
    assert.ok(Math.abs(info.angle - Math.abs(turn)) < 1e-6, `${turn} gave ${info.angle}`);
    assert.equal(e.count90, kind === '90' ? 1 : 0);
    assert.equal(e.count45, kind === '45' ? 1 : 0);
  }
});

test('a doubling back is not an elbow', () => {
  const e = elbows(route([[0, 0], [100, 0], [0, 1]]));
  assert.equal(e.byPoint.get('p1').kind, 'none');
  assert.deepEqual([e.count90, e.count45], [0, 0]);
});

test('an L route and a stepped route', () => {
  const l = elbows(route([[0, 0], [0, 100], [200, 100]]));
  assert.deepEqual([l.count90, l.count45], [1, 0]);
  const stepped = elbows(route([[0, 0], [0, 100], [100, 100], [100, 200], [100, 300], [150, 350]]));
  assert.deepEqual([stepped.count90, stepped.count45], [2, 1]);
  assert.equal(stepped.byPoint.get('p3').kind, 'none', 'straight-on point');
  assert.equal(stepped.byPoint.size, 4);
});

test('endpoints and short routes never count', () => {
  for (const coords of [[], [[0, 0]], [[0, 0], [10, 10]]]) {
    const e = elbows(route(coords));
    assert.deepEqual([e.count90, e.count45, e.byPoint.size], [0, 0, 0]);
  }
  const e = elbows(route([[0, 0], [0, 100], [100, 100]]));
  assert.ok(!e.byPoint.has('p0') && !e.byPoint.has('p2'));
});

test('user corrections always win and are marked as not automatic', () => {
  const r = route([[0, 0], [0, 100], [100, 100], [100, 200], [200, 200]], { p1: '45', p2: 'none', p3: '90' });
  const e = elbows(r);
  assert.deepEqual([e.byPoint.get('p1').kind, e.byPoint.get('p2').kind, e.byPoint.get('p3').kind], ['45', 'none', '90']);
  assert.ok([...e.byPoint.values()].every((v) => v.auto === false));
  assert.deepEqual([e.count90, e.count45], [1, 1]);
  assert.ok(Math.abs(e.byPoint.get('p1').angle - 90) < 1e-9, 'real angle still reported');
  // a correction on a straight point adds an elbow; one on an endpoint is ignored
  const straight = elbows(route([[0, 0], [100, 0], [200, 0]], { p1: '90', p0: '90', p2: '45' }));
  assert.deepEqual([straight.count90, straight.count45], [1, 0]);
  assert.equal(elbows({ points: route([[0, 0], [0, 10], [10, 10]]).points }).count90, 1, 'bends may be missing');
});

test('several short segments forming one swept bend count as one elbow', () => {
  const pts = [[0, 0], [100, 0]];
  for (let a = 15; a <= 90; a += 15) { // 6 chords of 15 degrees each, 1 pt long
    const last = pts.at(-1);
    const [dx, dy] = dir(a, 1);
    pts.push([last[0] + dx, last[1] + dy]);
  }
  const last = pts.at(-1);
  pts.push([last[0], last[1] + 100]);
  const e = elbows(route(pts), { mergeWithinPt: 3 });
  assert.deepEqual([e.count90, e.count45], [1, 0]);
  const lead = [...e.byPoint.values()].filter((v) => v.kind !== 'none');
  assert.equal(lead.length, 1);
  assert.ok(Math.abs(lead[0].angle - 90) < 1e-6);
  // with merging off every 15 degree chord is its own 45
  const raw = elbows(route(pts), { mergeWithinPt: 0 });
  assert.ok(raw.count45 + raw.count90 > 1);
});

test('a small jog from imprecise clicking cancels out instead of counting twice', () => {
  const jog = route([[0, 0], [100, 0], [100, 2], [200, 2], [300, 2]]);
  const merged = elbows(jog, { mergeWithinPt: 3 });
  assert.deepEqual([merged.count90, merged.count45], [0, 0]);
  const unmerged = elbows(jog, { mergeWithinPt: 1 });
  assert.equal(unmerged.count90, 2, 'a 2 pt segment is long enough to be its own jog when the threshold is 1');
});

test('a diagonal 45 step made of two 45s is two elbows when the legs are long', () => {
  const e = elbows(route([[0, 0], [100, 0], [150, 50], [250, 50]]));
  assert.deepEqual([e.count90, e.count45], [0, 2]);
});

test('two 45s joined by a short segment merge into one 90', () => {
  const e = elbows(route([[0, 0], [100, 0], [101, 1], [101, 101]]), { mergeWithinPt: 3 });
  assert.deepEqual([e.count90, e.count45], [1, 0]);
  const apart = elbows(route([[0, 0], [100, 0], [101, 1], [101, 101]]), { mergeWithinPt: 1 });
  assert.deepEqual([apart.count90, apart.count45], [0, 2]);
});

test('the default merge distance is small', () => {
  const near = elbows(route([[0, 0], [100, 0], [100, 2], [100, 2.5], [200, 2.5]])); // tiny segments
  assert.equal(near.count90 + near.count45, 0);
  const far = elbows(route([[0, 0], [100, 0], [100, 20], [200, 20]])); // 20 pt step is a real jog
  assert.equal(far.count90, 2);
});

test('a user correction breaks a merge group', () => {
  const pts = [[0, 0], [100, 0], [101, 1], [101, 101]];
  const e = elbows(route(pts, { p2: 'none' }), { mergeWithinPt: 3 });
  assert.equal(e.byPoint.get('p2').kind, 'none');
  assert.equal(e.byPoint.get('p2').auto, false);
  assert.deepEqual([e.count90, e.count45], [0, 1], 'p1 stands alone as a 45');
});

test('duplicate points do not hide or double an elbow', () => {
  const e = elbows(route([[0, 0], [0, 100], [0, 100], [100, 100]]));
  assert.deepEqual([e.count90, e.count45], [1, 0]);
  const e2 = elbows(route([[0, 0], [0, 0], [0, 100], [100, 100], [100, 100], [100, 100]]));
  assert.deepEqual([e2.count90, e2.count45], [1, 0]);
  const allSame = elbows(route([[5, 5], [5, 5], [5, 5], [5, 5]]));
  assert.deepEqual([allSame.count90, allSame.count45], [0, 0]);
});

test('results are not cached: changing the route changes the answer', () => {
  const r = route([[0, 0], [0, 100], [100, 100]]);
  assert.equal(elbows(r).count90, 1);
  r.points[2] = { id: 'p2', x: 0, y: 200 };
  assert.equal(elbows(r).count90, 0);
});
