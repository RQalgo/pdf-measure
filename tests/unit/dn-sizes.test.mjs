import assert from 'node:assert/strict';
import { test } from 'node:test';
import { completeDn, DN_SIZES, fillBlanks, nearestDn } from '../../js/core/dn-sizes.js';
import { isDn } from '../../js/core/model.js';

test('a number becomes the nearest size, halfway the larger; a slip is refused', () => {
  assert.deepEqual([25, 63, 110, 45, 90, 10, 160, 1300].map(nearestDn), [25, 65, 100, 50, 100, 15, 150, 1200]);
  assert.deepEqual([9, 1301, 65.5, NaN, -50].map(nearestDn), [null, null, null, null, null]);
  assert.ok(DN_SIZES.every((dn) => isDn(dn) && nearestDn(dn) === dn));
});

test('what is typed is completed to a usual size, or to one already in use; a size is left as it is', () => {
  assert.deepEqual(['1', '2', '3', '4', '5', '6', '8', '10', '12', '30'].map((t) => completeDn(t)), [100, 25, 32, 40, 50, 65, 80, 100, 125, 300]);
  assert.deepEqual([completeDn('1', [150, 100]), completeDn('2', [150, 200])], [150, 200]);
  assert.deepEqual(['25', '15', '', '0', 'a', '11', '99'].map((t) => completeDn(t)), [null, null, null, null, null, null, null]);
});

test('blanks are filled from above, the first ones from below', () => {
  assert.deepEqual(fillBlanks([null, 100, null, null, 80, null]), [100, 100, 100, 100, 80, 80]);
  assert.deepEqual(fillBlanks([null, null]), [null, null]);
});
