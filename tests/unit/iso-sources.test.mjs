// The loaded lists, floor names and ticks. All rows here are invented.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { endKinds, readPipeList } from '../../js/iso/pipe-list.js';
import { tableOf } from '../../js/iso/sections.js';
import { buildSheet } from '../../js/iso/sheet.js';
import { addSources, csvOut, current, floorBoxes, nameFloor, noSources, routeTicks, tickRoute } from '../../js/iso/sources.js';
import { listOf, randomLists } from './iso-helpers.mjs';

const load = (name, ...lines) => ({ name, rows: listOf(...lines) });
const one = () => load('one',
  '1,B1,Main,E,4,100,Tee,S,Pump', '2,B1,Main,E,3,100,Elbow 90,,', '3,Riser,,Up,6,100,Elbow 90,,', '4,L1,,N,2,100,,,',
  '5,B1,Spur,S,5,50,Elbow 90,,1', '6,B1,,E,2,50,,,');
const two = () => load('two', '1,B1,Main,N,3,100,Tee,E,', '2,B1,Main,N,3,100,,,', '3,B1,Side,E,4,100,,,1');
const state = () => addSources(noSources(), [one(), two()]);
const short = (rows) => rows.map((r) => [r.no, r.floor, r.route, r.from].join(' '));

test('numbers and From are renumbered, so two sources never clash', () => {
  assert.deepEqual(short(current(state()).rows), [
    '1 B1 Main Pump', '2 B1 Main ', '3 Riser  ', '4 L1  ', '5 B1 Spur 1', '6 B1  ', '7 B1 Main Start', '8 B1 Main ', '9 B1 Side 7',
  ]);
  const blank = addSources(noSources(), [load('a', ',,,E,1,,,,'), { name: 'b', rows: [{ ...listOf(',,,E,1,,,,')[0], from: '' }] }]);
  assert.deepEqual(current(blank).rows.map((r) => r.from), ['Start', 'Start']);
  assert.deepEqual(addSources(state(), [two()]).sources.map((s) => s.id), [1, 2, 3]);
});

test('a name box for each Floor but Riser; a typed name replaces it and an empty box does not', () => {
  let s = state();
  assert.deepEqual(floorBoxes(s.sources[0]), [{ floor: 'B1', name: '' }, { floor: 'L1', name: '' }]);
  s = nameFloor(s, 1, 'B1', ' Basement ');
  assert.equal(floorBoxes(s.sources[0])[0].name, 'Basement');
  assert.deepEqual(current(s).rows.map((r) => r.floor), ['Basement', 'Basement', 'Riser', 'L1', 'Basement', 'Basement', 'B1', 'B1', 'B1']);
  for (const typed of ['', '  ', 'riser']) assert.equal(current(nameFloor(s, 1, 'B1', typed)).rows[0].floor, 'B1', typed);
});

test('a tick per floor and route; rows without a Route go with the route above them', () => {
  const s = state();
  assert.deepEqual(routeTicks(s.sources[0]).map((t) => [t.floor, t.route, t.on]), [['B1', 'Main', true], ['L1', 'Main', true], ['B1', 'Spur', true]]);
  assert.deepEqual(routeTicks(addSources(noSources(), [load('plain', '1,B1,,E,1,,,,')]).sources[0]), []);
  // Unticking Main on B1 takes its rows and its riser, not Main on L1 nor the Main of the other source.
  const off = tickRoute(s, 1, { floor: 'B1', route: 'Main' }, false);
  assert.deepEqual(short(current(off).rows), ['1 L1  Start', '2 B1 Spur Start', '3 B1  ', '4 B1 Main Start', '5 B1 Main ', '6 B1 Side 4']);
  assert.equal(routeTicks(off.sources[0])[0].on, false);
  assert.deepEqual(current(tickRoute(off, 1, { floor: 'B1', route: 'Main' }, true)), current(s));
});

test('an unticked branch leaves its tee and gets a stub, and no count changes', () => {
  const s = tickRoute(state(), 1, { floor: 'B1', route: 'Spur' }, false);
  const { rows, kinds } = current(s);
  assert.equal(rows.length, 7);
  assert.equal(kinds[0], 'tee-straight');
  assert.deepEqual(endKinds(rows), kinds);
  const sheet = buildSheet(rows, { kinds });
  assert.deepEqual(sheet.messages, []);
  // A tee with no Branch written takes the way of the pipe that was left out.
  const bare = addSources(noSources(), [load('c', '1,B1,Main,E,4,100,Tee,,', '2,B1,Main,E,4,100,,,', '3,B1,Spur,N,4,100,,,1')]);
  assert.equal(current(tickRoute(bare, 1, { floor: 'B1', route: 'Spur' }, false)).rows[0].branch, 'N');
});

test('an end that only the left-out pipe explained is written in words, so CSV out reads back with the same counts', () => {
  const s = addSources(noSources(), [load('d', '1,B1,A,E,4,100,,,', '2,B1,B,N,4,100,,,')]);
  const off = tickRoute(s, 1, { floor: 'B1', route: 'B' }, false);
  assert.equal(current(off).rows[0].end, 'Elbow 90');
  const back = readPipeList(csvOut(off));
  assert.deepEqual([back.errors, endKinds(back.rows)], [[], ['90']]);
});

test('the same floor and size in two sources add up in the totals', () => {
  const { rows, kinds } = current(state());
  const sum = tableOf(rows, { kinds }).totals.byFloorDn.find((t) => t.floor === 'B1' && t.dn === 100);
  assert.equal(sum.distance, 17, '7 m from the one and 10 m from the other');
});

test('random lists with routes ticked off: CSV out reads back and counts what was ticked', () => {
  let tried = 0;
  randomLists(400, 7).forEach((rows, n) => {
    rows.forEach((row, i) => { row.route = `R${(i + n) % 3}`; });
    let s = addSources(noSources(), [{ name: 'x', rows }]);
    const ticks = routeTicks(s.sources[0]);
    if (readPipeList(csvOut(s)).errors.length) return; // made up lists can double back
    ticks.filter((_, i) => (n + i) % 2).forEach((t) => { s = tickRoute(s, 1, t, false); });
    const out = current(s);
    if (!out.rows.length) return;
    tried += 1;
    const back = readPipeList(csvOut(s));
    assert.deepEqual(back.errors, [], csvOut(s));
    assert.deepEqual(endKinds(back.rows), out.kinds, csvOut(s));
  });
  assert.ok(tried > 200, `${tried}`);
});
