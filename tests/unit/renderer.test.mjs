import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cullFilter } from '../../js/pdf/renderer.js';

// Boxes are fractions of the page, as PDF.js records them.
const boxes = (list) => ({
  isEmpty: (i) => list[i] === null,
  minX: (i) => list[i][0], minY: (i) => list[i][1], maxX: (i) => list[i][2], maxY: (i) => list[i][3],
});

test('the filter keeps operations that touch the canvas and drops the rest', () => {
  const f = cullFilter(boxes([[0.1, 0.1, 0.2, 0.2], [0.8, 0.8, 0.9, 0.9], null, [0.15, 0.7, 0.6, 0.95], [0.3, 0.3, 0.3, 0.3]]),
    { minX: 0, minY: 0, maxX: 0.5, maxY: 0.5 });
  assert.deepEqual([0, 1, 2, 3, 4].map(f), [true, false, false, false, true]);
});

test('an operation that only touches the edge of the canvas is kept', () => {
  const f = cullFilter(boxes([[0.5, 0.2, 0.6, 0.3]]), { minX: 0, minY: 0, maxX: 0.5, maxY: 0.5 });
  assert.equal(f(0), true);
});
