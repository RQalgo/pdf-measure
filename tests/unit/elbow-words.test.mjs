import { test } from 'node:test';
import assert from 'node:assert/strict';
import { countsWords, elbowChange, elbowTotals as totalsOf, joinElbowNote, splitElbowNote, teeChange, teeCountsWords, teeTotals } from '../../js/core/elbow-words.js';
import { mergeRoutes, splitRoute } from '../../js/core/route-edit.js';

/** The elbows of some routes, each alone on a page. */
const elbowTotals = (routes) => totalsOf({ routes }, routes.map((r) => r.id));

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

test('tee words: before and after, in the two kinds', () => {
  assert.equal(teeCountsWords({ teesStraight: 0, teesBranch: 0 }), 'none');
  assert.equal(teeCountsWords({ teesStraight: 2, teesBranch: 1 }), '2 tees (straight) and 1 tee (branch)');
  assert.equal(teeChange({ teesStraight: 1, teesBranch: 0 }, { teesStraight: 1, teesBranch: 0 }), null);
  assert.equal(teeChange({ teesStraight: 1, teesBranch: 0 }, { teesStraight: 0, teesBranch: 0 }), 'Tees: 1 tee (straight) before, none now.');
  const a = { id: 'a', name: 'Route 1', scaleId: null, bends: {}, markers: [], points: [{ id: 'p0', x: 0, y: 0 }, { id: 'p1', x: 100, y: 0 }] };
  const b = { id: 'b', name: 'Route 2', scaleId: null, bends: {}, markers: [], points: [{ id: 'q0', x: 50, y: 0 }, { id: 'q1', x: 50, y: 50 }] };
  assert.deepEqual(teeTotals({ routes: [a, b] }), { teesStraight: 1, teesBranch: 0 });
});
