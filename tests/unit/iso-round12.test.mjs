// Round 12: stubs at tees under reversing, and letters for files in route names.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addRows, freeze, newState, removePiece, renameRoute, reverse, rowsOf } from '../../js/iso/model.js';
import { fileLetters, namesItsPage, sourceText } from '../../js/iso/route-names.js';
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

// ------------------------------------------------------------------ letters for files

const one = (name = 'Route 1') => listOf(`1,A,${name},N,2,50,,,Start`);
const add = (state, source, name) => addRows(state, one(name), source);
const names = (state) => state.pieces.map((p) => p.name);
const letters = (state) => [...fileLetters(state.pieces)].map(([file, letter]) => `${letter}=${file}`);

test('a file has one letter on the whole sheet, in the order in which the files came', () => {
  let state = add(newState(), 'x.csv', 'Route 2');
  state = add(state, 'y.csv');
  state = add(state, 'z.csv');
  assert.deepEqual(names(state), ['Route 2', 'Route 1 (A)', 'Route 1 (B)']);
  // x comes later into a clash, and takes the first letter that is free.
  state = add(state, 'x.csv', 'Route 1');
  assert.deepEqual(names(state), ['Route 2', 'Route 1 (A)', 'Route 1 (B)', 'Route 1 (C)']);
  // In another group a file keeps its letter.
  state = add(add(state, 'z.csv', 'Route 7'), 'y.csv', 'Route 7');
  assert.deepEqual(names(state).slice(-2), ['Route 7 (B)', 'Route 7 (A)']);
  assert.deepEqual(letters(state), ['A=y.csv', 'B=z.csv', 'C=x.csv']);
});

test('a file keeps its letter when others are removed, and no two files share one', () => {
  let state = add(add(add(newState(), 'x.csv'), 'y.csv'), 'z.csv');
  state = removePiece(state, state.pieces[0].id);
  state = add(state, 'w.csv');
  assert.deepEqual(names(state), ['Route 1 (B)', 'Route 1 (C)', 'Route 1 (A)']);
  assert.equal(new Set(fileLetters(state.pieces).values()).size, 3);
});

test('typed names give no letter', () => {
  let state = add(newState(), 'x.csv', 'Route 1 (A)');
  state = add(add(state, 'y.csv'), 'z.csv');
  assert.deepEqual(names(state), ['Route 1 (A)', 'Route 1 (A)', 'Route 1 (B)']);
  assert.deepEqual(letters(state), ['A=y.csv', 'B=z.csv']);
  state = renameRoute(state, state.pieces[1].id, 'Route 1 (Q)');
  assert.deepEqual(letters(state), ['B=z.csv']);
});

test('after Z comes AA', () => {
  let state = newState();
  for (let k = 0; k < 28; k++) state = add(state, `file ${k}.csv`);
  assert.deepEqual(names(state).slice(25), ['Route 1 (Z)', 'Route 1 (AA)', 'Route 1 (AB)']);
});

test('an older long name stays as loaded until its group is renamed by a load', () => {
  let state = add(add(newState(), 'Roof.csv'), 'GF.csv');
  const old = { ...state, pieces: state.pieces.map((p, i) => ({ ...p, name: ['Route 1 (Roof)', 'Route 1 (GF)'][i] })) };
  assert.deepEqual(letters(old), []);
  assert.deepEqual(names(add(old, 'Roof.csv', 'Route 5')), ['Route 1 (Roof)', 'Route 1 (GF)', 'Route 5']);
  assert.deepEqual(names(add(old, 'Plant.csv')), ['Route 1 (A)', 'Route 1 (B)', 'Route 1 (C)']);
});

test('the grey line says the file\u2019s letter; a name with the page says its source where there is one file', () => {
  const state = add(add(newState(), 'Plan.pdf, page 1'), 'Plant.pdf, page 2');
  assert.deepEqual(sourceText('Plan.pdf, page 1', fileLetters(state.pieces), (s) => s), { text: 'A: Plan.pdf, page 1', title: 'A: Plan.pdf, page 1' });
  const pages = add(add(newState(), 'Plan.pdf, page 1'), 'Plan.pdf, page 2');
  assert.deepEqual(pages.pieces.map(namesItsPage), [true, true]);
  assert.equal(namesItsPage(add(newState(), 'Plan.pdf, page 1').pieces[0]), false);
  assert.deepEqual(state.pieces.map(namesItsPage), [false, false]);
});
