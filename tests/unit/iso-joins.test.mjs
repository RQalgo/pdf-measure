// What joining, moving and removing must not lose: typed lengths shared by a join, risers made by one, pumps and
// fittings, the table's path and drawn lengths. All rows here are invented.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  PATH_LOST, addRows, endsOf, freeze, join, moveEnd, moveFloor, newState, removeFloor, removePiece, reverse, rowsOf, setEndItem,
  setFfl, setLength, setPath, unjoin,
} from '../../js/iso/model.js';
import { listOf } from './iso-helpers.mjs';

const load = (...lines) => addRows(newState(), listOf(...lines), 'typed');
const route = (state, name) => state.pieces.find((p) => p.name === name);
const risers = (state) => state.pieces.filter((p) => p.kind === 'riser');
const floor = (state, name) => state.floors.find((f) => f.name === name).id;
const ffl = (state, levels) => Object.entries(levels).reduce((s, [name, level]) => setFfl(s, floor(s, name), level), state);
const lengths = (state) => rowsOf(state).rows.filter((r) => r.floor === 'Riser').map((r) => r.length);
const on = (state, name, at = 0.5, k = 0) => ({ pipe: route(state, name).pipes[k].id, at });
const joinStart = (state, name, target) => join(state, route(state, name).id, 'start', target).state;

/** A-C by a typed riser of 8, a route on B to join to it partway, and a second riser from A to B. */
function typedRiser() {
  const state = load('1,A,P,E,4,100,,,Pump', '2,Riser,,Up,8,100,,,', '3,C,Q,E,4,100,,,', '4,B,X,E,4,100,,,Start', '5,A,Z,E,4,100,,,Start',
    '6,Riser,,Up,,100,,,', '7,B,W,E,4,100,,,');
  return moveFloor(state, floor(state, 'B'), 1);
}
const partway = (state) => joinStart(state, 'X', { pipe: risers(state)[0].pipes[0].id, at: 0.25 });

test('a typed riser joined partway keeps its total, and the shares are guesses that others don\u2019t follow', () => {
  const state = partway(typedRiser());
  assert.deepEqual(lengths(state), [2, 6, null]);
  // The guess gives way as soon as the levels say more, the total staying what was typed.
  assert.deepEqual(lengths(ffl(state, { A: 0, B: 3 })), [3, 5, 3]);
  assert.deepEqual(lengths(ffl(state, { B: 3, C: 8 })), [3, 5, 3]);
  assert.deepEqual(lengths(partway(ffl(typedRiser(), { A: 0, B: 3, C: 8 }))), [3, 5, 3]);
  // Typing one share settles the other.
  const [first] = risers(state)[0].pipes;
  assert.deepEqual(lengths(setLength(state, first.id, 3.5)), [3.5, 4.5, 3.5]);
  assert.equal(setLength(state, first.id, null), state);
  // Leaving again gives the riser its typed length back.
  const back = unjoin(state, route(state, 'X').id).state;
  assert.deepEqual(risers(back)[0].pipes.map((p) => [p.length, p.guess]), [[8, undefined]]);
});

/** M on A, C on C and D on B: C is joined to M, D partway up the riser that was made. */
function twoOnRiser() {
  let state = load('1,A,M,E,30,100,,,Pump', '2,C,C,N,5,100,,,Start', '3,B,D,N,5,100,,,Start');
  state = moveFloor(state, floor(state, 'B'), 1);
  state = joinStart(state, 'C', on(state, 'M'));
  return joinStart(state, 'D', { pipe: risers(state)[0].pipes[0].id, at: 0.5 });
}

test('a riser made for a route that leaves first ends at what is still on it, and goes with the last', () => {
  const state = twoOnRiser();
  const one = unjoin(state, route(state, 'C').id).state;
  assert.equal(risers(one)[0].pipes.length, 1);
  assert.equal(risers(one)[0].madeFor, route(one, 'D').id);
  const none = unjoin(one, route(one, 'D').id).state;
  assert.equal(risers(none).length, 0);
  assert.equal(route(none, 'M').pipes.length, 1);
});

test('removing a joined route leaves no riser, tee or cut main behind', () => {
  let state = load('1,A,M,E,30,100,,,Pump', '2,C,C,N,5,100,,,Start');
  state = joinStart(state, 'C', on(state, 'M'));
  const out = removePiece(state, route(state, 'C').id);
  assert.deepEqual(out.pieces.map((p) => [p.name, p.pipes.map((x) => [x.length, x.end])]), [['M', [[30, '']]]]);
});

test('removing a main or a riser gives the freed branch its pump back, unless a riser that stays shows it', () => {
  for (const level of ['A', 'C']) {
    let state = load('1,A,M,E,30,100,,,', `2,${level},C,N,5,100,,,Pump`);
    state = joinStart(state, 'C', on(state, 'M', 'end'));
    const without = removePiece(state, route(state, 'M').id);
    if (level === 'A') assert.equal(route(without, 'C').start, 'Pump');
    else {
      assert.equal(risers(without)[0].pipes.at(-1).end, 'Pump');
      assert.equal(route(removePiece(state, risers(state)[0].id), 'C').start, 'Pump');
      assert.equal(route(removePiece(without, risers(without)[0].id), 'C').start, 'Pump');
    }
  }
});

test('a typed riser length stays when the far end of the main is moved and the riser is made again', () => {
  let state = load('1,A,M,E,30,100,,,Pump', '2,C,C,N,5,100,,,Start');
  const target = { piece: route(state, 'C').id, at: 'start' };
  state = join(state, route(state, 'M').id, 'end', target).state;
  state = setLength(state, risers(state)[0].pipes[0].id, 3.5);
  const out = moveEnd(state, route(state, 'M').id, 'end', target);
  assert.deepEqual([out.message, lengths(out.state), out.riserKnown], [null, [3.5], true]);
});

test('the table\u2019s path follows the tee it ends at, and is dropped and said when its end is gone', () => {
  let state = load('1,A,M,E,10,100,,,Pump', '2,A,C,N,5,100,,,Start');
  state = joinStart(state, 'C', on(state, 'M'));
  const start = { pipe: route(state, 'M').pipes[0].id, at: 'start' };
  state = setPath(state, start, { pipe: start.pipe, at: 'end' }).state;
  const slid = moveEnd(state, route(state, 'C').id, 'start', on(state, 'M', 0.5, 1));
  assert.equal(slid.note, null);
  assert.equal(slid.state.path.to.pipe, route(slid.state, 'C').from.pipe);
  assert.equal(rowsOf(slid.state).rows[0].length, 7.5);
  const off = moveEnd(state, route(state, 'C').id, 'start', null);
  assert.deepEqual([off.state.path, off.note], [null, PATH_LOST]);
});

test('a fitting at the far end is back after the route is turned round twice, or by joins', () => {
  let state = load('1,A,M,E,30,100,,,', '2,A,C,N,5,100,,,Pump');
  const { id } = route(state, 'M');
  state = setEndItem(state, id, 'Fitting').state;
  const turned = reverse(state, id).state;
  assert.equal(endsOf(turned, id).end.item, '');
  assert.equal(endsOf(reverse(turned, id).state, id).end.item, 'Fitting');
  // Joined by its far end, which turns it round, then taken off and turned back.
  const joined = join(state, id, 'end', on(state, 'C', 'end')).state;
  const apart = unjoin(joined, id).state;
  assert.equal(endsOf(apart, id).end.item, '');
  assert.equal(endsOf(reverse(apart, id).state, id).end.item, 'Fitting');
});

test('removing a floor takes it from its own routes only', () => {
  const state = load('1,A,M,E,30,100,,,Pump', '2,Riser,,Up,4,100,Tee,N,', '3,B,Q,E,5,100,,,', '4,C,R,N,5,100,,,2');
  const out = removeFloor(state, floor(state, 'B'));
  assert.equal(out.moved, 1);
  assert.deepEqual(out.state.pieces.filter((p) => p.kind === 'route').map((p) => [p.name, out.state.floors.find((f) => f.id === p.floor)?.name]),
    [['M', 'A'], ['Q', undefined], ['R', 'C']]);
});

test('in a hand-placed drawing a short pipe is as long after a join and unjoin as before', () => {
  const state = freeze(load('1,A,M,E,10,100,Elbow 90,,Pump', '2,A,M,N,0.4,100,,,', '3,A,C,N,5,100,,,Start'));
  const squares = (s) => route(s, 'M').pipes.map((p) => p.squares);
  assert.equal(squares(state)[1], 1);
  const joined = joinStart(state, 'C', on(state, 'M', 0.5, 1));
  assert.deepEqual(squares(unjoin(joined, route(joined, 'C').id).state), squares(state));
});
