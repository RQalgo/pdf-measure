// Gaps where pipes cross on the paper without meeting: which pipe gets it, and where there is none.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { broken, crossingsOf } from '../../js/iso/crossings.js';
import { buildSheet } from '../../js/iso/sheet.js';
import { listOf } from './iso-helpers.mjs';

/** Rows as far as the depth needs them: a direction and the steps of each, joined as `parent` says. */
const of = (list) => ({ rows: list.map(([direction]) => ({ direction })), steps: list.map(([, n]) => n) });
/** Two drawn pipes that cross in the middle of both, at (10, 10). */
const CROSS = [{ rows: [0], a: [0, 10], b: [20, 10] }, { rows: [1], a: [10, 0], b: [10, 20] }];
const gapped = (out) => out.map((x) => x.gaps.length);

test('the pipe further from the viewer is broken, by 3 points each side', () => {
  // South is near, north is far: the second goes on from the end of the first, to the south or to the north.
  const south = of([['E', 2], ['S', 8]]);
  const out = crossingsOf(CROSS, south.rows, [null, 0], south.steps);
  assert.deepEqual(gapped(out), [1, 0]);
  assert.deepEqual(out[0].gaps, [[7, 13]]);
  assert.deepEqual(out[1].over, [[7, 13]]);
  const north = of([['E', 2], ['N', 40]]);
  assert.deepEqual(gapped(crossingsOf(CROSS, north.rows, [null, 0], north.steps)), [0, 1]);
});

test('what is higher is in front', () => {
  // A riser up and then a pipe that goes north: far in plan, but higher by more.
  const list = of([['E', 2], ['Up', 30], ['N', 2]]);
  const pipes = [CROSS[0], { rows: [2], a: [10, 0], b: [10, 20] }];
  assert.deepEqual(gapped(crossingsOf(pipes, list.rows, [null, 0, 1], list.steps)), [1, 0]);
});

test('of two parts that are not joined the later one is in front', () => {
  const list = of([['S', 9], ['N', 9]]);
  assert.deepEqual(gapped(crossingsOf(CROSS, list.rows, [null, null], list.steps)), [1, 0]);
  assert.deepEqual(gapped(crossingsOf([CROSS[1], CROSS[0]], list.rows, [null, null], list.steps)), [0, 1]);
});

test('no gap where pipes meet at an end, run along each other, or come within 2 points of an end', () => {
  const list = of([['E', 2], ['S', 8]]);
  const gaps = (b) => gapped(crossingsOf([CROSS[0], { rows: [1], ...b }], list.rows, [null, 0], list.steps));
  assert.deepEqual(gaps({ a: [20, 10], b: [20, 30] }), [0, 0], 'a corner');
  assert.deepEqual(gaps({ a: [10, 10], b: [10, 30] }), [0, 0], 'a tee');
  assert.deepEqual(gaps({ a: [5, 10], b: [25, 10] }), [0, 0], 'along each other');
  assert.deepEqual(gaps({ a: [1.5, 0], b: [1.5, 20] }), [0, 0], 'near the end of the other');
  assert.deepEqual(gaps({ a: [10, 9], b: [10, 30] }), [0, 0], 'near its own end');
  // Just past 2 points: the gap stops short of the end.
  assert.deepEqual(crossingsOf([CROSS[0], { rows: [1], a: [3, 0], b: [3, 20] }], list.rows, [null, 0], list.steps)[0].gaps, [[2, 6]]);
});

test('a broken pipe is drawn in the stretches beside its gaps', () => {
  assert.deepEqual(broken([0, 0], [20, 0], []), [[[0, 0], [20, 0]]]);
  assert.deepEqual(broken([0, 0], [20, 0], [[12, 14], [4, 10], [8, 11]]), [[[0, 0], [4, 0]], [[11, 0], [12, 0]], [[14, 0], [20, 0]]]);
});

/** East, north, back west and then south across the first pipe. */
const LOOP = listOf('1,G,A,E,10,100,,,Start', '2,G,A,N,5,100,,,', '3,G,A,W,5,100,,,', '4,G,A,S,20,100,,,');
const pipeLines = (sheet) => sheet.items.slice(sheet.under, sheet.over).filter((x) => x.type === 'line' && x.color === '#1a73e8');

test('the sheet breaks the pipe behind, keeps labels and counts, and leaves hidden pipes out of it', () => {
  const sheet = buildSheet(LOOP);
  assert.equal(pipeLines(sheet).length, 5, 'four pipes, one of them in two stretches');
  const whole = buildSheet(LOOP.slice(0, 3));
  assert.equal(pipeLines(whole).length, 3);
  assert.equal(pipeLines(buildSheet(LOOP, { hidden: [false, false, false, true] })).length, 3);
  assert.equal(sheet.labels.filter((l) => /m$/.test(l.text)).length, 4);
  // No arrow lies in a gap.
  const arrows = sheet.items.slice(sheet.under, sheet.over).filter((x) => x.type === 'polygon' && x.fill === '#1a73e8');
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
