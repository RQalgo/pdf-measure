// The model of an Isometric gen sheet, rule by rule. All rows here are invented.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  addFloor, addRiser, addRows, checks, freeze, cut, dragPiece, duplicate, insertAfter, insertBefore, join, mirror, moveFloor, newState,
  removeFloor, removePiece, removePipe, renameFloor, renameRoute, reverse, rowsOf, setDirection, setDn, setEnd, setFloor,
  setLength, setRouteDn, setSettings, setSourceFloor, setSquares, setStart, sheetOf, split, tidy, turn, unjoin,
} from '../../js/iso/model.js';
import { positionsOf } from '../../js/iso/model-base.js';
import { sizeOf } from '../../js/iso/layout.js';
import { endKinds, readPipeList } from '../../js/iso/pipe-list.js';
import { writePipeList } from '../csv.mjs';
import { tableOf } from '../../js/iso/sections.js';
import { ORDINARY, listOf, randomLists } from './iso-helpers.mjs';

const load = (...lines) => addRows(newState(), listOf(...lines), 'typed');
const brief = (state) => rowsOf(state).rows.map((r) => [r.floor, r.route, r.direction, r.length ?? '?', r.end, r.from].join(' '));
const floors = (state) => state.floors.map((f) => f.name);
const names = (state) => state.pieces.map((p) => (p.kind === 'riser' ? 'riser' : p.name));
const route = (state, name) => state.pieces.find((p) => p.name === name);
const risers = (state) => state.pieces.filter((p) => p.kind === 'riser');
const lastPipe = (state, name) => route(state, name).pipes.at(-1).id;
const endOf = (state, pieceId) => ({ pipe: state.pieces.find((p) => p.id === pieceId).pipes.at(-1).id, at: 'end' });
const floorOf = (state, name) => state.floors.find((f) => f.id === route(state, name).floor)?.name ?? null;
const counts = (state) => {
  const { rows } = rowsOf(state);
  const kinds = endKinds(rows).filter(Boolean).sort().join();
  return [kinds, rows.reduce((sum, r) => sum + (r.length ?? 0), 0)];
};

/** Two routes of one floor that are not joined. */
const two = (floorA = 'B1', floorB = 'B1') => load(
  `1,${floorA},A,E,4,100,Elbow 90,,Pump`, `2,${floorA},A,N,6,100,,,`, `3,${floorB},C,E,5,80,,,Start`,
);

// ------------------------------------------------------------------ in

test('a list is cut where the floor, the name or the riser changes; names that are missing are made up', () => {
  const state = load('1,B1,,E,1,100,,,', '2,B1,Main,E,1,100,,,', '3,Riser,,Up,3,100,,,', '4,L1,,E,1,100,,,', '5,L1,Spur,E,1,100,,,');
  assert.deepEqual(names(state), ['Main', 'riser', 'Main', 'Spur']);
  assert.deepEqual(names(load('1,B1,,E,1,100,,,', '2,B1,,E,1,100,,,Start')), ['Route 1', 'Route 2']);
  assert.deepEqual(floors(state), ['B1', 'L1']);
  assert.deepEqual(state.pieces.map((p) => p.source), ['typed', 'typed', 'typed', 'typed']);
  assert.equal(state.pieces[1].from.pipe, state.pieces[0].pipes.at(-1).id);
});

test('page names and blank floors are no floor; a floor is matched without case', () => {
  const state = addRows(load('1,Page 3,A,E,1,,,,', '2,,B,E,1,,,,Start'), listOf('1,b1,C,E,1,,,,', '2,B1,D,E,1,,,,Start'), 'more');
  assert.deepEqual(floors(state), ['b1']);
  assert.deepEqual(['A', 'B', 'C', 'D'].map((n) => floorOf(state, n)), [null, null, 'b1', 'b1']);
  // A blank floor joined directly to a named one is that floor.
  const mixed = load('1,,A,E,1,,,,', '2,L1,A,E,1,,,,', '3,,A,E,1,,,,');
  assert.deepEqual([floors(mixed), mixed.pieces.length, floorOf(mixed, 'A')], [['L1'], 1, 'L1']);
});

test('new floors go right above or below the floor a riser joins them to, else on top', () => {
  const state = load('1,L2,A,E,1,,,,', '2,Riser,,Up,3,,,,', '3,L3,A,E,1,,,,', '4,Store,S,E,1,,,,Start',
    '5,L2,B,E,1,,,,Start', '6,Riser,,Down,3,,,,', '7,L1,B,E,1,,,,');
  assert.deepEqual(floors(state), ['L1', 'L2', 'L3', 'Store']);
});

test('a floor change without a riser gets one of unknown length, and it is told', () => {
  const state = load('1,Basement 1,A,E,4,100,,,', '2,Level 2,A,E,4,100,,,');
  assert.deepEqual(brief(state), ['Basement 1 A E 4 Elbow 90 Start', 'Riser  Up ?  ', 'Level 2 A E 4  '].map((t, i) => (i ? t : 'Basement 1 A E 4  Start')));
  assert.deepEqual(state.notes.map((n) => n.text), ['Row 3: Level 2 follows Basement 1 without a riser, so one without a length was added']);
  assert.equal(risers(state)[0].pipes[0].dn, 100);
  // Down when the floor is there already and lower.
  const down = addRows(state, listOf('1,Level 2,B,N,1,,,,', '2,Basement 1,B,N,1,,,,'), 'more');
  assert.equal(risers(down)[1].pipes[0].direction, 'Down');
});

test('an End that says what blank would say is stored as blank; a different one is kept', () => {
  const state = load('1,A,,E,4,100,Elbow 90,,', '2,A,,N,4,100,None,,', '3,A,,N,4,100,Elbow 45,,', '4,A,,N,4,100,Tee (straight),E,', '5,A,,N,4,100,None,,', '6,A,,E,1,,,,');
  assert.deepEqual(state.pieces[0].pipes.map((p) => p.end), ['', '', 'Elbow 45', 'Tee', 'None', '']);
});

test('any list loads with the same counts and lengths, but for added risers', () => {
  let tried = 0;
  for (const rows of [...Object.values(ORDINARY), ...randomLists(800, 3)]) {
    if (readPipeList(writePipeList(rows)).errors.length) continue;
    tried += 1;
    const state = addRows(newState(), rows, 'x');
    const out = rowsOf(state);
    assert.deepEqual(readPipeList(writePipeList(out.rows)).errors, [], writePipeList(rows));
    const own = state.pieces.flatMap((p) => p.pipes.map((pipe) => pipe.id));
    assert.equal(own.length, rows.length + state.notes.length);
    const added = new Set(state.notes.map((n) => state.pieces.find((p) => p.id === n.piece).pipes[0].id));
    const beside = new Set(state.notes.map((n) => state.pieces.find((p) => p.id === n.piece).from.pipe));
    const after = endKinds(out.rows);
    const metres = (list) => list.map((r) => r.length ?? '?').sort().join();
    assert.equal(metres(out.rows.filter((_, i) => !added.has(out.pipeIds[i]))), metres(rows), writePipeList(rows));
    if (state.notes.length) continue;
    assert.deepEqual(after.filter(Boolean).sort(), endKinds(rows).filter(Boolean).sort(), writePipeList(rows));
    assert.equal(beside.size, 0);
  }
  assert.ok(tried > 300, `${tried}`);
});

// ------------------------------------------------------------------ out

test('components that start at a pump come first; several leaving a free end make a tee and the first goes on', () => {
  let state = load('1,A,Q,E,4,100,,,Start', '2,A,P,N,4,100,,,Pump', '3,A,R,N,4,100,,,Start', '4,A,S,E,4,100,,,Start');
  state = join(state, route(state, 'R').id, 'start', endOf(state, route(state, 'P').id)).state;
  state = join(state, route(state, 'S').id, 'start', endOf(state, route(state, 'P').id)).state;
  assert.deepEqual(brief(state), ['A P N 4 Tee Pump', 'A R N 4  ', 'A S E 4  1', 'A Q E 4  Start']);
  assert.equal(rowsOf(state).rows[0].branch, 'E');
  assert.equal(rowsOf(state).rows[1].floor, 'A');
});

test('a pipe that doubles back with a blank End is written None; a route without a floor has a blank one', () => {
  let state = two('Page 1', 'Page 1');
  state = setDirection(state, lastPipe(state, 'C'), 'S').state;
  state = join(state, route(state, 'C').id, 'start', endOf(state, route(state, 'A').id)).state;
  assert.deepEqual(brief(state).slice(1), [' A N 6 None ', ' C S 5  ']);
});

// ------------------------------------------------------------------ floors

test('floors are added, renamed, moved and removed; routes of a removed one have no floor', () => {
  let state = load('1,B1,A,E,4,100,,,', '2,Riser,,Up,3,100,,,', '3,Riser,,Up,2,100,,,', '4,L1,A,E,4,100,,,');
  state = addFloor(state);
  assert.deepEqual(floors(state), ['B1', 'L1', 'Floor 3']);
  const [b1, l1, spare] = state.floors.map((f) => f.id);
  assert.match(renameFloor(state, l1, 'b1').message, /already a floor called B1/);
  assert.match(renameFloor(state, l1, 'Riser').message, /Riser/);
  assert.deepEqual(floors(renameFloor(state, l1, ' Roof ').state), ['B1', 'Roof', 'Floor 3']);
  const without = removeFloor(state, b1);
  assert.deepEqual([floors(without.state), without.moved, floorOf(without.state, 'A')], [['L1', 'Floor 3'], 1, null]);
  assert.deepEqual([floors(removeFloor(state, spare).state), removeFloor(state, spare).moved], [['B1', 'L1'], 0]);
  const swapped = moveFloor(state, l1, 0);
  assert.deepEqual(floors(swapped), ['L1', 'B1', 'Floor 3']);
  assert.deepEqual(risers(swapped)[0].pipes.map((p) => p.direction), ['Down', 'Down']);
});

test('a floor is set for the whole floor group, and for a source\u2019s routes without one', () => {
  let state = load('1,,A,E,4,,Tee,,', '2,,A,E,4,,,,', '3,,B,N,4,,,,1', '4,,C,N,4,,,,Start', '5,L1,D,N,4,,,,Start');
  state = setFloor(state, route(state, 'B').id, { new: 'Plant' });
  assert.deepEqual(['A', 'B', 'C'].map((n) => floorOf(state, n)), ['Plant', 'Plant', null]);
  state = setSourceFloor(state, 'typed', state.floors[0].id);
  assert.deepEqual(['A', 'C', 'D'].map((n) => floorOf(state, n)), ['Plant', 'L1', 'L1'].map((x, i) => (i === 1 ? floors(state)[0] : x)));
  assert.equal(floorOf(setFloor(state, route(state, 'A').id, null), 'B'), null);
});

test('settings, route names, DN of a route and the start of a root', () => {
  const state = two();
  assert.equal(setSettings(state, { title: 'T', showDn: false, other: 1 }).settings.showDn, false);
  assert.equal(setSettings(state, { other: 1 }).settings.other, undefined);
  assert.equal(renameRoute(state, route(state, 'A').id, '  Main  line ').pieces[0].name, 'Main line');
  assert.equal(renameRoute(state, route(state, 'A').id, '  ').pieces[0].name, 'A');
  assert.deepEqual(setRouteDn(state, route(state, 'A').id, 90).pieces[0].pipes.map((p) => p.dn), [100, 100]);
  assert.equal(setStart(state, route(state, 'C').id, 'Tank').state.pieces[1].start, 'Tank');
});

// ------------------------------------------------------------------ join

test('join in the middle of a pipe splits it with a tee and shares the metres', () => {
  const state = two();
  const out = join(state, route(state, 'C').id, 'start', { pipe: lastPipe(state, 'A'), at: 1 / 3 });
  assert.equal(out.message, null);
  assert.deepEqual(brief(out.state), ['B1 A E 4  Pump', 'B1 A N 2 Tee ', 'B1 A N 4  ', 'B1 C E 5  2']);
  // Unjoined again, the tee goes and the two halves are one pipe again.
  const back = unjoin(out.state, route(out.state, 'C').id).state;
  assert.deepEqual(brief(back), ['B1 A E 4  Pump', 'B1 A N 6  ', 'B1 C E 5  Start']);
  const blank = join(setLength(state, lastPipe(state, 'A'), null), route(state, 'C').id, 'start', { pipe: lastPipe(state, 'A'), at: 0.5 });
  assert.deepEqual(rowsOf(blank.state).rows.slice(1, 3).map((r) => r.length), [null, null]);
});

test('join on the end of a middle pipe makes a tee; on a free end the route just goes on', () => {
  const state = two();
  const mid = join(state, route(state, 'C').id, 'start', { pipe: route(state, 'A').pipes[0].id, at: 'end' }).state;
  assert.deepEqual(brief(mid), ['B1 A E 4 Tee Pump', 'B1 A N 6  ', 'B1 C E 5  1']);
  const fitted = setEnd(state, lastPipe(state, 'A'), 'Fitting').state;
  const on = join(setStart(fitted, route(fitted, 'C').id, 'Tank').state, route(state, 'C').id, 'start', endOf(state, route(state, 'A').id)).state;
  assert.deepEqual(brief(on), ['B1 A E 4  Pump', 'B1 A N 6 Tank ', 'B1 C E 5  ']);
});

test('a dragged end on a free start is what the target goes on from', () => {
  const state = two();
  const out = join(state, route(state, 'C').id, 'end', { piece: route(state, 'A').id, at: 'start' }).state;
  assert.deepEqual(brief(out), ['B1 C E 5 Pump Start', 'B1 A E 4  ', 'B1 A N 6  ']);
});

test('a dragged end elsewhere turns the dragged route round; else the target gives way, or nothing is joined', () => {
  let state = two();
  const out = join(state, route(state, 'C').id, 'end', endOf(state, route(state, 'A').id)).state;
  assert.deepEqual(brief(out).slice(1), ['B1 A N 6  ', 'B1 C W 5  ']);
  // A cannot turn round with a tee at its open end, so the target's free end becomes a free start.
  state = setEnd(state, lastPipe(state, 'C'), 'Tee').state;
  const other = join(state, route(state, 'C').id, 'end', endOf(state, route(state, 'A').id));
  assert.equal(other.message, null);
  assert.deepEqual(brief(other.state).map((t) => t.split(' ')[1]), ['C', 'A', 'A']);
  state = setEnd(state, lastPipe(state, 'A'), 'Tee').state;
  const none = join(state, route(state, 'C').id, 'end', endOf(state, route(state, 'A').id));
  assert.equal(none.message, 'Both already have a flow. Unjoin one of them first.');
  assert.equal(none.state, state);
});

test('two starts: one of the two is turned round', () => {
  const state = two();
  const out = join(state, route(state, 'C').id, 'start', { piece: route(state, 'A').id, at: 'start' }).state;
  assert.equal(out.pieces.filter((p) => !p.from).length, 1);
  assert.deepEqual(counts(out)[1], 15);
});

test('what is joined already is not joined again', () => {
  const state = two();
  const once = join(state, route(state, 'C').id, 'start', endOf(state, route(state, 'A').id)).state;
  assert.equal(join(once, route(once, 'C').id, 'end', endOf(once, route(once, 'A').id)).message, 'They are already joined.');
});

test('different floors get a riser between, up or down; one without a floor takes the other\u2019s', () => {
  for (const [a, b, way] of [['B1', 'L1', 'Up'], ['L1', 'B1', 'Down']]) {
    let state = two(a, b);
    if (way === 'Down') state = moveFloor(state, state.floors[1].id, 0);
    const out = join(state, route(state, 'C').id, 'start', endOf(state, route(state, 'A').id));
    assert.equal(out.riser, risers(out.state)[0].id);
    assert.deepEqual(brief(out.state).slice(1), [`${a} A N 6  `, `Riser  ${way} ?  `, `${b} C E 5  `]);
    assert.equal(risers(out.state)[0].pipes[0].dn, 100);
    const back = unjoin(out.state, route(out.state, 'C').id).state;
    assert.equal(risers(back).length, 0, 'the riser that the join made goes with its route');
  }
  const state = two('L1', 'Page 1');
  const out = join(state, route(state, 'C').id, 'start', endOf(state, route(state, 'A').id));
  assert.deepEqual([out.riser, floorOf(out.state, 'C')], [null, 'L1']);
});

test('on a riser the join is direct and the route keeps its floor', () => {
  let state = two('B1', 'Page 1');
  state = addRiser(state, route(state, 'A').id).state;
  const riser = risers(state)[0];
  const out = join(state, route(state, 'C').id, 'start', endOf(state, riser.id)).state;
  assert.deepEqual([floorOf(out, 'C'), risers(out).length], [null, 1]);
  assert.ok(checks(out).some((c) => c.text === 'C has no floor.'));
  const middle = join(state, route(state, 'C').id, 'start', { pipe: riser.pipes[0].id, at: 0.5 }).state;
  assert.deepEqual(brief(middle).map((t) => t.split(' ')[0]), ['B1', 'B1', 'Riser', 'Riser', '']);
});

// ------------------------------------------------------------------ routes

test('reverse: Pump and Tank change ends, a Fitting at the old end is dropped, branches stay at their tees', () => {
  const state = load('1,A,R,E,4,100,Tee,N,Pump', '2,A,R,S,3,100,Fitting,,', '3,A,S,N,2,100,,,1');
  const out = reverse(state, route(state, 'R').id);
  assert.equal(out.message, null);
  assert.deepEqual(brief(out.state), ['A R N 3 Tee Start', 'A R W 4 Pump ', 'A S N 2  1']);
  assert.match(reverse(out.state, route(out.state, 'S').id).message, /Unjoin/);
  const teed = load('1,A,R,E,4,100,Tee,N,');
  assert.match(reverse(teed, teed.pieces[0].id).message, /open end/);
  const alone = load('1,Riser,,Up,3,,,,Pump');
  const riser = reverse(alone, alone.pieces[0].id).state;
  assert.deepEqual(rowsOf(riser).rows.map((r) => [r.direction, r.end, r.from]), [['Down', 'Pump', 'Start']]);
});

test('turn and mirror take the floor group, Branch words too', () => {
  const state = load('1,B1,A,E,4,100,Tee,N,', '2,B1,A,NE,4,100,,,', '3,Riser,,Up,3,100,,,', '4,L1,B,E,4,100,,,');
  const right = turn(state, route(state, 'A').id, 1);
  assert.deepEqual(rowsOf(right).rows.map((r) => r.direction), ['S', 'SE', 'Up', 'E']);
  assert.equal(right.pieces[0].pipes[0].branch, 'E');
  assert.deepEqual(rowsOf(turn(right, route(right, 'A').id, -1)).rows, rowsOf(state).rows);
  assert.deepEqual(rowsOf(mirror(state, route(state, 'A').id)).rows.map((r) => r.direction), ['W', 'NW', 'Up', 'E']);
});

test('duplicate counts as the piece does; removing a route frees what left it; a riser is added up on a free end', () => {
  const state = load('1,A,R,E,4,100,Tee,N,', '2,A,R,E,3,100,Elbow 90,,', '3,A,S,N,2,100,,,1', '4,Riser,,Up,3,,,,');
  const copy = duplicate(state, route(state, 'R').id);
  assert.deepEqual(brief(copy).slice(-2), ['A R copy E 4 Tee Start', 'A R copy E 3 Elbow 90 ']);
  const without = removePiece(state, route(state, 'R').id);
  assert.deepEqual(without.pieces.map((p) => p.from), [null, without.pieces[1].from]);
  assert.deepEqual(brief(without), ['A S N 2  Start', 'Riser  Up 3  ']);
  const up = addRiser(two(), route(two(), 'C').id);
  assert.deepEqual(brief(up.state).at(-1), 'Riser  Up ?  ');
  assert.match(addRiser(up.state, route(up.state, 'C').id).message, /joined already/);
});

// ------------------------------------------------------------------ pipes

test('a changed direction or neighbour makes the elbow word beside it automatic', () => {
  const state = load('1,A,R,E,4,100,Elbow 45,,', '2,A,R,E,3,100,None,,', '3,A,R,N,2,100,,,');
  const [one, mid] = state.pieces[0].pipes.map((p) => p.id);
  assert.deepEqual(setDirection(state, mid, 'S').state.pieces[0].pipes.map((p) => p.end), ['', '', '']);
  assert.deepEqual(removePipe(state, mid).state.pieces[0].pipes.map((p) => p.end), ['', '']);
  assert.equal(setDn(setLength(state, one, 7), one, 63).pieces[0].pipes[0].dn, 65);
});

test('insert, split and cut leave the counts alone', () => {
  const state = load('1,A,R,E,4,100,Tee,N,', '2,A,R,S,3,100,,,', '3,A,R,S,1,100,Tank,,', '4,A,S,N,2,100,,,1');
  const [first] = state.pieces[0].pipes.map((p) => p.id);
  for (const make of [insertBefore, insertAfter]) {
    const out = make(state, first).state;
    assert.deepEqual(counts(out), counts(state));
    assert.equal(rowsOf(out).rows.length, rowsOf(state).rows.length + 1);
  }
  const halves = split(state, first).state;
  assert.deepEqual(brief(halves).slice(0, 2), ['A R E 2  Start', 'A R E 2 Tee ']);
  assert.deepEqual(counts(halves), counts(state));
  const parts = cut(state, first).state;
  assert.deepEqual(counts(parts), counts(state));
  assert.deepEqual(names(parts), ['R', 'Route 1', 'S']);
});

test('a removed pipe closes up; what left its end leaves the end before it, or is free', () => {
  const state = load('1,A,R,E,4,100,,,', '2,A,R,E,3,100,Tee,N,', '3,A,R,E,2,100,Tank,,', '4,A,S,N,2,100,,,2');
  const pipes = state.pieces[0].pipes.map((p) => p.id);
  assert.deepEqual(brief(removePipe(state, pipes[1]).state), ['A R E 4 Tee Start', 'A R E 2 Tank ', 'A S N 2  1']);
  // The tee stays when the pipe after it goes, so the tank has nowhere to move to.
  assert.deepEqual(brief(removePipe(state, pipes[2]).state), ['A R E 4  Start', 'A R E 3 Tee ', 'A S N 2  ']);
  const tank = load('1,A,R,E,4,100,,,', '2,A,R,E,2,100,Tank,,');
  assert.deepEqual(brief(removePipe(tank, tank.pieces[0].pipes[1].id).state), ['A R E 4 Tank Start']);
  const head = load('1,A,R,E,4,100,Tee,N,', '2,A,R,E,3,100,,,', '3,A,S,N,2,100,,,1');
  assert.deepEqual(brief(removePipe(head, head.pieces[0].pipes[0].id).state), ['A R E 3  Start', 'A S N 2  Start']);
  assert.match(removePipe(state, state.pieces[1].pipes[0].id).message, /only pipe/);
});

test('a riser takes only length, size and drawn length; a tee with something on it stays a tee', () => {
  const state = load('1,A,R,E,4,100,Tee,N,', '2,A,R,E,3,100,,,', '3,Riser,,Up,3,,,,1');
  const riser = risers(state)[0].pipes[0].id;
  for (const no of [setDirection(state, riser, 'N'), setEnd(state, riser, 'Tee'), split(state, riser), insertAfter(state, riser), removePipe(state, riser)]) {
    assert.ok(no.message);
    assert.equal(no.state, state);
  }
  assert.equal(setLength(state, riser, 9).pieces[1].pipes[0].length, 9);
  assert.match(setEnd(state, state.pieces[0].pipes[0].id, 'Elbow 90').message, /leaves this tee/);
});

// ------------------------------------------------------------------ checks

test('checks say what is blank, without a floor, apart, or wrong about a riser or an End', () => {
  let state = load('1,B1,A,E,,100,Elbow 90,,', '2,B1,A,E,,100,,,', '3,Page 1,C,E,1,,,,Start');
  assert.deepEqual(checks(state).map((c) => c.text), [
    'A: 2 lengths are blank.', 'C has no floor.', '2 parts of the sheet are not joined.',
    'A: End says Elbow 90, but the pipe goes straight on. The elbow is counted, the drawing follows the directions.',
  ]);
  state = load('1,B1,A,E,1,,,,', '2,Riser,,Up,3,,,,', '3,B1,C,E,1,,,,');
  assert.deepEqual(checks(state).map((c) => c.text), ['A riser joins two routes of B1.']);
  state = load('1,B1,A,E,1,,,,', '2,Riser,,Up,3,,,,', '3,L1,C,E,1,,,,', '4,L1,D,E,1,,,,Start', '5,Riser,,Up,3,,,,', '6,B1,E,E,1,,,,');
  assert.ok(checks(state).some((c) => c.text === 'A riser goes against the order of L1 and B1.'));
});

// ------------------------------------------------------------------ by hand

const starts = (state) => new Map(sheetOf(state).pipes.map((p) => [p.id, p.a.map((n) => Math.round(n * 10) / 10)]));
const shift = (before, after, id) => {
  const g = sheetOf(before).grid;
  const [a, b] = [starts(before).get(id), starts(after).get(id)];
  return [Math.round((b[0] - a[0]) / g.x), Math.round((b[1] - a[1]) / g.y)];
};
const threeFloors = () => load('1,B1,A,E,4,100,,,', '2,Riser,,Up,9,100,,,', '3,L1,C,E,4,100,,,', '4,Riser,,Up,9,100,,,', '5,L2,D,E,4,100,,,');

test('the first drag freezes the picture; sideways moves the component', () => {
  const state = threeFloors();
  const moved = dragPiece(state, route(state, 'C').id, [2, 0]);
  assert.ok(moved.placed && moved.pieces.every((p) => p.pipes.every((pipe) => pipe.squares !== null)));
  const ids = rowsOf(state).pipeIds;
  assert.deepEqual(ids.map((id) => shift(state, moved, id)), ids.map(() => [2, 0]));
  assert.equal(dragPiece(state, route(state, 'C').id, [0, 0]), state);
  assert.equal(tidy(moved).placed, null);
  assert.deepEqual(sheetOf(tidy(moved)).pipes, sheetOf(state).pipes);
});

test('up and down moves only the floor group; the risers give and stop at 2 squares', () => {
  const start = threeFloors();
  const state = dragPiece(start, route(start, 'A').id, [2, 0]);
  const [a, up1, c, up2, d] = rowsOf(state).pipeIds;
  const squares = (s) => [s.pieces[1].pipes[0].squares, s.pieces[3].pipes[0].squares];
  const moved = dragPiece(state, route(state, 'C').id, [0, -2]);
  assert.deepEqual([a, c, d].map((id) => shift(state, moved, id)), [[0, 0], [0, -2], [0, 0]]);
  assert.deepEqual(squares(moved), [squares(state)[0] + 1, squares(state)[1] - 1]);
  const far = dragPiece(state, route(state, 'C').id, [0, -100]);
  assert.equal(squares(far)[1], 2);
  const down = dragPiece(state, route(state, 'C').id, [0, 100]);
  assert.equal(squares(down)[0], 2);
  // Sideways by an odd step everything goes, and stays on the grid.
  const odd = dragPiece(state, route(state, 'C').id, [1, -3]);
  assert.equal(shift(state, odd, a)[0], 1);
  assert.equal(shift(state, odd, c)[0], 1);
  assert.equal(shift(state, odd, up1)[0], 1);
  assert.equal(shift(state, odd, up2)[0], 1);
  // A riser moves it all.
  const riser = dragPiece(state, risers(state)[0].id, [0, -4]);
  assert.deepEqual([a, c, d].map((id) => shift(state, riser, id)), [[0, -4], [0, -4], [0, -4]]);
});

test('a change that isn\u2019t a drag leaves the rest of a hand-placed drawing where it is', () => {
  let state = two();
  state = dragPiece(state, route(state, 'C').id, [4, 2]);
  const stays = (next, ...ids) => ids.forEach((id) => assert.deepEqual(shift(state, next, id), [0, 0]));
  const [a1, a2] = route(state, 'A').pipes.map((p) => p.id);
  const c = lastPipe(state, 'C');
  stays(renameRoute(state, route(state, 'A').id, 'Z'), a1, a2, c);
  stays(split(state, a2).state, a1, c);
  stays(removePiece(state, route(state, 'A').id), c);
  const joined = join(state, route(state, 'C').id, 'end', endOf(state, route(state, 'A').id)).state;
  stays(joined, a1, a2);
  stays(unjoin(joined, route(joined, 'C').id).state, a1, a2);
  const turned = reverse(state, route(state, 'C').id).state;
  stays(turned, a1, a2);
  assert.deepEqual(starts(turned).get(c), sheetOf(state).pipes.find((p) => p.id === c).b.map((n) => Math.round(n * 10) / 10));
});

/** Where a pipe starts on the lattice, which a new fit of the sheet doesn't change. */
const spot = (state, id) => positionsOf(state).get(id).start;

/** The boxes of the routes named, on the sheet, and whether they are clear of each other. */
const apart = (state, a, b) => {
  const found = sheetOf(state);
  const box = (name) => {
    const ids = new Set(route(state, name).pipes.map((p) => p.id));
    const points = found.pipes.filter((p) => ids.has(p.id)).flatMap((p) => [p.a, p.b]);
    return [0, 1].map((k) => [Math.min(...points.map((p) => p[k])), Math.max(...points.map((p) => p[k]))]);
  };
  const [one, two_] = [box(a), box(b)];
  return [0, 1].some((k) => one[k][1] < two_[k][0] || two_[k][1] < one[k][0]);
};
/** Two loops a floor, big enough that a riser of 4 squares leaves them on each other. */
const loops = (floorB) => load(
  '1,B1,A,E,40,100,,,', '2,B1,A,S,40,100,,,', '3,B1,A,W,40,100,,,', '4,L1,Z,E,1,100,,,Start',
  `5,${floorB},C,E,40,100,,,Start`, `6,${floorB},C,S,40,100,,,`, `7,${floorB},C,W,40,100,,,`,
);

test('a riser that a join puts into a hand-placed drawing is long enough at once, and only the joined side moves', () => {
  let state = moveFloor(loops('L1'), loops('L1').floors[1].id, 1);
  state = dragPiece(state, route(state, 'Z').id, [2, 0]);
  const out = join(state, route(state, 'C').id, 'start', endOf(state, route(state, 'A').id));
  assert.ok(out.riser && out.state.placed);
  assert.ok(apart(out.state, 'A', 'C'), 'the two floors are clear of each other');
  for (const name of ['A', 'Z']) for (const p of route(state, name).pipes) assert.deepEqual(spot(out.state, p.id), spot(state, p.id));
  // The other way round: C is dragged by its end onto the free start of A, so C is the side that moves.
  const under = join(state, route(state, 'C').id, 'end', { piece: route(state, 'A').id, at: 'start' });
  assert.ok(apart(under.state, 'A', 'C'));
  for (const p of route(state, 'A').pipes) assert.deepEqual(spot(under.state, p.id), spot(state, p.id));
});

test('a route put on another floor of a hand-placed drawing goes clear of what its riser joins, and nothing else moves', () => {
  let state = loops('L1');
  state = join(state, route(state, 'C').id, 'start', endOf(state, route(state, 'A').id)).state;
  state = addFloor(state);
  state = moveFloor(state, state.floors.at(-1).id, 0);
  state = dragPiece(state, route(state, 'Z').id, [2, 0]);
  assert.ok(apart(state, 'A', 'C'));
  for (const [name, other] of [['C', 'A'], ['A', 'C']]) {
    // The lowest floor is below A, the floor C moves to; then A moves below C's floor.
    const out = setFloor(state, route(state, name).id, name === 'C' ? state.floors[0].id : { new: 'High' });
    assert.ok(apart(out, 'A', 'C'), name);
    for (const p of [...route(state, other).pipes, ...route(state, 'Z').pipes]) assert.deepEqual(spot(out, p.id), spot(state, p.id), `${name}: ${other} moved`);
  }
});

test('the length of one pipe set by hand holds in the automatic drawing too', () => {
  const state = two();
  const id = lastPipe(state, 'A');
  const length = (s) => {
    const p = sheetOf(s).pipes.find((x) => x.id === id);
    return Math.round(Math.hypot(p.b[0] - p.a[0], p.b[1] - p.a[1]) / sheetOf(s).sheet.square);
  };
  assert.equal(length(setSquares(state, id, 9)), 9);
  assert.equal(length(setSquares(state, id, 0)), 1);
});

test('the sheet gives pipes, both ends of every piece and the tees; Floor and DN columns can go', () => {
  const state = addRows(newState(), ORDINARY.floors, 'x');
  const found = sheetOf(state);
  assert.equal(found.pipes.length, ORDINARY.floors.length);
  assert.equal(found.pieces.length, state.pieces.length);
  assert.ok(found.pieces.every((p) => p.start.point.length === 2 && typeof p.end.free === 'boolean'));
  assert.ok(found.tees.length >= 2 && found.sheet.square > 0 && found.sheet.origin.length === 2);
  const texts = (s) => sheetOf(s).sheet.items.filter((i) => i.type === 'text').map((i) => i.text);
  assert.ok(texts(state).includes('Floor') && texts(state).includes('DN'));
  const bare = setSettings(state, { showFloor: false, showDn: false, detailed: true });
  assert.ok(!texts(bare).includes('Floor') && !texts(bare).includes('DN') && texts(bare).includes('straight'));
});

test('undo is the old state: an action never changes it, and shares what it left alone', () => {
  const state = two();
  const copy = structuredClone(state);
  const next = setLength(state, lastPipe(state, 'A'), 99);
  assert.deepEqual(state, copy);
  assert.equal(next.pieces[1], state.pieces[1]);
});

test('a route that nobody named keeps a name of its own on the sheet, whichever list it came from', () => {
  const rows = (route) => readPipeList(`No.,Floor,Route,Direction,Length (m),DN,End,Branch,From\n1,A,${route},N,2,50,,,Start`).rows;
  let state = addRows(newState(), rows(''), 'one');
  state = addRows(state, rows('Route 1'), 'two');
  state = addRows(state, rows(''), 'three');
  state = addRows(state, rows('Route 2'), 'four');
  assert.deepEqual(state.pieces.map((p) => p.name), ['Route 1 (A)', 'Route 1 (B)', 'Route 1 (C)', 'Route 2']);
  // A name that someone chose is theirs, also twice.
  state = addRows(addRows(newState(), rows('Ring'), 'one'), rows('Ring'), 'two');
  assert.deepEqual(state.pieces.map((p) => p.name), ['Ring', 'Ring']);
});

// ------------------------------------------------------------------ what a review found

const more = (state, ...lines) => addRows(state, listOf(...lines), 'more');
const meets = (state) => checks(state).filter((c) => c.text.includes('meet without a riser'));
const texts = (state) => checks(state).map((c) => c.text);
const at = (state, name, t = 'end') => ({ pipe: route(state, name).pipes.at(-1).id, at: t });
const ends = (state, name) => route(state, name).pipes.map((p) => p.end);
/** B1 route A, a riser up, L1 route B. */
const stacked = () => load('1,B1,A,E,4,100,,,Pump', '2,Riser,,Up,3,100,,,', '3,L1,B,E,4,100,,,');
const points = (state) => [...positionsOf(state)].map(([id, p]) => `${id} ${p.start} ${p.end}`);

test('rows loaded into a hand-placed drawing get places of their own, so they can be joined and nothing else jumps', () => {
  let state = load('1,B1,A,E,4,100,,,Start', '2,B1,A,N,6,100,,,');
  state = dragPiece(state, route(state, 'A').id, [4, 2]);
  state = more(state, '1,B1,B,E,5,100,,,Start');
  assert.deepEqual(Object.keys(state.placed.roots).sort(), state.pieces.map((p) => p.id).sort());
  const b = positionsOf(state).get(route(state, 'B').pipes[0].id);
  for (const changed of [setLength(state, route(state, 'A').pipes[0].id, 20), setEnd(state, lastPipe(state, 'A'), 'Fitting').state,
    more(state, '1,B1,C,N,3,100,,,Start')]) {
    assert.deepEqual(positionsOf(changed).get(route(changed, 'B').pipes[0].id).start, b.start);
  }
  const joined = join(state, route(state, 'A').id, 'start', at(state, 'B', 0.5));
  assert.equal(joined.message, null);
});

test('floors that would meet at a point get a riser between, at either end of a riser too', () => {
  const state = more(stacked(), '1,L2,C,N,5,100,,,Start');
  const riser = risers(state)[0].pipes[0].id;
  for (const target of [{ pipe: route(state, 'B').pipes[0].id, at: 0 }, { pipe: riser, at: 'end' }]) {
    const out = join(state, route(state, 'C').id, 'start', target);
    assert.ok(out.riser);
    assert.equal(floorOf(out.state, 'C'), 'L2');
    assert.deepEqual(meets(out.state), []);
  }
  // A point of a riser that no route touches is joined directly.
  let open = load('1,B1,A,E,4,100,,,Pump');
  open = more(addRiser(open, route(open, 'A').id).state, '1,L2,C,N,5,100,,,Start');
  const direct = join(open, route(open, 'C').id, 'start', endOf(open, risers(open)[0].id));
  assert.equal(direct.riser, null);
  // A list may say what can't be: then the check says so.
  const odd = load('1,B1,A,E,4,100,,,Pump', '2,Riser,,Up,3,100,Tee,,', '3,L1,B,E,4,100,,,2', '4,L2,C,N,4,100,,,2');
  assert.equal(meets(odd).length, 1);
});

test('a join never loses a pump, tank or fitting without saying so', () => {
  const state = load('1,B1,A,E,4,100,Pump,,Start', '2,B1,A,E,4,100,,,', '3,B1,C,N,5,100,,,Start');
  const refused = join(state, route(state, 'C').id, 'start', { pipe: route(state, 'A').pipes[0].id, at: 'end' });
  assert.equal(refused.message, 'There is a pump here. Join beside it.');
  assert.equal(refused.state, state);
  // Two things at one point, at a free end and at a free start.
  const free = load('1,B1,A,E,4,100,Pump,,Start', '2,B1,C,N,5,100,,,Tank');
  assert.equal(join(free, route(free, 'C').id, 'start', at(free, 'A')).note, 'The tank at the start of C is left out: there is a pump here.');
  const starts = load('1,B1,A,E,4,100,,,Tank', '2,B1,C,N,5,100,,,Pump');
  assert.match(join(starts, route(starts, 'C').id, 'start', { piece: route(starts, 'A').id, at: 'start' }).note, /left out: there is a/);
});

test('unjoining puts back the End that was there, and the pump or tank', () => {
  for (const word of ['', 'Fitting', 'None', 'Elbow 45']) {
    for (const start of ['Start', 'Tank']) {
      for (const where of ['mid', 'free']) {
        const base = load(`1,B1,A,E,4,100,${word},,Start`, ...(where === 'mid' ? ['2,B1,A,E,4,100,,,'] : []), `3,B1,C,N,5,100,,,${start}`);
        const out = join(base, route(base, 'C').id, 'start', { pipe: route(base, 'A').pipes[0].id, at: 'end' }).state;
        const back = unjoin(out, route(out, 'C').id).state;
        const about = `${word} ${start} ${where}`;
        assert.deepEqual(ends(back, 'A'), ends(base, 'A'), about);
        assert.equal(route(back, 'C').start, start, about);
      }
    }
  }
  // A tee of its own stays one, also after what left it is removed with its pipe.
  const teed = load('1,B1,A,E,4,100,Tee,,Start', '2,B1,A,E,4,100,,,', '3,B1,C,N,5,100,,,Start');
  const out = join(teed, route(teed, 'C').id, 'start', { pipe: route(teed, 'A').pipes[0].id, at: 'end' }).state;
  assert.equal(ends(unjoin(out, route(out, 'C').id).state, 'A')[0], 'Tee');
});

test('removing a pipe keeps a pump or tank, or says why not', () => {
  const held = load('1,B1,A,E,4,100,Pump,,Start', '2,B1,A,E,4,100,Tee,,', '3,B1,A,E,4,100,,,', '4,B1,C,N,4,100,,,2');
  const refused = removePipe(held, route(held, 'A').pipes[1].id);
  assert.match(refused.message, /^There is a pump at the end of the pipe before/);
  assert.equal(refused.state, held);
  const moves = load('1,B1,A,E,4,100,,,Start', '2,B1,A,E,4,100,Pump,,', '3,B1,A,E,4,100,,,');
  assert.deepEqual(ends(removePipe(moves, route(moves, 'A').pipes[1].id).state, 'A'), ['Pump', '']);
  const both = load('1,B1,A,E,4,100,Pump,,Start', '2,B1,A,E,4,100,Tank,,', '3,B1,A,E,4,100,,,');
  const gone = removePipe(both, route(both, 'A').pipes[1].id);
  assert.equal(gone.note, 'The tank at the end of the removed pipe goes with it: there is a pump here.');
  assert.deepEqual(ends(gone.state, 'A'), ['Pump', '']);
});

test('every riser pipe is held against the floors at its own two ends', () => {
  // B1, a riser with a tee to L1 partway, on to L2.
  const state = load('1,B1,A,E,4,100,,,Pump', '2,Riser,,Up,3,100,Tee,E,', '3,Riser,,Up,3,100,,,', '4,L2,C,E,4,100,,,', '5,L1,B,E,4,100,,,2');
  assert.deepEqual(texts(state).filter((t) => t.includes('riser')), []);
  const l1 = state.floors.find((f) => f.name === 'L1').id;
  // L1 moved above L2: the pipe up to L1 stays Up, the one on to L2 turns down.
  const moved = moveFloor(state, l1, state.floors.length - 1);
  // It never doubles back by itself: it keeps its direction and the check speaks.
  assert.deepEqual(risers(moved)[0].pipes.map((p) => p.direction), ['Up', 'Up']);
  assert.deepEqual(texts(moved).filter((t) => t.includes('riser')), ['A riser goes past L2 to reach L1.']);
  // As loaded it says Up, though the pipe after the tee comes down.
  const wrong = load('1,B1,A,E,4,100,,,Pump', '2,Riser,,Up,3,100,Tee,E,', '3,Riser,,Up,3,100,,,', '4,B1,C,E,4,100,,,', '5,L1,B,E,4,100,,,2');
  assert.ok(texts(wrong).includes('A riser goes past B1 to reach L1.'));
  // A change in one part leaves the risers of another as they were.
  const two = more(wrong, '1,B1,D,E,4,100,,,Start');
  const off = setFloor(two, route(two, 'D').id, { new: 'Roof' });
  assert.deepEqual(risers(off)[0].pipes.map((p) => p.direction), ['Up', 'Up']);
});

test('a new direction keeps a length set by hand about as long', () => {
  let state = load('1,B1,A,E,4,100,,,Start', '2,B1,A,E,4,100,,,');
  state = setSquares(dragPiece(state, route(state, 'A').id, [2, 0]), route(state, 'A').pipes[0].id, 4);
  const id = route(state, 'A').pipes[0].id;
  assert.equal(setDirection(state, id, 'NE').state.pieces[0].pipes[0].squares, Math.round((4 * sizeOf('E')) / sizeOf('NE')));
});

test('a join that would leave a piece of pipe of no length is made at that end', () => {
  const state = load('1,B1,A,E,4,100,,,Start', '2,B1,C,N,5,100,,,Start');
  for (const [t, count] of [[0.999, 1], [0.001, 1], [0.5, 2]]) {
    const out = join(state, route(state, 'C').id, 'start', { pipe: route(state, 'A').pipes[0].id, at: t }).state;
    assert.equal(route(out, 'A').pipes.length, count, `${t}`);
    assert.ok(route(out, 'A').pipes.every((p) => p.length > 0), `${t}`);
  }
});

test('a riser of no length keeps no drawn length of 0, and a page name is no floor name', () => {
  let state = load('1,B1,A,E,4,100,,,Start', '2,Riser,,Up,0,100,,,', '3,L1,B,E,4,100,,,');
  state = dragPiece(state, route(state, 'B').id, [0, -4]);
  assert.ok(state.pieces.every((p) => p.pipes.every((x) => x.squares !== 0)));
  const renamed = renameFloor(state, state.floors[0].id, 'page 12');
  assert.match(renamed.message, /PDF Measure/);
  assert.equal(renamed.state, state);
});

test('unjoin takes away a riser that the join made, and no other', () => {
  const state = two('B1', 'L1');
  const out = join(state, route(state, 'C').id, 'start', at(state, 'A')).state;
  const typed = setLength(out, risers(out)[0].pipes[0].id, 3);
  assert.equal(risers(unjoin(typed, route(typed, 'C').id).state).length, 0);
  // Loaded, and added by hand: they stay.
  const loaded = stacked();
  assert.equal(risers(unjoin(loaded, route(loaded, 'B').id).state).length, 1);
  let hand = load('1,B1,A,E,4,100,,,Pump');
  hand = more(addRiser(hand, route(hand, 'A').id).state, '1,L1,C,N,5,100,,,Start');
  hand = join(hand, route(hand, 'C').id, 'start', endOf(hand, risers(hand)[0].id)).state;
  assert.equal(risers(unjoin(hand, route(hand, 'C').id).state).length, 1);
  const freed = unjoin(hand, risers(hand)[0].id).state;
  assert.equal(risers(freed).length, 1);
  assert.equal(risers(freed)[0].from, null);
});

test('two risers leaving one point have their far ends numbered apart', () => {
  const rows = listOf('1,B1,A,E,4,100,Tee,,Pump', '2,Riser,,Up,3,100,,,', '3,L1,B,E,4,100,Tee,N,', '4,L1,B,E,4,100,,,',
    '5,L1,E,N,2,100,,,3', '6,Riser,,Up,3,100,,,1', '7,L2,C,N,4,100,Tee,E,', '8,L2,C,N,4,100,,,', '9,L2,D,E,2,100,,,7');
  const names = tableOf(rows).sections.map((s) => s.name);
  assert.equal(new Set(names).size, names.length, names.join('; '));
});

test('joined end to end, the side without a pump is the one turned round', () => {
  const state = load('1,B1,A,E,4,100,,,Pump', '2,B1,C,N,5,100,,,Start');
  for (const [from, to] of [['A', 'C'], ['C', 'A']]) {
    const out = join(state, route(state, from).id, 'end', at(state, to)).state;
    assert.equal(route(out, 'A').from, null);
    assert.equal(route(out, 'A').start, 'Pump');
  }
  // Start to start, with the pump on the side that would have been turned: that side keeps its flow.
  const other = load('1,B1,A,E,4,100,,,Start', '2,B1,C,N,5,100,,,Pump');
  const starts = join(other, route(other, 'A').id, 'start', { piece: route(other, 'C').id, at: 'start' }).state;
  assert.deepEqual(route(starts, 'C').pipes.map((p) => p.direction), ['N']);
  assert.deepEqual(route(starts, 'A').pipes.map((p) => p.direction), ['W']);
});

test('a route joined partway up a riser has to be on a floor the riser passes', () => {
  // B1, a riser 8 up, L1; L2 is above both, and so is not passed.
  const state = load('1,B1,A,E,4,100,,,Pump', '2,Riser,,Up,8,100,,,', '3,L1,B,E,4,100,,,', '4,L2,C,N,5,100,,,Start', '5,B1,D,N,5,100,,,Start', '6,,F,N,5,100,,,Start');
  const riser = risers(state)[0];
  const middle = { pipe: riser.pipes[0].id, at: 0.5 };
  for (const [name, floor] of [['C', 'L2'], ['D', 'B1']]) {
    const out = join(state, route(state, name).id, 'start', middle);
    assert.equal(out.message, `${floor} is not between B1 and L1. Join it to the end of the riser.`);
    assert.equal(out.state, state);
  }
  // At the end of the riser it may: a riser goes on from there.
  assert.ok(join(state, route(state, 'C').id, 'start', endOf(state, riser.id)).riser);
  // One without a floor may join; a floor that isn't between, given later, is for the checks to say.
  const floorless = join(state, route(state, 'F').id, 'start', middle).state;
  assert.equal(floorOf(floorless, 'F'), null);
  const given = setFloor(floorless, route(floorless, 'F').id, floorless.floors.find((f) => f.name === 'L2').id);
  assert.deepEqual(risers(given)[0].pipes.map((p) => p.direction), ['Up', 'Up']);
  assert.ok(texts(given).includes('A riser goes past L1 to reach L2.'), texts(given).join());
  // A floor in between joins.
  const lifted = setFloor(state, route(state, 'B').id, state.floors.find((f) => f.name === 'L2').id);
  const between = join(lifted, route(lifted, 'C').id, 'start', middle);
  assert.equal(between.message, 'L2 is not between B1 and L2. Join it to the end of the riser.');
  const fits = setFloor(lifted, route(lifted, 'C').id, { new: 'Mid' });
  const mid = moveFloor(fits, fits.floors.find((f) => f.name === 'Mid').id, 1);
  assert.equal(join(mid, route(mid, 'C').id, 'start', { pipe: risers(mid)[0].pipes[0].id, at: 0.5 }).message, null);
  // One floor known: the riser's direction says which side there is room on.
  let open = load('1,L1,A,E,4,100,,,Pump', '2,Riser,,Up,8,100,,,', '3,B1,C,N,5,100,,,Start', '4,L2,D,N,5,100,,,Start', '5,L1,E,N,1,100,,,Start');
  open = moveFloor(open, open.floors.find((f) => f.name === 'B1').id, 0);
  const at = { pipe: risers(open)[0].pipes[0].id, at: 0.5 };
  assert.equal(join(open, route(open, 'C').id, 'start', at).message, 'B1 is not above L1. Join it to the end of the riser.');
  assert.equal(join(open, route(open, 'D').id, 'start', at).message, null);
});
