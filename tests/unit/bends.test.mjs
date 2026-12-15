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

test('a diagonal 45 step made of two 45s is two elbows when the legs are long', () => {
  const e = elbows(route([[0, 0], [100, 0], [150, 50], [250, 50]]));
  assert.deepEqual([e.count90, e.count45], [0, 2]);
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

/** Route with a 2 pt middle segment between two corners; `second` is the direction (degrees) of the segment after it. */
function pair(first, second) {
  const rad = (d) => (d * Math.PI) / 180;
  const p0 = [0, 0];
  const p1 = [100, 0];
  const p2 = [100 + 2 * Math.cos(rad(first)), 2 * Math.sin(rad(first))];
  const p3 = [p2[0] + 100 * Math.cos(rad(second)), p2[1] + 100 * Math.sin(rad(second))];
  return [p0, p1, p2, p3];
}
const counts = (r, o) => { const e = elbows(r, o); return [e.count90, e.count45]; };

test('two fittings close together are both counted, whatever the directions', () => {
  assert.deepEqual(counts(route(pair(90, 0))), [2, 0], '90 left then 90 right');
  assert.deepEqual(counts(route(pair(90, 180))), [2, 0], 'a U: 90 then 90 the same way');
  assert.deepEqual(counts(route(pair(45, 90))), [0, 2], 'two 45s the same way');
  assert.deepEqual(counts(route(pair(45, 0))), [0, 2], 'a 45 offset');
  assert.deepEqual(counts(route(pair(-45, 0))), [0, 2], 'an offset the other way');
  assert.deepEqual(counts(route([[0, 0], [100, 0], [100, 2], [102, 2], [102, 102]])), [3, 0], 'three alternating 90s');
  // two 45s are never read as one 90 even with a huge merge distance
  assert.deepEqual(counts(route(pair(45, 90)), { mergeWithinPt: 50 }), [0, 2]);
});

/** A corner of `turn` degrees, a middle segment of `len` pt, a second corner of the same turn, then 100 pt. */
function twoTurns(turn, len = 2) {
  const rad = (d) => (d * Math.PI) / 180;
  const a = [100 + len * Math.cos(rad(turn)), len * Math.sin(rad(turn))];
  return route([[0, 0], [100, 0], a, [a[0] + 100 * Math.cos(rad(2 * turn)), a[1] + 100 * Math.sin(rad(2 * turn))]]);
}

test('a swept bend of small turns the same way is one elbow', () => {
  const pts = [[0, 0], [100, 0]];
  for (let a = 15; a <= 90; a += 15) { // six chords, each turning 15 degrees
    const [x, y] = pts.at(-1);
    pts.push([x + Math.cos((a * Math.PI) / 180), y + Math.sin((a * Math.PI) / 180)]);
  }
  pts.push([pts.at(-1)[0], pts.at(-1)[1] + 100]);
  const r = route(pts);
  const e = elbows(r);
  assert.deepEqual([e.count90, e.count45], [1, 0]);
  const lead = [...e.byPoint.entries()].filter(([id, v]) => v.lead === id && v.kind !== 'none');
  assert.equal(lead.length, 1);
  assert.ok(Math.abs(lead[0][1].angle - 90) < 1e-6, 'angle is the total turn');
  assert.deepEqual([...e.byPoint.values()].map((v) => v.group.length), [6, 6, 6, 6, 6, 6, 1], 'the straight point after the bend is its own group');
  const off = elbows(r, { mergeWithinPt: 0.6 });
  assert.ok(off.count45 + off.count90 > 1, 'with merging off every chord is its own corner');
});

test('opposite turns never cancel and turns of 40 degrees or more never merge', () => {
  assert.deepEqual(counts(route([[0, 0], [100, 0], [100, 2], [200, 2]])), [2, 0], 'a small jog is two elbows');
  assert.deepEqual(counts(twoTurns(30)), [0, 1], '30 + 30 is one 45... judged as 60');
  assert.equal(elbows(twoTurns(30)).byPoint.get('p1').angle.toFixed(6), '60.000000');
  assert.deepEqual(counts(twoTurns(39)), [1, 0], '39 + 39 = 78 is one 90');
  assert.deepEqual(counts(twoTurns(40)), [0, 2], '40 and 40 stay two 45s');
  assert.deepEqual(counts(twoTurns(45)), [0, 2]);
  assert.equal(elbows(twoTurns(30, 3)).byPoint.get('p1').group.length, 2, 'a 3 pt segment still joins');
  assert.equal(elbows(twoTurns(30, 3.5)).byPoint.get('p1').group.length, 1, '3.5 pt does not');
});

test('stray points within 0.5 pt are one click, including beside the ends', () => {
  assert.deepEqual(counts(route([[0, 0], [100, 0], [100.2, 0.2]])), [0, 0], 'stray point at the end');
  assert.deepEqual(counts(route([[0, 0], [0, 100], [100, 100], [100.2, 100.3]])), [1, 0], 'after a real 90');
  assert.deepEqual(counts(route([[0.2, 0.3], [0, 0], [100, 0], [100, 100]])), [1, 0], 'at the start');
  const e = elbows(route([[0, 0], [100, 0], [100.2, 0.2], [100.3, 0.1], [100, 100]]));
  assert.deepEqual([e.count90, e.count45], [1, 0], 'a cluster in the middle is one corner');
  assert.deepEqual(e.byPoint.get('p1').group, ['p1', 'p2', 'p3']);
  assert.equal(counts(route([[0, 0], [100, 0], [100, 0.6], [200, 0.6]])).join(), '2,0', '0.6 pt is a real segment');
  assert.equal(counts(route([[0, 0], [100, 0], [100, 0.4], [200, 0.4]])).join(), '0,0', '0.4 pt is noise');
});

test('a correction on any point of a group decides the whole group and leaves neighbours alone', () => {
  const swept = route([[0, 0], [100, 0], [101, 0.5], [101.5, 1.5], [101.5, 101.5]]);
  const base = elbows(swept);
  const total = base.count90 + base.count45;
  assert.equal(total, 1);
  const leadId = base.byPoint.get('p1').lead;
  for (const id of ['p1', 'p2', 'p3']) {
    const none = elbows({ ...swept, bends: { [id]: 'none' } });
    assert.deepEqual([none.count90, none.count45], [0, 0], `none on ${id}`);
    assert.equal(none.byPoint.get(id).auto, false);
    const ninety = elbows({ ...swept, bends: { [id]: '90' } });
    assert.deepEqual([ninety.count90, ninety.count45], [1, 0], `90 on ${id}`);
    assert.equal(ninety.byPoint.get(leadId).kind, '90');
  }
  // the lead's own correction wins over another point's
  const both = elbows({ ...swept, bends: { p1: '45', [leadId]: 'none' } });
  assert.deepEqual([both.count90, both.count45], [0, 0]);
  // neighbours outside the group are untouched
  const jog = route(pair(90, 0));
  assert.deepEqual(counts({ ...jog, bends: { p1: 'none' } }), [1, 0]);
  assert.deepEqual(counts({ ...jog, bends: { p1: '45' } }), [1, 1]);
  assert.deepEqual(counts({ ...jog, bends: { p2: '45' } }), [1, 1]);
});

test('every counted elbow can be drawn once from byPoint', () => {
  const r = route([[0, 0], [100, 0], [100, 100], [101, 101], [101.5, 102.5], [101.5, 200], [300, 200]]);
  const e = elbows(r);
  const drawn = [...e.byPoint.entries()].filter(([id, v]) => v.lead === id && v.kind !== 'none');
  assert.equal(drawn.length, e.count90 + e.count45);
  for (const [id, v] of e.byPoint) assert.ok(v.group.includes(id) && v.group.includes(v.lead));
});
