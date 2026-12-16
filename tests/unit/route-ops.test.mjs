import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lengthWords, lostWords } from '../../js/ui/route-ops.js';

test('the elbow lost at a cut is named, or nothing is said', () => {
  assert.equal(lostWords({ count90: 1, count45: 0 }), 'The 90° elbow at the cut is no longer counted.');
  assert.equal(lostWords({ count90: 0, count45: 1 }), 'The 45° elbow at the cut is no longer counted.');
  assert.equal(lostWords({ count90: 1, count45: 1 }), 'The 90° elbow and the 45° elbow at the cut are no longer counted.');
  assert.equal(lostWords({ count90: 2, count45: 0 }), '2 90° elbows at the cut are no longer counted.');
  assert.equal(lostWords({ count90: 0, count45: 0 }), null);
});

test('a gap is worded in metres with the route scale, and in paper millimetres without one', () => {
  const page = { scales: [{ id: 's1', n: 100 }] };
  assert.equal(lengthWords(page, { scaleId: 's1' }, (1200 / 100 / 25.4) * 72 * 100 / 100), '1.20 m');
  assert.equal(lengthWords(page, { scaleId: null }, 72), '25.4 mm on paper');
});
