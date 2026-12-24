// Gaps where pipes cross on the paper without meeting: which pipe gets it, and where there is none.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { broken, crossingsOf } from '../../js/iso/crossings.js';
import { buildSheet, PIPE } from '../../js/iso/sheet.js';
import { listOf } from './iso-helpers.mjs';

/** Rows as far as the depth needs them: a direction and the steps of each, joined as `parent` says. */
const of = (list) => ({ rows: list.map(([direction]) => ({ direction })), steps: list.map(([, n]) => n) });
/** Two drawn pipes that cross in the middle of both, at (10, 10). */
const CROSS = [{ rows: [0], a: [0, 10], b: [20, 10] }, { rows: [2], a: [10, 0], b: [10, 20] }];
/** The two are rows 0 and 2: joined through a row between them, so they share no point. */
const CHAIN = [null, 0, 1];
const then = (direction, n) => of([['E', 2], [direction, 1], [direction, n]]);
const gapped = (out) => out.map((x) => x.gaps.length);

test('the pipe further from the viewer is broken, by 3 points each side', () => {
  // South is near, north is far: the second goes on from the end of the first, to the south or to the north.
  const south = then('S', 8);
  const out = crossingsOf(CROSS, south.rows, CHAIN, south.steps);
  assert.deepEqual(gapped(out), [1, 0]);
  assert.deepEqual(out[0].gaps, [[7, 13]]);
  assert.deepEqual(out[1].over, [[7, 13]]);
  const north = then('N', 40);
  assert.deepEqual(gapped(crossingsOf(CROSS, north.rows, CHAIN, north.steps)), [0, 1]);
});

test('what is higher is in front', () => {
  // A riser up and then a pipe that goes north: far in plan, but higher by more.
  const list = of([['E', 2], ['Up', 30], ['N', 2]]);
  assert.deepEqual(gapped(crossingsOf(CROSS, list.rows, CHAIN, list.steps)), [1, 0]);
});

test('of two parts that are not joined the later one is in front', () => {
  const list = of([['S', 9], ['N', 1], ['N', 9]]);
  assert.deepEqual(gapped(crossingsOf(CROSS, list.rows, [null, null, null], list.steps)), [1, 0]);
  assert.deepEqual(gapped(crossingsOf([CROSS[1], CROSS[0]], list.rows, [null, null, null], list.steps)), [0, 1]);
});

test('no gap where pipes share a point, run along each other, or the one behind is within 2 points of its end', () => {
  const list = then('S', 8);
  const gaps = (b, parent = CHAIN) => gapped(crossingsOf([CROSS[0], { rows: [2], ...b }], list.rows, parent, list.steps));
  assert.deepEqual(gaps({ a: [20, 10], b: [20, 30] }, [null, 0, 0]), [0, 0], 'a corner');
  assert.deepEqual(gaps({ a: [10, 10], b: [10, 30] }, [null, 0, 0]), [0, 0], 'a tee partway along');
  assert.deepEqual(gaps({ a: [5, 10], b: [25, 10] }), [0, 0], 'along each other');
  // The other is in front here and ends near the pipe: only the one behind has to be clear of its ends.
  assert.deepEqual(gaps({ a: [1.5, 0], b: [1.5, 20] }), [0, 0], 'near the end of the one behind');
  // Just past 2 points: the gap stops short of the end.
  assert.deepEqual(crossingsOf([CROSS[0], { rows: [2], a: [3, 0], b: [3, 20] }], list.rows, CHAIN, list.steps)[0].gaps, [[2, 6]]);
});

test('a corner or joint of the pipe in front, right on the one behind, still breaks it; a shared point does not', () => {
  // The front pipe is two straight pipes (a change of size) that meet exactly over the other; neither shares a point with it.
  const list = of([['E', 2], ['S', 1], ['S', 4], ['S', 4]]);
  const front = [CROSS[0], { rows: [2], a: [10, 0], b: [10, 10] }, { rows: [3], a: [10, 10], b: [10, 20] }];
  const out = crossingsOf(front, list.rows, [null, 0, 1, 2], list.steps);
  assert.deepEqual(out.map((x) => x.gaps.length), [2, 0, 0]);
  assert.deepEqual(broken(front[0].a, front[0].b, out[0].gaps), [[[0, 10], [7, 10]], [[13, 10], [20, 10]]]);
  // The same joint behind: it is at its pipes' own ends, so nothing is broken there.
  const behind = of([['E', 2], ['N', 1], ['N', 4], ['N', 4]]);
  assert.deepEqual(crossingsOf(front, behind.rows, [null, 0, 1, 2], behind.steps).map((x) => x.gaps.length), [0, 0, 0]);
  // A row without length is no point of its own: what starts at its end shares the point it is at.
  const fitting = of([['E', 2], ['E', 0], ['S', 4]]);
  assert.deepEqual(crossingsOf([CROSS[0], { rows: [2], a: [10, 10], b: [10, 30] }], fitting.rows, CHAIN, fitting.steps).map((x) => x.gaps.length), [0, 0]);
});

test('a broken pipe is drawn in the stretches beside its gaps', () => {
  assert.deepEqual(broken([0, 0], [20, 0], []), [[[0, 0], [20, 0]]]);
  assert.deepEqual(broken([0, 0], [20, 0], [[12, 14], [4, 10], [8, 11]]), [[[0, 0], [4, 0]], [[11, 0], [12, 0]], [[14, 0], [20, 0]]]);
});

/** East, north, back west and then south across the first pipe. */
const LOOP = listOf('1,G,A,E,10,100,,,Start', '2,G,A,N,5,100,,,', '3,G,A,W,5,100,,,', '4,G,A,S,20,100,,,');
const pipeLines = (sheet) => sheet.items.slice(sheet.under, sheet.over).filter((x) => x.type === 'line' && x.color === PIPE);

test('the sheet breaks the pipe behind, keeps labels and counts, and leaves hidden pipes out of it', () => {
  const sheet = buildSheet(LOOP);
  assert.equal(pipeLines(sheet).length, 5, 'four pipes, one of them in two stretches');
  const whole = buildSheet(LOOP.slice(0, 3));
  assert.equal(pipeLines(whole).length, 3);
  assert.equal(pipeLines(buildSheet(LOOP, { hidden: [false, false, false, true] })).length, 3);
  assert.equal(sheet.labels.filter((l) => /m$/.test(l.text)).length, 4);
  // No arrow lies in a gap.
  const arrows = sheet.items.slice(sheet.under, sheet.over).filter((x) => x.type === 'polygon' && x.fill === PIPE && !x.stroke);
  assert.equal(arrows.length, 4);
  const ends = pipeLines(sheet).flatMap((l) => l.points);
  const loose = ends.filter((p) => !sheet.ends.some((e) => [e.a, e.b].some((q) => Math.hypot(p[0] - q[0], p[1] - q[1]) < 0.01)));
  assert.equal(loose.length, 2, 'the two edges of the one gap');
  const middle = [(loose[0][0] + loose[1][0]) / 2, (loose[0][1] + loose[1][1]) / 2];
  for (const a of arrows) {
    const [x, y] = [0, 1].map((k) => a.points.reduce((s, p) => s + p[k], 0) / a.points.length);
    assert.ok(Math.hypot(x - middle[0], y - middle[1]) > 5);
  }
});
