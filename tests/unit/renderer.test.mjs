import { test } from 'node:test';
import assert from 'node:assert/strict';
import { OP, cullFilter, mayBeSkipped, strokeExtent } from '../../js/pdf/renderer.js';

// Boxes are fractions of the page, as PDF.js records them.
const boxes = (list) => ({
  isEmpty: (i) => list[i] === null,
  minX: (i) => list[i][0], minY: (i) => list[i][1], maxX: (i) => list[i][2], maxY: (i) => list[i][3],
});
const path = (op = OP.stroke) => [op, [[]], [0, 0, 1, 1]];
const list = (ops) => ({ fnArray: ops.map((o) => o[0]), argsArray: ops.map((o) => o[1] ?? null) });
const BOUNDS = { minX: 0, minY: 0, maxX: 0.5, maxY: 0.5 };

test('only painting operations may be skipped', () => {
  const l = list([
    [OP.constructPath, path(OP.stroke)], [OP.constructPath, path(OP.fillStroke)], [OP.shadingFill], [OP.paintImageXObject], [OP.paintInlineImageXObject],
    [OP.constructPath, path(28)], // a path that only sets a clip
    [OP.save], [OP.restore], [OP.transform, [1, 0, 0, 1, 0, 0]], [OP.setGState, [[]]], [OP.beginAnnotation], [OP.endAnnotation],
    [OP.paintFormXObjectBegin], [OP.paintFormXObjectEnd], [OP.beginGroup], [OP.endGroup], [44], [83], [89], [90],
  ]);
  const skippable = l.fnArray.map((_, i) => mayBeSkipped(l, i));
  assert.deepEqual(skippable, [true, true, true, true, true, ...Array(15).fill(false)]);
});

test('a path painted right after a clip is never skipped, because it applies the clip', () => {
  const l = list([[OP.clip], [OP.constructPath, path(OP.fill)], [OP.constructPath, path(OP.fill)]]);
  assert.deepEqual([1, 2].map((i) => mayBeSkipped(l, i)), [false, true]);
});

test('the filter keeps state, and drops painting that misses the canvas', () => {
  const l = list([[OP.constructPath, path()], [OP.constructPath, path()], [OP.save], [OP.constructPath, path()], [OP.constructPath, path()], [OP.transform, [1, 0, 0, 1, 0, 0]]]);
  const f = cullFilter(boxes([[0.1, 0.1, 0.2, 0.2], [0.8, 0.8, 0.9, 0.9], null, null, [0.5, 0.2, 0.6, 0.3], null]), () => BOUNDS);
  assert.deepEqual([0, 1, 2, 3, 4, 5].map((i) => f(i, l)), [true, false, true, false, true, true]);
});

test('bounds are asked for once, with the operator list', () => {
  const l = list([[OP.constructPath, path()], [OP.constructPath, path()]]);
  let asked = 0;
  const f = cullFilter(boxes([[0, 0, 0.1, 0.1], [0, 0, 0.1, 0.1]]), (given) => { asked += 1; assert.equal(given, l); return BOUNDS; });
  f(0, l);
  f(1, l);
  assert.equal(asked, 1);
});

test('stroke extent: half the line width, under the transform and with mitres', () => {
  const stroke = [OP.constructPath, path()];
  assert.equal(strokeExtent(list([[OP.setLineWidth, [40]], [OP.setMiterLimit, [1]], stroke])), 40 * Math.SQRT2 / 2);
  assert.equal(strokeExtent(list([[OP.setLineWidth, [10]], [OP.setMiterLimit, [4]], stroke])), 20, 'mitre limit 4');
  // zoom of a cm counts, and is undone by restore
  assert.equal(strokeExtent(list([[OP.setMiterLimit, [2]], [OP.save], [OP.transform, [3, 0, 0, 1, 0, 0]], [OP.setLineWidth, [2]], stroke, [OP.restore], [OP.setLineWidth, [1]], stroke])), 6);
  // filled-and-stroked paths and graphics-state line widths count too
  assert.equal(strokeExtent(list([[OP.setGState, [[['LW', 30], ['ML', 2]]]], [OP.constructPath, path(OP.fillStroke)]])), 30);
  assert.equal(strokeExtent(list([[OP.setLineWidth, [99]], [OP.constructPath, path(OP.fill)]])), 0, 'a fill has no stroke');
  assert.equal(strokeExtent(list([[OP.paintFormXObjectBegin, [[2, 0, 0, 2, 0, 0]]], [OP.setLineWidth, [1]], stroke, [OP.paintFormXObjectEnd]])), 10);
  assert.equal(strokeExtent({ fnArray: [OP.setLineWidth], argsArray: [] }), Infinity, 'unreadable lists disable culling');
});
