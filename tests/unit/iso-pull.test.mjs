// Pulling pipes out of points and pipes, sliding, fittings, removing and new routes. All rows here are invented.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  addRiser, addRows, deletePipe, directionsAt, fittingAt, freeze, join, movable, newRoute, newSheet, newState, pieceAt, placeOf,
  pull, rowsOf, setEndItem, setFitting, setHidden, setItem, setPath, setStart, slide,
} from '../../js/iso/model.js';
import { brokenRule } from '../../js/iso/invariants.js';
import { endKinds } from '../../js/iso/pipe-list.js';
import { positionsOf } from '../../js/iso/model-base.js';
import { readSheet, writeSheet } from '../../js/iso/save-file.js';
import { listOf } from './iso-helpers.mjs';

const load = (...lines) => addRows(newState(), listOf(...lines), 'typed');
const route = (state, name) => state.pieces.find((p) => p.name === name);
const riser = (state) => state.pieces.find((p) => p.kind === 'riser');
const pipes = (state, name) => route(state, name).pipes;
const end = (state, name, i = -1) => ({ pipe: pipes(state, name).at(i).id, at: 'end' });
const start = (state, name) => ({ pipe: pipes(state, name)[0].id, at: 'start' });
const at = (state, id) => positionsOf(state).get(id);
const lines = (state) => rowsOf(state).rows.map((r) => [r.route || 'Riser', r.direction, r.length, r.end, r.from].join(' '));

function sound(state) {
  assert.equal(brokenRule(state), null);
  assert.deepEqual(readSheet(writeSheet(state)), state);
}

const pulled = (state, place, direction, squares = 3) => {
  const out = pull(state, place, direction, squares);
  assert.equal(out.message, null);
  sound(out.state);
  return out;
};

/** East 4 m, north 6 m, east 2 m. */
const zig = () => load('1,L,A,E,4,100,,,Start', '2,L,A,N,6,80,,,', '3,L,A,E,2,80,,,');

test('the directions of a point are those no pipe leaves it in', () => {
  const state = zig();
  // At the first corner: not back west, not on north.
  assert.deepEqual(directionsAt(state, end(state, 'A', 0)), ['NE', 'E', 'SE', 'S', 'SW', 'NW', 'Up', 'Down']);
  assert.deepEqual(directionsAt(state, start(state, 'A')), ['N', 'NE', 'SE', 'S', 'SW', 'W', 'NW', 'Up', 'Down']);
  // Along a pipe: not its own two.
  assert.deepEqual(directionsAt(state, { pipe: pipes(state, 'A')[1].id, at: 0.5 }), ['NE', 'E', 'SE', 'SW', 'W', 'NW', 'Up', 'Down']);
});

test('a pump that the pipe passes takes no joint, one at a free end does', () => {
  const state = load('1,L,A,E,4,100,Pump,,Start', '2,L,A,E,6,100,Tank,,');
  assert.deepEqual(directionsAt(state, end(state, 'A', 0)), []);
  assert.equal(pull(state, end(state, 'A', 0), 'N', 3).state, state);
  assert.ok(directionsAt(state, end(state, 'A')).includes('N'));
});

test('a place has one name: the end of the pipe that leads to it, or the start of a root', () => {
  const state = zig();
  assert.deepEqual(placeOf(state, { pipe: pipes(state, 'A')[1].id, at: 'start' }), end(state, 'A', 0));
  assert.deepEqual(placeOf(state, start(state, 'A')), start(state, 'A'));
  // Along a pipe, to a whole square of it; near an end, that point.
  const along = placeOf(state, { pipe: pipes(state, 'A')[0].id, at: 0.6 });
  const n = at(state, pipes(state, 'A')[0].id).steps;
  assert.equal(along.at, Math.round(0.6 * n) / n);
  assert.deepEqual(placeOf(state, { pipe: pipes(state, 'A')[0].id, at: 1 }), end(state, 'A', 0));
  assert.equal(placeOf(state, { pipe: 'p99', at: 'end' }), null);
});

test('a pipe pulled from a free end goes on on the same route, and what was there goes along', () => {
  let state = setEndItem(zig(), route(zig(), 'A').id, 'Tank').state;
  state = setItem(state, route(state, 'A').id, 'end', { height: 8 });
  const tip = pipes(state, 'A').at(-1).id;
  const before = at(freeze(state), tip);
  const { state: out, pipe, piece } = pulled(state, end(state, 'A'), 'N', 4);
  assert.equal(piece, route(out, 'A').id);
  const last = pipes(out, 'A').at(-1);
  assert.equal(last.id, pipe);
  assert.deepEqual([last.direction, last.length, last.dn, last.squares, last.end, last.tank.height], ['N', null, 80, 4, 'Tank', 8]);
  assert.equal(pipes(out, 'A').at(-2).end, '');
  assert.equal(at(out, pipe).steps, 4);
  // What was drawn stays where it was.
  assert.deepEqual(at(out, tip), before);
});

test('a pipe pulled from a free start goes before it, and what was at the start goes along', () => {
  let state = setStart(zig(), route(zig(), 'A').id, 'Pump').state;
  state = setItem(state, route(state, 'A').id, 'start', { pumps: 3 });
  const first = pipes(state, 'A')[0].id;
  state = setPath(state, start(state, 'A'), end(state, 'A')).state;
  const before = at(freeze(state), first);
  const { state: out, pipe } = pulled(state, start(state, 'A'), 'S', 2);
  const a = route(out, 'A');
  assert.equal(a.pipes[0].id, pipe);
  assert.deepEqual([a.pipes[0].direction, a.pipes[0].dn, a.pipes[0].squares, a.start, a.startSet.pumps], ['N', 100, 2, 'Pump', 3]);
  assert.deepEqual(at(out, first), before);
  assert.deepEqual(out.path.from, { pipe, at: 'start' });
});

test('a pipe pulled from a corner is a new route there, with the tee, the floor and the DN', () => {
  const state = zig();
  const corner = end(state, 'A', 0);
  const before = at(freeze(state), corner.pipe);
  const { state: out, pipe, piece } = pulled(state, corner, 'E', 3);
  const branch = out.pieces.find((p) => p.id === piece);
  assert.deepEqual([branch.name, branch.floor, branch.from.pipe], ['Route 1', route(out, 'A').floor, corner.pipe]);
  assert.deepEqual([branch.pipes[0].id, branch.pipes[0].dn, branch.pipes[0].length], [pipe, 100, null]);
  assert.ok(pipes(out, 'A')[0].end.startsWith('Tee'));
  assert.deepEqual(at(out, corner.pipe), before);
  assert.deepEqual(at(out, pipe).start, before.end);
});

test('a pipe pulled from along a pipe cuts it there and shares its metres', () => {
  const state = zig();
  const id = pipes(state, 'A')[0].id;
  const spot = placeOf(state, { pipe: id, at: 0.5 });
  const frozen = freeze(state);
  const whole = at(frozen, id);
  const { state: out, pipe } = pulled(state, spot, 'S', 2);
  const [a, b] = pipes(out, 'A');
  assert.equal(a.length + b.length, 4);
  assert.equal(a.length, Math.round(4 * spot.at * 10) / 10);
  assert.ok(a.end.startsWith('Tee'));
  assert.deepEqual([at(out, a.id).start, at(out, b.id).end], [whole.start, whole.end]);
  assert.deepEqual(at(out, pipe).start, at(out, a.id).end);
});

test('a pipe pulled up from a route is a vertical pipe on its floor', () => {
  const state = zig();
  const { state: out, piece } = pulled(state, end(state, 'A'), 'Up', 3);
  assert.equal(out.pieces.length, 1);
  assert.equal(route(out, 'A').id, piece);
  assert.equal(pipes(out, 'A').at(-1).direction, 'Up');
});

test('from a riser a route starts, without up and down', () => {
  let state = addRiser(zig(), route(zig(), 'A').id).state;
  state = setEndItem(state, riser(state).id, 'Tank').state;
  const top = { pipe: riser(state).pipes[0].id, at: 'end' };
  assert.ok(!directionsAt(state, top).includes('Up') && !directionsAt(state, top).includes('Down'));
  const { state: out, piece } = pulled(state, top, 'N', 3);
  const made = out.pieces.find((p) => p.id === piece);
  assert.equal(made.floor, null);
  // The tank on top of the riser is at the end of what was pulled.
  assert.equal(made.pipes[0].end, 'Tank');
  assert.equal(riser(out).pipes[0].end, '');
});

test('a tee at an open end takes a new route, not a longer one', () => {
  const state = load('1,L,A,E,4,100,Tee,N,Start');
  const { state: out, piece } = pulled(state, end(state, 'A'), 'N', 3);
  assert.equal(out.pieces.length, 2);
  assert.notEqual(piece, route(out, 'A').id);
});

/** The lattice points of the pipes of A. */
const corners = (state) => pipes(state, 'A').map((p) => at(state, p.id).end);
const squares = (state) => pipes(state, 'A').map((p) => p.squares);

test('a corner slides along its two pipes: one longer, one shorter, the rest moves along', () => {
  const state = freeze(zig());
  const [a, b, c] = squares(state);
  const [p, q, r] = corners(state);
  // Two east and one north, in lattice steps.
  const out = slide(state, { at: end(state, 'A', 0) }, [3, 1]);
  sound(out);
  assert.deepEqual(squares(out), [a + 2, b - 1, c]);
  assert.deepEqual(at(out, pipes(out, 'A')[0].id).start, [at(state, pipes(state, 'A')[0].id).start[0] + 1, at(state, pipes(state, 'A')[0].id).start[1] - 1]);
  // The corner went by the whole move, the far end only as far as the pipe before grew.
  assert.deepEqual(corners(out)[0], [p[0] + 3, p[1] + 1]);
  assert.deepEqual(corners(out)[1], [q[0] + 2, q[1] + 2]);
  assert.deepEqual(corners(out)[2], [r[0] + 2, r[1] + 2]);
  assert.deepEqual(rowsOf(out).rows.map((x) => x.length), rowsOf(state).rows.map((x) => x.length));
});

test('no drawn length goes under 1, and nothing moves where nothing can', () => {
  const state = freeze(zig());
  assert.equal(squares(slide(state, { at: end(state, 'A', 0) }, [-200, -200]))[0], 1);
  assert.equal(squares(slide(state, { at: end(state, 'A', 0) }, [200, -200]))[1], 1);
  assert.equal(slide(state, { at: end(state, 'A') }, [4, 0]), state);
  assert.equal(movable(state, { at: end(state, 'A') }), false);
  assert.equal(movable(state, { at: start(state, 'A') }), false);
  assert.equal(slide(state, { at: end(state, 'A', 0) }, [0, 0]), state);
});

test('a pipe slides along its neighbours; where both are parallel the rest stays', () => {
  const state = freeze(zig());
  const [a, b, c] = squares(state);
  const [p, q, r] = corners(state);
  // The middle pipe, one to the east.
  const out = slide(state, { pipe: pipes(state, 'A')[1].id }, [1, 1]);
  sound(out);
  assert.deepEqual(squares(out), [a + 1, b, c - 1]);
  assert.deepEqual(corners(out), [[p[0] + 1, p[1] + 1], [q[0] + 1, q[1] + 1], r]);
});

test('the only neighbour of the last pipe gives', () => {
  const state = freeze(zig());
  const [a, b, c] = squares(state);
  const out = slide(state, { pipe: pipes(state, 'A')[2].id }, [2, -2]);
  assert.deepEqual(squares(out), [a, b + 2, c]);
});

test('a riser pipe that gives keeps two squares', () => {
  const state = freeze(addRiser(zig(), route(zig(), 'A').id).state);
  const out = slide(state, { at: end(state, 'A') }, [0, -200]);
  sound(out);
  assert.equal(riser(out).pipes[0].squares, 2);
});

test('the fitting of a corner is its elbow or nothing', () => {
  const state = zig();
  const corner = end(state, 'A', 0);
  assert.deepEqual(fittingAt(state, corner), { type: 'corner', value: '90', choices: ['90', 'None'] });
  const out = setFitting(state, corner, 'None').state;
  assert.equal(fittingAt(out, corner).value, 'None');
  assert.equal(endKinds(rowsOf(out).rows)[0], null);
  assert.equal(endKinds(rowsOf(setFitting(out, corner, '90').state).rows)[0], '90');
  const bent = load('1,L,A,E,4,100,,,Start', '2,L,A,SE,6,100,,,');
  assert.deepEqual(fittingAt(bent, end(bent, 'A', 0)).choices, ['45', 'None']);
});

test('the fitting of an end, of a start and of a tee without its branch', () => {
  const state = zig();
  assert.deepEqual(fittingAt(state, end(state, 'A')), { type: 'end', value: '', choices: ['', 'Pump', 'Tank', 'Fitting'] });
  assert.equal(pipes(setFitting(state, end(state, 'A'), 'Pump').state, 'A').at(-1).end, 'Pump');
  assert.deepEqual(fittingAt(state, start(state, 'A')).choices, ['Start', 'Pump', 'Tank']);
  assert.equal(route(setFitting(state, start(state, 'A'), 'Tank').state, 'A').start, 'Tank');
  const tee = load('1,L,A,E,4,100,Tee,N,Start', '2,L,A,E,6,100,,,');
  const joint = end(tee, 'A', 0);
  assert.deepEqual(fittingAt(tee, joint), { type: 'tee', value: 'Tee', choices: ['Tee', 'None'] });
  const none = setFitting(tee, joint, 'None').state;
  assert.equal(endKinds(rowsOf(none).rows)[0], null);
  assert.equal(endKinds(rowsOf(setFitting(none, joint, 'Tee').state).rows)[0], 'tee-straight');
  // With the branch drawn there is nothing to choose.
  const drawn = pulled(state, end(state, 'A', 0), 'E').state;
  assert.equal(fittingAt(drawn, end(drawn, 'A', 0)), null);
});

test('a pipe removed closes up, and the only pipe takes the route with it', () => {
  const state = zig();
  const out = deletePipe(state, pipes(state, 'A')[1].id);
  assert.equal(out.message, null);
  assert.equal(pipes(out.state, 'A').length, 2);
  const lone = load('1,L,A,E,4,100,,,Start');
  assert.equal(deletePipe(lone, pipes(lone, 'A')[0].id).state.pieces.length, 0);
});

test('a new route has no floor, one pipe to the east of unknown length, below the rest', () => {
  const empty = newRoute(newSheet());
  sound(empty.state);
  assert.deepEqual(lines(empty.state), ['Route 1 E   Start']);
  assert.deepEqual([empty.state.pieces[0].floor, empty.state.pieces[0].pipes[0].squares], [null, 5]);
  for (const state of [zig(), freeze(zig()), setHidden(freeze(zig()), 'none', true)]) {
    const before = positionsOf(state);
    const out = newRoute(state);
    sound(out.state);
    assert.ok(!out.state.hidden.includes('none'));
    const after = positionsOf(out.state);
    const low = Math.max(...[...before.values()].flatMap((p) => [p.start[1], p.end[1]]));
    assert.ok(after.get(out.pipe).start[1] > low, 'below what is drawn');
    for (const [id, place] of before) assert.deepEqual(after.get(id), place);
    assert.ok(out.state.pieces.at(-1).name !== 'A');
  }
});

test('the route that a point is taken to be on: the selected one when it touches it', () => {
  const state = zig();
  const { state: out, piece } = pulled(state, end(state, 'A', 0), 'E');
  const tee = end(out, 'A', 0);
  assert.equal(pieceAt(out, piece, tee), piece);
  assert.equal(pieceAt(out, 'r99', tee), route(out, 'A').id);
});

test('a route joined by hand can be pulled on from', () => {
  let state = load('1,L,A,E,4,100,,,Start', '2,L,B,N,6,100,,,Start');
  state = join(state, route(state, 'B').id, 'start', end(state, 'A')).state;
  const { state: out, piece } = pulled(state, end(state, 'B'), 'E');
  assert.equal(piece, route(out, 'B').id);
});
