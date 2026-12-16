import { test } from 'node:test';
import assert from 'node:assert/strict';
import { closedWords, lengthWords } from '../../js/ui/route-ops.js';

test('a gap is worded in metres with the route scale, and in paper millimetres without one', () => {
  const page = { scales: [{ id: 's1', n: 100 }] };
  assert.equal(lengthWords(page, { scaleId: 's1' }, (1200 / 100 / 25.4) * 72 * 100 / 100), '1.20 m');
  assert.equal(lengthWords(page, { scaleId: null }, 72), '25.4 mm on paper');
});

test('closing a gap is mentioned only when the length shown changes', () => {
  const page = { scales: [{ id: 's1', n: 200 }] };
  const route = { scaleId: 's1' };
  assert.equal(closedWords(page, { route, closedBy: 0 }), '');
  assert.equal(closedWords(page, { route, closedBy: 0.001 }), '');
  assert.match(closedWords(page, { route, closedBy: 10 }), /^Closing up the small gap adds 0\.\d\d m\.$/);
  assert.match(closedWords(page, { route, closedBy: -10 }), /takes off/);
});
