import assert from 'node:assert/strict';
import { test } from 'node:test';
import { findArrows, findLeaders, grainOf, joinLines } from '../../js/core/size-lines.js';

const flat = (...lines) => new Float32Array(lines.flat());
const rows = (data, n) => Array.from({ length: data.length / n }, (_, i) => [...data.subarray(i * n, i * n + n)].map((v) => Math.round(v * 100) / 100));
/** An arrowhead with its tip at (x, y), pointing along (ux, uy). */
const head = (x, y, ux, uy, c = 0) => {
  const [bx, by] = [x - 6 * ux, y - 6 * uy];
  const [l, r] = [[bx - uy, by + ux], [bx + uy, by - ux]];
  return [[x, y, ...l, 0.3, c], [...l, ...r, 0.3, c], [...r, x, y, 0.3, c]];
};

test('a line chopped into pieces and a dashed line each become one line', () => {
  const chopped = Array.from({ length: 50 }, (_, i) => [i * 0.4, i * 0.2, (i + 1) * 0.4, (i + 1) * 0.2, 0.3, 7]);
  const dashed = Array.from({ length: 10 }, (_, i) => [100, 10 * i, 100, 10 * i + 8, 0.3, 7]);
  assert.deepEqual(rows(joinLines(flat(...chopped, ...dashed)), 6), [[0, 0, 20, 10, 0.3, 7], [100, 0, 100, 98, 0.3, 7]]);
});

test('lines of another colour or thickness, corners, curves and wide gaps are not joined', () => {
  const kept = [[0, 0, 10, 0, 0.3, 7], [10, 0, 20, 0, 0.3, 8], [20, 0, 30, 0, 0.6, 8], [30, 0, 30, 10, 0.6, 8], [30, 20, 30, 30, 0.6, 8]];
  assert.equal(joinLines(flat(...kept)).length / 6, 5);
  const arc = Array.from({ length: 45 }, (_, i) => [i, i + 1].flatMap((k) => [100 + 30 * Math.cos(k / 28.6), 100 + 30 * Math.sin(k / 28.6)]).concat(0.3, 7));
  assert.ok(joinLines(flat(...arc)).length / 6 > 10, 'an arc stays a curve');
});

test('arrowheads are found once, outlined and filled; other triangles are not', () => {
  const equal = [[0, 0, 10, 0, 1, 0], [10, 0, 5, 8.66, 1, 0], [5, 8.66, 0, 0, 1, 0]];
  assert.deepEqual(rows(findArrows(flat(...head(50, 50, 1, 0), ...head(50, 50, 1, 0), ...equal)), 5), [[50, 50, 44, 50, 0]]);
});

test('a bent leader is followed from the arrow to its loose end, from the tip or from the base', () => {
  const [tip, base] = [[[50, 50, 20, 50, 0.3, 0]], [[44, 50, 20, 50, 0.3, 0]]];
  for (const first of [tip, base]) {
    const lines = flat(...first, [20, 50, 20, 90, 0.3, 0], [20, 90, 8, 90, 0.3, 0], [20, 90, 20, 99, 0.3, 5], ...head(50, 50, 1, 0));
    assert.deepEqual(rows(findLeaders(lines, findArrows(lines)), 5), [[50, 50, 8, 90, 0]]);
  }
});

test('the step coordinates are rounded to is recognised', () => {
  const at = (step) => flat(...Array.from({ length: 200 }, (_, i) => [i * 7.317, i * 3.129, i * 2.953, i * 5.771].map((v) => Math.round(v / step) * step).concat(1, 0)));
  assert.equal(grainOf(at(0.12)), 0.12);
  assert.equal(grainOf(at(0.0001)), 0);
});
