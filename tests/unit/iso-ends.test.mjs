// The ends of routes: what stands at them, cutting a route at a point, and taking joined ends off and putting them
// elsewhere. All rows here are invented.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  addRiser, addRows, detach, duplicate, endsOf, freeze, join, moveEnd, newState, removeFloor, removePiece, rowsOf, setEnd, setEndItem, setFfl,
  setLength, setStart, sheetOf, splitRoute, unjoin,
} from '../../js/iso/model.js';
import { PIPE } from '../../js/iso/sheet.js';
import { listOf } from './iso-helpers.mjs';

const load = (...lines) => addRows(newState(), listOf(...lines), 'typed');
const brief = (state) => rowsOf(state).rows.map((r) => [r.floor, r.route, r.direction, r.length ?? '?', r.end, r.from].join(' '));
const route = (state, name) => state.pieces.find((p) => p.name === name);
const risers = (state) => state.pieces.filter((p) => p.kind === 'riser');
const endOf = (piece) => ({ pipe: piece.pipes.at(-1).id, at: 'end' });
const metres = (state, name) => route(state, name).pipes.map((p) => p.length);
const two = (floorC = 'B1') => load('1,B1,A,E,4,100,Elbow 90,,Pump', '2,B1,A,N,6,100,,,', `3,${floorC},C,E,5,80,,,Start`);

test('a free end of a route or riser takes a pump, tank or fitting; a joined one is refused', () => {
  const state = two();
  const c = route(state, 'C').id;
  for (const word of ['Pump', 'Tank', 'Fitting', '']) {
    const out = setEndItem(state, c, word);
    assert.equal(out.message, null);
    assert.equal(endsOf(out.state, c).end.item, word);
  }
  const up = addRiser(state, c).state;
  const riser = risers(up)[0].id;
  assert.equal(endsOf(setEndItem(up, riser, 'Tank').state, riser).end.item, 'Tank');
  assert.equal(setEndItem(up, c, 'Pump').message, 'Something is joined there. Unjoin it first.');
  assert.deepEqual(endsOf(up, c).end.joined, { names: ['Riser'] });
  assert.deepEqual(endsOf(up, riser).start.joined, { names: ['C'] });
  assert.ok(setStart(up, riser, 'Pump').message);
  // A riser that starts by itself takes a start too.
  const loose = unjoin(up, riser).state;
  assert.equal(endsOf(setStart(loose, riser, 'Tank').state, riser).start.item, 'Tank');
});

test('a tee at a free end gives way to what is chosen there, and it is said', () => {
  const state = load('1,A,R,E,4,100,Tee,N,');
  const { id } = route(state, 'R');
  for (const word of ['Tank', '']) {
    const out = setEndItem(state, id, word);
    assert.deepEqual([out.message, out.note], [null, 'The tee at that end is replaced.']);
    const [pipe] = route(out.state, 'R').pipes;
    assert.deepEqual([pipe.end, pipe.branch], [word, '']);
  }
  assert.equal(setEndItem(setEndItem(state, id, 'Tank').state, id, 'Pump').note, undefined);
});

test('a route starting on the middle of another names it', () => {
  const state = two();
  const out = join(state, route(state, 'C').id, 'start', { pipe: route(state, 'A').pipes[1].id, at: 0.5 }).state;
  assert.deepEqual(endsOf(out, route(out, 'C').id).start, { item: '', joined: { names: ['A'] } });
  assert.deepEqual(endsOf(out, route(out, 'A').id).end, { item: '', joined: null });
});

test('after duplicating, both copies take a start and an end wherever they are free', () => {
  const free = two();
  const pumped = two();
  const joined = join(two(), route(two(), 'C').id, 'start', endOf(route(two(), 'A'))).state;
  for (const [state, name] of [[free, 'C'], [pumped, 'A'], [joined, 'C']]) {
    const out = duplicate(state, route(state, name).id);
    const original = route(out, name);
    const copy = route(out, `${name} copy`);
    assert.equal(new Set(out.pieces.flatMap((p) => p.pipes.map((x) => x.id))).size, out.pieces.reduce((n, p) => n + p.pipes.length, 0));
    // The copy is free at both ends.
    for (const word of ['Pump', 'Tank']) {
      let changed = setStart(out, copy.id, word).state;
      changed = setEndItem(changed, copy.id, word).state;
      assert.deepEqual([endsOf(changed, copy.id).start.item, endsOf(changed, copy.id).end.item], [word, word]);
      assert.deepEqual(endsOf(changed, original.id), endsOf(out, original.id), 'the original is left alone');
    }
    assert.equal(endsOf(setEndItem(out, original.id, 'Tank').state, original.id).end.item, 'Tank');
  }
  // The joined original has no start of its own, which is what its end of the bar has to say.
  const out = duplicate(joined, route(joined, 'C').id);
  assert.deepEqual(endsOf(out, route(out, 'C').id).start.joined, { names: ['A'] });
});

test('a removed floor leaves its routes without one', () => {
  const state = two('L1');
  const l1 = state.floors.find((f) => f.name === 'L1').id;
  const out = removeFloor(state, l1);
  assert.deepEqual([out.moved, route(out.state, 'C').floor, out.state.floors.length], [1, null, 1]);
});

test('a route is cut at a corner or along a pipe, and stays joined', () => {
  const state = two();
  const [first, second] = route(state, 'A').pipes.map((p) => p.id);
  const corner = splitRoute(state, first, 'end');
  assert.equal(corner.message, null);
  const part = corner.state.pieces.find((p) => p.id === corner.route);
  assert.deepEqual([part.name, part.from.pipe, part.pipes.map((p) => p.id)], ['Route 1', first, [second]]);
  assert.equal(route(corner.state, 'A').pipes.length, 1);

  const along = splitRoute(state, second, 1 / 3);
  assert.deepEqual([metres(along.state, 'A'), metres(along.state, 'Route 1')], [[4, 2], [4]]);
  const picture = (s) => sheetOf(s).sheet.items.filter((i) => i.type === 'line' && i.color === PIPE);
  assert.deepEqual(picture(along.state), picture(state));
  assert.deepEqual(sheetOf(along.state).sheet.table.sections.map((s) => [s.distance, s.counts]), sheetOf(state).sheet.table.sections.map((s) => [s.distance, s.counts]));

  for (const [pipe, at] of [[first, 0], [second, 'end'], [first, 0.0001]]) assert.equal(splitRoute(state, pipe, at).state, state);
  const up = addRiser(state, route(state, 'C').id).state;
  assert.equal(splitRoute(up, risers(up)[0].pipes[0].id, 0.5).message, 'A riser can\u2019t be split.');
  // A part cut off a joined route does not remember what the route started with.
  const joined = join(two(), route(two(), 'C').id, 'start', endOf(route(two(), 'A'))).state;
  const pumped = { ...joined, pieces: joined.pieces.map((p) => (p.name === 'C' ? { ...p, startBefore: 'Pump' } : p)) };
  const cut = splitRoute(pumped, route(pumped, 'C').pipes[0].id, 0.5);
  assert.equal(cut.state.pieces.find((p) => p.id === cut.route).startBefore, undefined);
});

test('sliding a branch along its main leaves the main with the pipes it had', () => {
  let state = two();
  const c = route(state, 'C').id;
  state = join(state, c, 'start', { pipe: route(state, 'A').pipes[1].id, at: 0.5 }).state;
  for (let i = 0; i < 10; i++) {
    // Onto the half before the branch and the one after it in turn.
    const out = moveEnd(state, c, 'start', { pipe: route(state, 'A').pipes[1 + (i % 2)].id, at: 0.5 });
    assert.equal(out.message, null);
    state = out.state;
    assert.deepEqual([route(state, 'A').pipes.length, metres(state, 'A').reduce((a, b) => a + b, 0)], [3, 10]);
  }
  const off = unjoin(state, c).state;
  assert.deepEqual(metres(off, 'A'), [4, 6]);
  assert.deepEqual(metres(removePiece(state, c), 'A'), [4, 6]);
});

test('the halves stay apart where they are no longer one pipe', () => {
  const state = two();
  const c = route(state, 'C').id;
  const joined = join(state, c, 'start', { pipe: route(state, 'A').pipes[1].id, at: 0.5 }).state;
  const [, half] = route(joined, 'A').pipes;
  // A length cleared, or an End set by hand, and they are left alone.
  assert.equal(route(unjoin(setLength(joined, half.id, null), c).state, 'A').pipes.length, 3);
  assert.equal(route(unjoin(setEnd(joined, half.id, 'Tee (straight)').state, c).state, 'A').pipes.length, 3);
});

test('the far end of a route comes off with everything that begins there', () => {
  const state = load('1,B1,A,E,4,100,,,Pump', '2,B1,C,N,5,100,,,Start', '3,L1,D,E,5,100,,,Start');
  let joined = join(state, route(state, 'C').id, 'start', endOf(route(state, 'A'))).state;
  joined = join(joined, route(joined, 'D').id, 'start', endOf(route(joined, 'A'))).state;
  assert.equal(risers(joined).length, 1);
  const off = detach(joined, route(joined, 'A').id, 'end');
  assert.equal(off.message, null);
  assert.deepEqual([risers(off.state).length, off.state.pieces.filter((p) => p.from).length], [0, 0]);
  assert.ok(detach(off.state, route(off.state, 'A').id, 'end').message);
  assert.deepEqual(brief(detach(joined, route(joined, 'C').id, 'start').state), brief(unjoin(joined, route(joined, 'C').id).state));
});

test('a joined end is moved: to another route, along its main, or left free where it was dropped', () => {
  const state = load('1,B1,A,E,4,100,,,Pump', '2,B1,C,N,5,100,,,Start', '3,B1,D,N,8,100,,,Start');
  const c = route(state, 'C').id;
  const joined = join(state, c, 'start', endOf(route(state, 'A'))).state;
  const moved = moveEnd(joined, c, 'start', endOf(route(joined, 'D')));
  assert.equal(moved.state.pieces.find((p) => p.id === c).from.pipe, route(state, 'D').pipes[0].id);
  // A refusal changes nothing.
  const refused = moveEnd(joined, c, 'start', { pipe: route(joined, 'C').pipes[0].id, at: 0.5 });
  assert.deepEqual([refused.state === joined, Boolean(refused.message)], [true, true]);
  // Free ends are joined as `join` does it.
  assert.deepEqual(moveEnd(state, c, 'start', endOf(route(state, 'A'))).state, join(state, c, 'start', endOf(route(state, 'A'))).state);
  assert.equal(moveEnd(state, c, 'start', null, [4, 2]).state, state);

  const free = moveEnd(joined, c, 'start', null, [6, 2]).state;
  assert.ok(free.placed && !route(free, 'C').from);
  const startOf = (s) => sheetOf(s).pipes.find((p) => p.id === route(s, 'C').pipes[0].id).a;
  const frozen = freeze(joined);
  const { grid } = sheetOf(frozen);
  const [dx, dy] = [startOf(free)[0] - startOf(frozen)[0], startOf(free)[1] - startOf(frozen)[1]];
  assert.ok(Math.abs(dx - 6 * grid.x) < 0.01 && Math.abs(dy - 2 * grid.y) < 0.01, `${dx} ${dy}`);
});

test('a typed riser length stays with a branch that slides, and the far end of that riser is the branch\u2019s start', () => {
  let state = load('1,B1,A,E,10,100,,,Pump', '2,L1,C,N,5,100,,,Start');
  const c = route(state, 'C').id;
  state = join(state, c, 'start', { pipe: route(state, 'A').pipes[0].id, at: 0.5 }).state;
  state = setLength(state, risers(state)[0].pipes[0].id, 3.5);
  const slid = moveEnd(state, c, 'start', { pipe: route(state, 'A').pipes[1].id, at: 0.5 });
  assert.deepEqual([risers(slid.state).map((r) => r.pipes[0].length), slid.riserKnown], [[3.5], true]);
  assert.deepEqual(metres(slid.state, 'A'), [7.5, 2.5]);
  const byRiser = moveEnd(state, risers(state)[0].id, 'end', null);
  assert.deepEqual([risers(byRiser.state).length, route(byRiser.state, 'C').from, metres(byRiser.state, 'A')], [0, null, [10]]);
  assert.equal(setFfl(state, state.floors[0].id, null), state);
});
