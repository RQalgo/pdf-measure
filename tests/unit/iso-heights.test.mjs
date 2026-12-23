// Riser lengths from floor levels and from other risers. All rows here are invented.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addRows, checks, join, moveFloor, newState, riserHeights, rowsOf, setFfl, setLength } from '../../js/iso/model.js';
import { listOf } from './iso-helpers.mjs';

const load = (...lines) => addRows(newState(), listOf(...lines), 'typed');
const risers = (state) => state.pieces.filter((p) => p.kind === 'riser');
const floor = (state, name) => state.floors.find((f) => f.name === name).id;
const ffl = (state, levels) => Object.entries(levels).reduce((s, [name, level]) => setFfl(s, floor(s, name), level), state);
/** The length of each riser pipe in the list, typed or found. */
const lengths = (state) => rowsOf(state).rows.filter((r) => r.floor === 'Riser').map((r) => r.length);
const shown = (state) => Object.fromEntries([...riserHeights(state).ffls].map(([id, level]) => [state.floors.find((f) => f.id === id).name, level]));
const texts = (state) => checks(state).map((c) => c.text);

/** A route on A, a riser up to B, a route there, and a riser back down to a second route on A. */
const upAndDown = (up = '') => load('1,A,P,E,4,100,,,Pump', `2,Riser,,Up,${up},100,,,`, '3,B,Q,E,4,100,,,', '4,Riser,,Down,,100,,,', '5,A,R,E,4,100,,,');

test('a second riser between the same two floors takes the typed length of the first', () => {
  assert.deepEqual(lengths(upAndDown()), [null, null]);
  const state = upAndDown(4.2);
  assert.deepEqual(lengths(state), [4.2, 4.2]);
  // It is found, not stored, so it follows what is typed; a typed length wins, and clearing it goes back.
  const [first, second] = risers(state).map((r) => r.pipes[0].id);
  assert.equal(risers(state)[1].pipes[0].length, null);
  assert.deepEqual(lengths(setLength(state, first, 5)), [5, 5]);
  const own = setLength(state, second, 6);
  assert.deepEqual(lengths(own), [4.2, 6]);
  assert.deepEqual(lengths(setLength(own, second, null)), [4.2, 4.2]);
  assert.ok(!texts(state).some((t) => t.includes('blank')), texts(state).join());
});

test('typed lengths that disagree give nothing', () => {
  const state = load('1,A,P,E,4,100,,,', '2,Riser,,Up,4,100,,,', '3,B,Q,E,4,100,,,', '4,Riser,,Down,5,100,,,', '5,A,R,E,4,100,,,', '6,Riser,,Up,,100,,,', '7,B,S,E,4,100,,,');
  assert.deepEqual(lengths(state), [4, 5, null]);
  assert.deepEqual(lengths(setLength(state, risers(state)[1].pipes[0].id, 4.004)), [4, 4.004, 4]);
});

test('two levels give the height; a level follows from one level and a riser', () => {
  const state = ffl(upAndDown(), { A: -3.5, B: 0.6 });
  assert.deepEqual(lengths(state), [4.1, 4.1]);
  // Levels win over a typed length elsewhere between the two.
  assert.deepEqual(lengths(ffl(upAndDown(9), { A: 0, B: 3 })), [9, 3]);
  assert.deepEqual(shown(ffl(upAndDown(3), { A: 10 })), { B: 13 });
  assert.deepEqual(shown(ffl(upAndDown(3), { B: 1 })), { A: -2 });
  assert.deepEqual(shown(state), {});
});

test('heights are added up along a chain, fewest links first', () => {
  const state = load('1,A,P,E,4,100,,,', '2,Riser,,Up,4,100,,,', '3,B,Q,E,4,100,,,', '4,Riser,,Up,5,100,,,', '5,C,R,E,4,100,,,',
    '6,A,S,E,4,100,,,Start', '7,Riser,,Up,,100,,,', '8,C,T,E,4,100,,,');
  assert.deepEqual(lengths(state), [4, 5, 9]);
  assert.deepEqual(shown(ffl(state, { A: 1 })), { B: 5, C: 10 });
});

test('a level against the order of the floors gives nothing, and two typed ones are said', () => {
  // Typed levels sort the floors, so only a floor moved against them afterwards can be out of order.
  const sorted = ffl(upAndDown(), { A: 3, B: 2.5 });
  const state = moveFloor(sorted, floor(sorted, 'A'), 0);
  assert.deepEqual(lengths(state), [null, null]);
  assert.ok(texts(state).includes('A (FFL 3.00) is below B (FFL 2.50) in the list.'), texts(state).join());
  // A level that would follow but lies on the wrong side of a typed one is not shown.
  const three = load('1,A,P,E,4,100,,,', '2,Riser,,Up,10,100,,,', '3,B,Q,E,4,100,,,', '4,Riser,,Up,,100,,,', '5,C,R,E,4,100,,,');
  assert.deepEqual(shown(ffl(three, { A: 0, C: 5 })), {});
  assert.deepEqual(lengths(ffl(three, { A: 0, C: 5 })), [10, null]);
  assert.equal(setFfl(state, floor(state, 'A'), NaN), state);
});

test('pipes of a riser between the same floors share one height; only a single blank one is filled in', () => {
  const rows = (a, b) => load('1,A,P,E,4,100,,,', `2,Riser,,Up,${a},100,Tee,N,`, `3,Riser,,Up,${b},100,,,`, '4,B,Q,E,4,100,,,');
  assert.deepEqual(lengths(ffl(rows(1.5, ''), { A: 0, B: 4 })), [1.5, 2.5]);
  assert.deepEqual(lengths(ffl(rows('', ''), { A: 0, B: 4 })), [null, null]);
  assert.deepEqual(lengths(ffl(rows(4, ''), { A: 0, B: 4 })), [4, null]);
  // Found lengths are to a centimetre.
  assert.deepEqual(lengths(ffl(rows(1.1, ''), { A: 0, B: 4.3 })), [1.1, 3.2]);
  // All typed, the two make the pair that another riser learns from.
  const other = addRows(rows(1.5, 2), listOf('1,A,R,E,4,100,,,', '2,Riser,,Up,,100,,,', '3,B,S,E,4,100,,,'), 'more');
  assert.deepEqual(lengths(other), [1.5, 2, 3.5]);
});

test('a join says whether the riser it made has a known length', () => {
  const state = load('1,A,P,E,4,100,,,Pump', '2,B,Q,E,4,100,,,Start');
  const [p, q] = state.pieces;
  const target = { pipe: p.pipes[0].id, at: 'end' };
  assert.equal(join(state, q.id, 'start', target).riserKnown, false);
  const known = join(ffl(state, { A: 0, B: 3 }), q.id, 'start', target);
  assert.ok(known.riser && known.riserKnown);
});
