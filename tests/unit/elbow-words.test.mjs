import { test } from 'node:test';
import assert from 'node:assert/strict';
import { countsWords, elbowChange, elbowTotals, joinElbowNote, splitElbowNote } from '../../js/core/elbow-words.js';
import { mergeRoutes, splitRoute } from '../../js/core/route-edit.js';

const mk = (id, pts, prefix = id) => ({ id, name: id, color: '#000', scaleId: null, bends: {}, markers: [], points: pts.map(([x, y], i) => ({ id: `${prefix}${i}`, x, y })) });

test('counts in words', () => {
  assert.equal(countsWords({ count90: 0, count45: 0 }), 'none');
  assert.equal(countsWords({ count90: 1, count45: 2 }), '1 × 90° and 2 × 45°');
  assert.equal(elbowChange({ count90: 1, count45: 0 }, { count90: 0, count45: 2 }), 'Elbows: 1 × 90° before, 2 × 45° now.');
  assert.equal(elbowChange({ count90: 1, count45: 0 }, { count90: 1, count45: 0 }), null);
});

test('cutting a corner that was only an elbow says it is no longer counted', () => {
  const r = mk('r', [[0, 0], [100, 0], [100, 100], [200, 100]]);
  const out = splitRoute(r, 'r1');
  assert.equal(splitElbowNote(elbowTotals([r]), elbowTotals([out.first, out.second])), 'The 90° elbow at the cut is no longer counted.');
});

test('cutting a swept 90 into two 45s says what the count is now, never a negative number', () => {
  const r = mk('r', [[400, 400], [450, 400], [452, 401], [453, 403], [453, 440]]);
  const out = splitRoute(r, 'r3');
  const note = splitElbowNote(elbowTotals([r]), elbowTotals([out.first, out.second]));
  assert.doesNotMatch(note, /-\d/);
  assert.match(note, /^Elbows: 1 × 90° before, .* now\.$/);
});

test('a join that makes a corner says so', () => {
  const a = mk('a', [[0, 0], [100, 0]]);
  const b = mk('b', [[100, 0], [100, 80]]);
  const { route } = mergeRoutes(a, b);
  assert.equal(joinElbowNote(elbowTotals([a, b]), elbowTotals([route])), 'The join adds a 90° elbow.');
  const c = mk('c', [[140, 40], [240, 40]]);
  const diagonal = mergeRoutes(a, c, { join: 'straight' });
  assert.equal(joinElbowNote(elbowTotals([a, c]), elbowTotals([diagonal.route])), 'The join adds 2 × 45° elbows.');
  const straight = mergeRoutes(a, mk('d', [[100, 0], [200, 0]]));
  assert.equal(joinElbowNote(elbowTotals([a, mk('d', [[100, 0], [200, 0]])]), elbowTotals([straight.route])), null);
});
