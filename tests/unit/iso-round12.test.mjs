// Round 12: stubs at tees under reversing.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addRows, freeze, newState, reverse, rowsOf } from '../../js/iso/model.js';
import { layoutRows } from '../../js/iso/layout.js';
import { drawingOf } from '../../js/iso/model-base.js';
import { readPipeList, writePipeList } from '../../js/iso/pipe-list.js';
import { listOf, randomLists } from './iso-helpers.mjs';

const load = (...lines) => addRows(newState(), listOf(...lines), 'a.csv');

/** Every pipe as its two points, whichever way it runs: joined routes on a tee stay where they are. */
function pipesOf(state) {
  const { rows, squares, roots } = drawingOf(state);
  return layoutRows(rows, { squares, roots }).at.map(({ start, end }) => [String(start), String(end)].sort().join(' ')).sort();
}

/** The stubs and dots of a sheet, by where they are; a dot has no way. */
function marks(state) {
  const { rows, squares, roots } = drawingOf(state);
  return layoutRows(rows, { squares, roots }).symbols.filter((s) => s.type === 'stub' || s.type === 'dot')
    .map((s) => `${s.type} ${s.at}${s.type === 'stub' ? ` ${s.direction}` : ''}`).sort();
}

test('a branch straight on where the route turns at a tee is a stub, either way the flow goes', () => {
  const state = freeze(load('1,A,P,N,4,100,Tee,N,Start', '2,A,P,E,4,100,,,'));
  assert.equal(marks(state).length, 1);
  assert.match(marks(state)[0], /^stub .* N$/);
  assert.deepEqual(marks(reverse(state, state.pieces[0].id).state), marks(state));
});

test('a branch back along the pipe or the way the route goes on is a dot; at a free end straight on is a stub', () => {
  const type = (...lines) => marks(load(...lines))[0].split(' ')[0];
  assert.equal(type('1,A,P,N,4,100,Tee,S,Start', '2,A,P,E,4,100,,,'), 'dot');
  assert.equal(type('1,A,P,N,4,100,Tee,E,Start', '2,A,P,E,4,100,,,'), 'dot');
  assert.equal(type('1,A,P,N,4,100,Tee,,Start', '2,A,P,E,4,100,,,'), 'dot');
  assert.equal(type('1,A,P,N,4,100,Tee,N,Start'), 'stub');
});

test('reversing any route leaves the same stubs and dots at the same places', () => {
  let tried = 0;
  for (const list of randomLists(1200, 12)) {
    // One floor and one name, so that routes are long and have tees at their corners.
    const rows = list.map((row) => (row.floor === 'Riser' ? row : { ...row, floor: 'B1', route: '' }));
    if (readPipeList(writePipeList(rows)).errors.length) continue;
    const state = freeze(addRows(newState(), rows, 'a.csv'));
    for (const piece of state.pieces) {
      const out = reverse(state, piece.id);
      if (out.message || !marks(state).length) continue;
      tried += 1;
      assert.deepEqual(marks(out.state), marks(state), `${piece.id}\n${writePipeList(rowsOf(state).rows)}`);
      assert.deepEqual(pipesOf(out.state), pipesOf(state), piece.id);
    }
  }
  assert.ok(tried > 100, `only ${tried}`);
});
