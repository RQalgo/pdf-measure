// The small changes of round 11: the bend at the foot of a riser, a length for every drawn pipe, the names of routes from
// several places, the floor of a new sheet and floors in the order of their levels. All rows here are invented.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  addFloor, addRows, canMoveFloor, cut, dragPiece, duplicate, join, moveFloor, newSheet, newState, renameFloor, renameRoute, rowsOf,
  setFfl, setHidden, setLength, setPath, sheetOf, splitRoute,
} from '../../js/iso/model.js';
import { drawingOf } from '../../js/iso/model-base.js';
import { viewOf } from '../../js/iso/model-view.js';
import { layoutRows } from '../../js/iso/layout.js';
import { readSheet, writeSheet } from '../../js/iso/save-file.js';
import { tableOf } from '../../js/iso/sections.js';
import { metresText, SMALL } from '../../js/iso/sheet.js';
import { writePipeList, readPipeList } from '../../js/iso/pipe-list.js';
import { listOf, randomLists } from './iso-helpers.mjs';

const load = (...lines) => addRows(newState(), listOf(...lines), 'typed');
const route = (state, name) => state.pieces.find((p) => p.name === name);
const names = (state) => state.pieces.filter((p) => p.kind === 'route').map((p) => p.name);
const bends = (sections) => sections.map((s) => [s.floor, s.counts.count90 + s.counts.count45]);
const tableFor = (state, options = {}) => {
  const { rows, pipeIds } = rowsOf(state);
  return tableOf(rows, { ...viewOf(state, pipeIds), ...options });
};

// ------------------------------------------------------------------ the bends of a riser

const BETWEEN = ['1,B1,A,E,4,100,Elbow 90,,Pump', '2,Riser,,Up,3,100,Elbow 90,,', '3,L1,B,E,4,100,,,'];

test('a riser between two routes has both its bends in its row; without riser rows nothing moves', () => {
  assert.deepEqual(bends(tableOf(listOf(...BETWEEN)).sections), [['B1', 0], ['Riser', 2], ['L1', 0]]);
  assert.deepEqual(bends(tableOf(listOf(...BETWEEN), { showRisers: false }).sections), [['B1', 1], ['L1', 1]]);
  // A tee stays with the route it is on.
  const tee = listOf('1,B1,A,E,4,100,Tee,E,', '2,Riser,,Up,3,100,,,');
  assert.deepEqual(tableOf(tee).sections.map((s) => [s.floor, s.counts.teesBranch]), [['B1', 1], ['Riser', 0]]);
});

test('a change of size on the riser, and a riser that starts or ends free', () => {
  const rows = listOf('1,B1,A,E,4,100,Elbow 45,,', '2,Riser,,Up,3,100,,,', '3,Riser,,Up,3,80,Elbow 90,,', '4,L1,B,E,4,80,,,');
  assert.deepEqual(tableOf(rows).sections.map((s) => [s.dn, s.counts.count45, s.counts.count90]), [[100, 0, 0], [100, 1, 0], [80, 0, 1], [80, 0, 0]]);
  assert.deepEqual(bends(tableOf(listOf('1,Riser,,Up,3,100,Elbow 90,,Pump', '2,L1,B,E,4,100,,,')).sections), [['Riser', 1], ['L1', 0]]);
  assert.deepEqual(bends(tableOf(listOf('1,B1,A,E,4,100,Elbow 90,,', '2,Riser,,Up,3,100,,,')).sections), [['B1', 0], ['Riser', 1]]);
  // A row of 0 m that only held the bend at the foot leaves the table with it.
  const bare = listOf('1,B1,A,E,4,100,,,', '2,B1,A,E,0,80,Elbow 90,,', '3,Riser,,Up,3,80,,,');
  assert.deepEqual(tableOf(bare).sections.map((s) => [s.floor, s.distance, s.counts.count90]), [['B1', 4, 0], ['Riser', 3, 1]]);
});

test('along a path against the flow, and with the floor beside the riser hidden', () => {
  const state = load(...BETWEEN);
  const last = (name) => ({ pipe: route(state, name).pipes.at(-1).id, at: 'end' });
  const first = { pipe: route(state, 'A').pipes[0].id, at: 'start' };
  const against = setPath(state, last('B'), first).state;
  // Passed downwards, the run into the riser is the one from the floor above.
  assert.deepEqual(bends(tableFor(against).sections), [['L1', 0], ['Riser', 2], ['B1', 0]]);
  assert.deepEqual(bends(tableFor(against, { showRisers: false }).sections), [['L1', 1], ['B1', 1]]);
  // What is hidden is not counted, and the riser keeps the bend it has itself.
  const spur = load(...BETWEEN, '4,B1,C,N,2,100,,,Start', '5,L1,D,E,2,100,,,Start');
  const hidden = setHidden(spur, route(spur, 'A').id, true);
  const total = (s, options) => tableFor(s, options).sections.reduce((n, x) => n + x.counts.count90, 0);
  assert.equal(total(hidden), total(hidden, { showRisers: false }));
});

// ------------------------------------------------------------------ a length for every pipe

/** The straight pipes that are drawn, and those that have a length, as "first row-last row". */
function labelled(state) {
  const { rows, squares, roots } = drawingOf(state);
  const { hidden } = viewOf(state, rowsOf(state).pipeIds);
  const { pipes, steps } = layoutRows(rows, { squares, roots, hidden });
  const drawn = pipes.filter((p) => (state.settings.showRisers || !p.riser) && p.rows.some((i) => steps[i]))
    .map((p) => `${p.rows[0]}-${p.rows.at(-1)}`);
  const found = sheetOf(state).sheet.labels.filter((l) => l.anchor[2] === 0.5).map((l) => `${l.anchor[0]}-${l.anchor[1]}`);
  return { drawn: drawn.sort(), found: found.sort() };
}

test('every drawn pipe has a length, on random sheets, dragged, joined, split and with typed lengths', () => {
  const lists = randomLists(400, 23).filter((rows) => !readPipeList(writePipeList(rows)).errors.length).slice(0, 80);
  const check = (state, what) => {
    const { drawn, found } = labelled(state);
    assert.deepEqual(found, drawn, what);
  };
  lists.forEach((rows, k) => {
    let state = addRows(addRows(newState(), rows, 'one'), lists[(k + 1) % lists.length], 'two');
    check(state, `list ${k}`);
    state = dragPiece(state, state.pieces[0].id, [4, 2]);
    check(state, `list ${k} dragged`);
    const pipe = state.pieces.at(-1).pipes[0].id;
    state = join(state, state.pieces[0].id, 'start', { pipe, at: 0.5 }).state;
    check(state, `list ${k} joined`);
    state = splitRoute(state, state.pieces[0].pipes[0].id, 0.3).state;
    check(state, `list ${k} split`);
    for (const value of [0, 0.02, 250]) {
      state = setLength(state, state.pieces[0].pipes[0].id, value);
      check(state, `list ${k} length ${value}`);
    }
  });
});

test('a pipe of 0 m that is drawn says so, and a very short one has two decimals', () => {
  assert.equal(metresText({ distance: 0.04, incomplete: false }), '0.04 m');
  assert.equal(metresText({ distance: 0.05, incomplete: false }), '0.1 m');
  assert.equal(metresText({ distance: 0, incomplete: false }), '0.0 m');
  const typed = load('1,A,P,E,4,100,,,', '2,A,P,N,3,100,,,');
  const state = setLength(typed, typed.pieces[0].pipes[1].id, 0);
  const drawn = { ...state, pieces: state.pieces.map((p) => ({ ...p, pipes: p.pipes.map((x) => ({ ...x, squares: 2 })) })) };
  assert.ok(sheetOf(drawn).sheet.labels.some((l) => l.text === '0.0 m'));
});

test('a length with no room beside its pipe has a thin line to it', () => {
  const rows = ['1,A,P,N,9,100,,,', '2,A,P,E,0.1,100,,,', '3,A,P,N,0.1,100,,,', '4,A,P,W,0.1,100,,,', '5,A,P,N,0.1,100,,,', '6,A,P,E,0.1,100,Tank,,'];
  const { sheet } = sheetOf(load(...rows));
  const lengths = sheet.labels.filter((l) => l.anchor[2] === 0.5);
  assert.equal(lengths.length, 6);
  for (const label of lengths) {
    const [a, b] = [sheet.ends[label.anchor[0]].a, sheet.ends[label.anchor[1]].b];
    let off = Infinity;
    for (let t = 0; t <= 1; t += 0.01) {
      const [x, y] = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
      off = Math.min(off, Math.hypot(Math.max(label.box.left - x, 0, x - label.box.right), Math.max(label.box.top - y, 0, y - label.box.bottom)));
    }
    const leads = sheet.items.some((i) => i.type === 'line' && i.color === SMALL
      && Math.abs(i.points[1][0] - Math.max(label.box.left, Math.min(label.box.right, i.points[0][0]))) < 0.01
      && Math.abs(i.points[1][1] - Math.max(label.box.top, Math.min(label.box.bottom, i.points[0][1]))) < 0.01);
    if (off > 10.5) assert.ok(leads, `${label.text} is ${off.toFixed(1)} off its pipe without a line`);
  }
});

// ------------------------------------------------------------------ names of routes from several places

const one = (name = 'Route 1', floor = 'A') => listOf(`1,${floor},${name},N,2,50,,,Start`);
const from = (...sources) => sources.reduce((state, source) => addRows(state, one(), source), newState());

test('default names from several pages or files are told apart, and never renumbered', () => {
  assert.deepEqual(names(from('Plan.pdf, page 2')), ['Route 1']);
  assert.deepEqual(names(from('Plan.pdf, page 1', 'Plan.pdf, page 2')), ['Route 1 (p1)', 'Route 1 (p2)']);
  // What the names of two files share is hidden, as on PDF Measure's tabs.
  assert.deepEqual(names(from('Sample tower block level 2 plan.csv', 'Sample tower block level 3 plan.csv')), ['Route 1 (\u2026block level 2 plan)', 'Route 1 (\u2026block level 3 plan)']);
  assert.deepEqual(names(from('Roof.csv', 'Basement.csv')), ['Route 1 (Roof)', 'Route 1 (Basement)']);
  // Both when both are needed; a file with one page among several files needs no page.
  assert.deepEqual(names(from('Roof.pdf, page 1', 'Roof.pdf, page 2', 'Plant.pdf, page 1')),
    ['Route 1 (Roof, p1)', 'Route 1 (Roof, p2)', 'Route 1 (Plant)']);
  const long = names(from('Sample commercial building chilled water.csv', 'x.csv'))[0];
  assert.ok(long.length <= 'Route 1 ()'.length + 24 && long.includes('\u2026'), long);
});

test('a name a person typed is never touched, and the same source again is numbered', () => {
  let state = from('Roof.csv');
  state = renameRoute(state, state.pieces[0].id, 'Sprinkler');
  state = addRows(state, one(), 'Plant.csv');
  assert.deepEqual(names(state), ['Sprinkler', 'Route 1']);
  assert.deepEqual(names(from('Roof.csv', 'Roof.csv', 'Roof.csv')), ['Route 1', 'Route 1 (2)', 'Route 1 (3)']);
  assert.deepEqual(names(from('Roof.csv', 'Roof.csv', 'Plant.csv')), ['Route 1 (Roof)', 'Route 1 (Roof) (2)', 'Route 1 (Plant)']);
  // Renamed, it is no default name any more, and keeps that name.
  let two = from('Roof.csv', 'Plant.csv');
  two = renameRoute(two, two.pieces[0].id, 'Route 9');
  assert.deepEqual([two.pieces[0].auto, two.pieces[0].name], [undefined, 'Route 9']);
  // Names read back from an exported list stay as they are.
  const state2 = from('Roof.csv', 'Plant.csv');
  const back = addRows(newState(), readPipeList(writePipeList(rowsOf(state2).rows)).rows, 'export.csv');
  assert.deepEqual(names(back), names(state2));
});

test('a part cut off and a copy are not default names of their own, and the file keeps what tells routes apart', () => {
  let state = addRows(addRows(newState(), listOf('1,A,Route 1,N,2,50,,,Start', '2,A,Route 1,E,2,50,,,'), 'Roof.csv'), one(), 'Plant.csv');
  assert.deepEqual(names(cut(state, state.pieces[0].pipes[0].id).state), ['Route 1 (Roof)', 'Route 2', 'Route 1 (Plant)']);
  assert.equal(duplicate(state, state.pieces[0].id).pieces.at(-1).name, 'Route 1 (Roof) copy');
  assert.deepEqual(readSheet(writeSheet(state)), state);
});

// ------------------------------------------------------------------ floors

const floorNames = (state) => state.floors.map((f) => f.name);

test('a new sheet has one empty floor, which gives way to a list that names floors', () => {
  assert.deepEqual(floorNames(newSheet()), ['Floor 1']);
  assert.deepEqual(floorNames(addRows(newSheet(), one('Route 1', 'B1'), 'x')), ['B1']);
  assert.deepEqual(floorNames(addRows(newSheet(), one('Route 1', ''), 'x')), ['Floor 1']);
  assert.equal(addRows(newSheet(), one('Route 1', ''), 'x').pieces[0].floor, null);
  const renamed = renameFloor(newSheet(), newSheet().floors[0].id, 'Ground').state;
  const levelled = setFfl(newSheet(), newSheet().floors[0].id, 0);
  for (const state of [renamed, levelled, addFloor(newSheet())]) {
    assert.equal(addRows(state, one('Route 1', 'B1'), 'x').floors.length, state.floors.length + 1);
  }
  const hidden = setHidden(newSheet(), newSheet().floors[0].id, true);
  assert.deepEqual(addRows(hidden, one('Route 1', 'B1'), 'x').hidden, []);
});

/** A sheet with these floors, bottom first, then the levels typed one by one. */
function stack(floors, levels) {
  let state = newState();
  for (const name of floors) {
    state = addFloor(state);
    state = renameFloor(state, state.floors.at(-1).id, name).state;
  }
  for (const [name, ffl] of levels) state = setFfl(state, state.floors.find((f) => f.name === name).id, ffl);
  return state;
}

test('floors sort by their typed levels; one without keeps its place above its neighbour', () => {
  assert.deepEqual(floorNames(stack(['A', 'B', 'C'], [['A', 7], ['B', 3], ['C', -2.5]])), ['C', 'B', 'A']);
  assert.deepEqual(floorNames(stack(['A', 'B', 'C'], [['A', -1], ['C', -4]])), ['C', 'A', 'B']);
  // Below all typed stays below; equal levels keep their order.
  assert.deepEqual(floorNames(stack(['x', 'A', 'B', 'C'], [['A', 5], ['B', 5], ['C', 1]])), ['x', 'C', 'A', 'B']);
  // Changing and clearing a level.
  let state = stack(['A', 'B', 'C'], [['A', 0], ['B', 3], ['C', 6]]);
  const id = (name) => state.floors.find((f) => f.name === name).id;
  state = setFfl(state, id('C'), 1);
  assert.deepEqual(floorNames(state), ['A', 'C', 'B']);
  state = setFfl(state, id('C'), null);
  assert.deepEqual(floorNames(state), ['A', 'C', 'B']);
});

test('a move that would go against typed levels is not offered, and a saved sheet is not reordered', () => {
  const state = stack(['A', 'B', 'C', 'D'], [['A', 0], ['B', 3], ['D', 3]]);
  const can = (name, by) => {
    const at = state.floors.findIndex((f) => f.name === name);
    return canMoveFloor(state, state.floors[at].id, at + by);
  };
  assert.deepEqual(floorNames(state), ['A', 'B', 'C', 'D']);
  assert.deepEqual([can('A', 1), can('B', -1), can('B', 1), can('C', -1), can('C', 1), can('D', -1), can('A', -1)],
    [false, false, true, true, true, true, false]);
  const wrong = moveFloor(state, state.floors[0].id, 3);
  assert.deepEqual(floorNames(readSheet(writeSheet(wrong))), floorNames(wrong));
});

test('risers follow the floors that sort', () => {
  let state = load('1,A,P,E,4,100,,,', '2,Riser,,Up,3,100,,,', '3,B,Q,E,4,100,,,');
  const id = (name) => state.floors.find((f) => f.name === name).id;
  state = setFfl(setFfl(state, id('B'), 0), id('A'), 4);
  assert.deepEqual(floorNames(state), ['B', 'A']);
  assert.equal(state.pieces.find((p) => p.kind === 'riser').pipes[0].direction, 'Down');
});
