// Sheet files and moved labels: what an independent review found wrong.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  addRows, freeze, join, moveLabel, newState, renameRoute, reverse, setFfl, setLength, setSettings, setSquares, sheetOf, splitRoute,
  unjoin,
} from '../../js/iso/model.js';
import { brokenRule } from '../../js/iso/invariants.js';
import { PIPE, GRID } from '../../js/iso/sheet.js';
import { readPipeList } from '../../js/iso/pipe-list.js';
import { SheetFileError, readSheet, writeSheet } from '../../js/iso/save-file.js';
import { ORDINARY, listOf, randomLists } from './iso-helpers.mjs';

const text = (state) => JSON.stringify({ format: 'isometric-gen', version: 1, state });
const copy = (state) => JSON.parse(JSON.stringify(state));
const floors = () => freeze(addRows(newState(), ORDINARY.floors, 'x'));
const refused = (how, reason) => {
  const state = copy(floors());
  how(state);
  assert.throws(() => readSheet(text(state)), (err) => err instanceof SheetFileError && reason.test(err.message), String(reason));
};

/** What each label says, at which point: by these a moved one is still with its thing. */
const moved = (state) => sheetOf(state).sheet.labels.filter((l) => l.moved).map((l) => `${l.text} @${l.at.map(Math.round)}`).sort();

test('reversing keeps moved names and lengths at their points', () => {
  let state = freeze(addRows(newState(), listOf('1,G,A,E,5,150,,,Start', '2,G,A,N,5,100,,,', '3,G,A,E,5,80,,,', '4,G,A,E,3,80,,,', '5,G,A,N,5,50,,,'), 'x'));
  for (const label of sheetOf(state).sheet.labels) state = moveLabel(state, label.key, [2, 3]);
  const back = reverse(state, state.pieces[0].id);
  assert.equal(back.message, null);
  const texts = (s) => sheetOf(s).sheet.labels.filter((l) => l.moved).map((l) => l.text.replace(/^(Start|End).*|^Point \d+/, 'name')).sort();
  assert.deepEqual(texts(back.state), texts(state), 'every moved label is still a moved one');
  const points = (s) => moved(s).filter((l) => !/m @/.test(l)).map((l) => l.split(' @')[1]).sort();
  assert.deepEqual(points(back.state), points(state));
  assert.deepEqual(reverse(back.state, state.pieces[0].id).state.labels, state.labels);
});

test('a pipe cut by a join or a split takes its moved labels to the first half, and back when the halves merge', () => {
  let state = addRows(addRows(newState(), listOf('1,G,Main,E,10,100,,,Start', '2,G,Main,N,10,80,,,'), 'a'), listOf('1,G,Br,N,5,50,,,Start'), 'b');
  const first = state.pieces[0].pipes[0].id;
  state = moveLabel(moveLabel(state, first, [1, 1]), `${first}:start`, [2, 2]);
  const joined = join(state, state.pieces[1].id, 'start', { pipe: first, at: 0.5 });
  const half = joined.state.pieces[0].pipes[0].id;
  assert.notEqual(half, first);
  assert.deepEqual(joined.state.labels, { [half]: [1, 1], [`${half}:start`]: [2, 2] });
  assert.deepEqual(unjoin(joined.state, state.pieces[1].id).state.labels, state.labels);
  const split = splitRoute(state, first, 0.5).state;
  assert.deepEqual(Object.keys(split.labels).sort(), [split.pieces[0].pipes[0].id, `${split.pieces[0].pipes[0].id}:start`].sort());
});

test('numbers that would take all the memory are refused, and a tiny square draws the pipes without a grid', () => {
  const root = (s) => Object.keys(s.placed.roots)[0];
  refused((s) => { s.placed.roots[root(s)] = [1e9, 1e9]; }, /whole number in range/);
  refused((s) => { s.placed.roots[root(s)] = [0.5, 0.5]; }, /whole number/);
  refused((s) => { s.pieces[0].pipes[0].squares = 1e5; }, /squares is not a number in range/);
  assert.equal(setSquares(floors(), floors().pieces[0].pipes[0].id, 1e5).pieces[0].pipes[0].squares, 600);
  const state = copy(floors());
  state.placed.square = 0.001;
  const { sheet } = sheetOf(readSheet(text(state)));
  const lines = (s) => s.items.filter((i) => i.type === 'line');
  assert.ok(lines(sheet).filter((i) => i.color === PIPE).length > 3, 'the pipes are drawn');
  assert.equal(lines(sheet).filter((i) => i.color === GRID).length, 0);
  assert.ok(sheet.items.length < 500);
});

test('a file is never written that could not be loaded, and why is said', () => {
  const state = floors();
  assert.throws(() => writeSheet(setSettings(state, { title: 'x'.repeat(100_001) })), (err) => err instanceof SheetFileError
    && /would not load again: .*title is not a text/.test(err.message));
  const bad = { ...state, floors: state.floors.map((f) => ({ ...f, name: 'Same' })) };
  assert.throws(() => writeSheet(bad), /two floors have the same name/);
});

test('lengths and levels have the same limit where they are typed, loaded and read', () => {
  const state = floors();
  const [pipe] = state.pieces[0].pipes;
  assert.equal(setLength(state, pipe.id, 10001), state);
  assert.equal(setFfl(state, state.floors[0].id, -10001), state);
  assert.equal(setLength(state, pipe.id, 10000).pieces[0].pipes[0].length, 10000);
  assert.match(readPipeList('No.,Floor,Route,Direction,Length (m),DN,End,Branch,From\n1,G,A,E,1000000000,,,,').errors[0], /over 10000 m/);
  refused((s) => { s.pieces[0].pipes[0].length = 10001; }, /length is not a number in range/);
  refused((s) => { s.floors[0].ffl = 1e9; }, /ffl is not a number in range/);
});

test('no name is taken for the marks round the data', () => {
  const mark = '----- ISOMETRIC GEN DATA START -----';
  let state = renameRoute(floors(), floors().pieces[0].id, mark);
  state = setSettings(state, { title: mark, footer: '----- ISOMETRIC GEN DATA END -----' });
  assert.deepEqual(readSheet(writeSheet(state)), copy(state));
});

test('the next id, floor names and what a riser was made for are held to the rules of the app', () => {
  refused((s) => { s.nextId = 1000.5; }, /nextId is not a whole number/);
  refused((s) => { s.nextId = Number.MAX_SAFE_INTEGER; }, /nextId/);
  refused((s) => { s.floors[0].name = 'riser'; }, /name that no floor can have/);
  refused((s) => { s.floors[0].name = '  '; }, /name that no floor can have/);
  refused((s) => { s.floors[0].name = 'Page 3'; }, /name that no floor can have/);
  refused((s) => { s.floors[1].name = s.floors[0].name.toLowerCase(); }, /same name/);
  const riser = (s) => s.pieces.find((p) => p.kind === 'riser');
  refused((s) => { riser(s).madeFor = riser(s).id; }, /made for something it can/);
  refused((s) => { s.pieces[0].madeFor = riser(s).id; }, /made for something it can/);
});

test('no list that can be read makes floors that break the rules', () => {
  let state = newState();
  for (const rows of randomLists(200, 5)) {
    state = addRows(newState(), rows, 'x');
    assert.equal(brokenRule(state), null);
  }
  const rows = listOf('1,riser,A,E,2,,,,Start', '2,RISER,A,N,2,,,,', '3,Page 2,A,E,2,,,,', '4,"b ",A,N,2,,,,', '5,B,A,E,2,,,,');
  assert.equal(brokenRule(addRows(state, rows, 'y')), null);
});
