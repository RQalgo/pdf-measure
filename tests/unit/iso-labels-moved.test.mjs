// Labels moved by hand: kept in grid squares from what they belong to, placed first, and dropped with their thing.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addRows, freeze, moveLabel, newState, removePipe, sheetOf, tidy } from '../../js/iso/model.js';
import { SMALL } from '../../js/iso/sheet.js';
import { ORDINARY } from './iso-helpers.mjs';

const start = () => addRows(newState(), ORDINARY.tank, 'x');
const labelsOf = (state) => sheetOf(state).sheet.labels;
const middle = ({ box }) => [(box.left + box.right) / 2, (box.top + box.bottom) / 2];
const offset = (sheet, label) => middle(label).map((v, k) => (v - label.at[k]) / sheet.square);
const close = (a, b) => a.forEach((v, k) => assert.ok(Math.abs(v - b[k]) < 0.05, `${a} is not ${b}`));

test('every label has a key of its own, from its pipe', () => {
  const state = start();
  const keys = labelsOf(state).map((l) => l.key);
  assert.equal(new Set(keys).size, keys.length);
  const pipes = state.pieces[0].pipes.map((p) => p.id);
  assert.ok(keys.includes(pipes[0]), 'a length has the first pipe of its straight pipe');
  const every = state.pieces.flatMap((p) => p.pipes.map((pipe) => pipe.id));
  assert.ok(keys.some((key) => /^p\d+:end$/.test(key)), 'a name has its pipe and which end');
  assert.ok(keys.every((key) => every.includes(key.split(':')[0])));
});

test('a moved label stays that far from its thing, whatever the square size, and the others keep clear', () => {
  let state = start();
  const [first] = state.pieces[0].pipes;
  const other = labelsOf(state).find((l) => l.key.endsWith(':end'));
  const square = sheetOf(state).sheet.square;
  const onTop = middle(other).map((v, k) => (v - labelsOf(state).find((l) => l.key === first.id).at[k]) / square);
  // The length is put where the name of the start was: the name, which is placed first otherwise, gives way.
  state = moveLabel(state, first.id, onTop);
  const { sheet } = sheetOf(state);
  const length = sheet.labels.find((l) => l.key === first.id);
  assert.ok(length.moved);
  close(offset(sheet, length), onTop);
  assert.notDeepEqual(sheet.labels.find((l) => l.key === other.key).box, other.box);
  const bigger = sheetOf(addRows(freeze(state), ORDINARY.floors, 'more')).sheet;
  assert.ok(bigger.square < sheet.square);
  close(offset(bigger, bigger.labels.find((l) => l.key === first.id)), onTop);
});

test('a label stays inside the drawing area, and only a far one has a line to its thing', () => {
  const state = start();
  const key = state.pieces[0].pipes[0].id;
  const leaders = (s) => sheetOf(s).sheet.items.filter((x) => x.type === 'line' && x.color === SMALL).length;
  // A crowded length that was placed by itself may have a line already.
  const own = leaders(moveLabel(state, key, [1, 1]));
  assert.equal(leaders(moveLabel(state, key, [0, -8])), own + 1);
  const { sheet } = sheetOf(moveLabel(state, key, [-500, 500]));
  const { box } = sheet.labels.find((l) => l.key === key);
  assert.ok(box.left >= sheet.area.left - 0.01 && box.bottom <= sheet.area.bottom + 0.01);
});

test('a label goes with its pipe, Tidy puts all back, and a key of nothing is not taken', () => {
  const state = start();
  const last = state.pieces[0].pipes.at(-1).id;
  const moved = moveLabel(state, `${last}:end`, [2, 2]);
  assert.deepEqual(moved.labels, { [`${last}:end`]: [2, 2] });
  assert.equal(moveLabel(moved, `${last}:end`, [2, 2]), moved);
  assert.equal(moveLabel(moved, 'p999', [1, 1]), moved);
  assert.deepEqual(removePipe(moved, last).state.labels, {});
  assert.deepEqual(tidy(moved).labels, {});
});
