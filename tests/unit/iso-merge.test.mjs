// Making one route of routes that follow each other. All rows here are invented.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addRows, join, merge, mergeProblem, newState, removePieces, rowsOf, setEnd, setItem } from '../../js/iso/model.js';
import { brokenRule } from '../../js/iso/invariants.js';
import { endKinds } from '../../js/iso/pipe-list.js';
import { tableOf } from '../../js/iso/sections.js';
import { readSheet, writeSheet } from '../../js/iso/save-file.js';
import { listOf } from './iso-helpers.mjs';

const load = (...lines) => addRows(newState(), listOf(...lines), 'typed');
const route = (state, name) => state.pieces.find((p) => p.name === name);
const id = (state, name) => route(state, name).id;
const ids = (state, ...names) => names.map((n) => id(state, n));
const end = (state, name, i = -1) => ({ pipe: route(state, name).pipes.at(i).id, at: 'end' });
const joined = (state, child, parent, i) => join(state, id(state, child), 'start', end(state, parent, i)).state;
const totals = (state) => {
  const counts = [0, 0, 0, 0];
  let metres = 0;
  for (const s of tableOf(rowsOf(state).rows).sections) {
    [s.counts.count90, s.counts.count45, s.counts.teesStraight, s.counts.teesBranch].forEach((n, i) => { counts[i] += n; });
    metres += s.distance ?? 0;
  }
  return { counts, metres };
};
const merged = (state, ...names) => {
  const out = merge(state, ids(state, ...names));
  assert.equal(out.message, null);
  assert.equal(brokenRule(out.state), null);
  assert.deepEqual(readSheet(writeSheet(out.state)), out.state);
  return out.state;
};

/** A, B and C one after the other: east, north, on. */
function three() {
  let state = load('1,L,A,E,4,100,,,Pump', '2,L,B,N,6,80,,,Start', '3,L,C,N,5,50,,,Start', '4,L,C,E,2,50,Tank,,');
  state = joined(state, 'B', 'A');
  return joined(state, 'C', 'B');
}

test('routes that follow each other become one, in the order of the flow and with the first name', () => {
  const state = three();
  const out = merged(state, 'C', 'A', 'B');
  assert.equal(out.pieces.length, 1);
  assert.equal(out.pieces[0].name, 'A');
  assert.deepEqual(out.pieces[0].pipes.map((p) => [p.length, p.dn]), [[4, 100], [6, 80], [5, 50], [2, 50]]);
  assert.equal(out.pieces[0].start, 'Pump');
  assert.equal(out.pieces[0].pipes.at(-1).end, 'Tank');
  assert.deepEqual(totals(out), totals(state));
  assert.deepEqual(endKinds(rowsOf(out).rows), endKinds(rowsOf(state).rows));
});

test('a branch that leaves one of them stays, and its tee keeps what it counts', () => {
  let state = load('1,L,A,E,4,100,,,Start', '2,L,B,E,6,100,,,Start', '3,L,Side,N,3,100,,,Start');
  // The side is joined first, so it is what goes on until it is named a branch by the merge.
  state = joined(joined(state, 'Side', 'A'), 'B', 'A');
  const out = merged(state, 'A', 'B');
  assert.equal(out.pieces.length, 2);
  assert.ok(route(out, 'A').pipes[0].end.startsWith('Tee'));
  assert.deepEqual(totals(out), totals(state));
});

test('a set of pumps and a tank at the outer ends stay', () => {
  let state = three();
  state = setItem(state, id(state, 'A'), 'start', { pumps: 3 });
  state = setItem(state, id(state, 'C'), 'end', { height: 8 });
  const out = merged(state, 'A', 'B', 'C');
  assert.equal(route(out, 'A').startSet.pumps, 3);
  assert.equal(route(out, 'A').pipes.at(-1).tank.height, 8);
  assert.deepEqual(totals(out), totals(state));
});

test('a joint that was set to count nothing still counts nothing', () => {
  let state = load('1,L,A,E,4,100,,,Start', '2,L,B,N,6,100,,,Start');
  state = joined(state, 'B', 'A');
  state = setEnd(state, route(state, 'A').pipes[0].id, 'None').state;
  assert.deepEqual(totals(merged(state, 'A', 'B')).counts, [0, 0, 0, 0]);
});

test('what can\u2019t be one route says why', () => {
  let state = load('1,L,A,E,4,100,,,Start', '2,L,A,E,4,100,,,', '3,L,B,N,6,100,,,Start', '4,L,C,N,6,100,,,Start', '5,M,D,N,6,100,,,Start');
  const why = (s, ...names) => mergeProblem(s, ids(s, ...names));
  assert.equal(why(state, 'A', 'B'), 'Join them first');
  assert.equal(why(state, 'A', 'D'), 'They are on different floors');
  assert.equal(why(joined(state, 'B', 'A', 0), 'A', 'B'), 'B is a branch of A');
  const both = joined(joined(state, 'B', 'A'), 'C', 'A');
  assert.equal(why(both, 'C', 'B', 'A'), 'C is a branch of A');
  assert.equal(why(both, 'A', 'B'), null);
  assert.equal(why(both, 'A', 'C'), null);
  assert.equal(why(both, 'B', 'C'), 'Join them first');
  assert.equal(merge(state, ids(state, 'A', 'B')).state, state);
});

test('several routes are removed as one change', () => {
  const state = three();
  const out = removePieces(state, ids(state, 'A', 'C'));
  assert.deepEqual(out.pieces.map((p) => p.name), ['B']);
  assert.equal(brokenRule(out), null);
});
