// Points, sections and totals.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { endKinds } from '../../js/iso/pipe-list.js';
import { tableOf } from '../../js/iso/sections.js';
import { ORDINARY, listOf, randomLists } from './iso-helpers.mjs';

const brief = (table) => table.sections.map((s) => [s.name, s.floor, s.dn, s.distance === null ? null : Number(s.distance.toFixed(2)),
  s.counts.count90 + s.counts.count45, s.counts.teesStraight + s.counts.teesBranch]);

test('one section until the floor or size changes; a fitting counts with the pipe it ends', () => {
  assert.deepEqual(brief(tableOf(ORDINARY.simple)), [['Pump to Fitting', 'B1', 100, 23.7, 3, 1]]);
  assert.deepEqual(brief(tableOf(ORDINARY.booster)), [
    ['Pump to Point 1', 'L5', 150, 10, 1, 2], ['Point 1 to Point 2', 'L5', 100, 6, 0, 1], ['Point 2 to Point 3', 'L5', 80, 4, 1, 0],
    ['Point 3 (riser)', 'Riser', 80, 6, 1, 0], ['Point 3 to Point 4', 'L4', 80, 7, 0, 1], ['Point 4 to Fitting', 'L4', 50, 3, 0, 0],
  ]);
});

test('points: numbered along the main path then the branches; a drawn branch doesn\u2019t split the main section', () => {
  const table = tableOf(ORDINARY.floors);
  assert.deepEqual(table.points.map((p) => [p.name, p.places.length]), [['Point 1', 1], ['Point 2', 1], ['Point 3', 1], ['Point 4', 1]]);
  assert.deepEqual(table.sections.map((s) => s.name), ['Pump to Point 1', 'Point 1 to Point 3', 'Point 3 to Point 4', 'Point 4 to Fitting', 'Point 2 to Fitting', 'Point 3 to Fitting']);
  // A tee with a drawn branch is a point, and the section goes past it.
  const tee = tableOf(listOf('1,A,Main,E,4,100,Tee,S,', '2,A,Main,E,4,100,,,', '3,A,Spur,S,4,100,,,1'));
  assert.deepEqual(tee.sections.map((s) => s.name), ['Start of Main to End of Main', 'Point 1 to End of Spur']);
});

test('a riser with nothing inside has one number; a tank or the end of the list keeps its name', () => {
  assert.deepEqual(tableOf(ORDINARY.tank).sections.map((s) => s.name), ['Pump to Point 1', 'Point 1 (riser)', 'Point 1 to Tank']);
  assert.deepEqual(tableOf(ORDINARY.tank).points.map((p) => p.places), [[2, 3]]);
  const top = tableOf(listOf('1,A,,E,4,100,Elbow 90,,Pump', '2,Riser,,Up,3,100,Tank,,'));
  assert.deepEqual(top.sections.map((s) => s.name), ['Pump to Point 1', 'Point 1 to Tank']);
  // A change of size inside the riser gives every place its own number.
  const split = tableOf(listOf('1,A,,E,4,100,Elbow 90,,Pump', '2,Riser,,Up,3,100,,,', '3,Riser,,Up,3,80,Elbow 90,,', '4,B,,E,4,80,,,'));
  assert.deepEqual(split.sections.map((s) => s.name), ['Pump to Point 1', 'Point 1 to Point 2', 'Point 2 to Point 3', 'Point 3 to End']);
});

test('names typed for points replace "Point n"', () => {
  assert.deepEqual(tableOf(ORDINARY.tank, { names: { 1: 'Plant room' } }).sections.map((s) => s.name), ['Pump to Plant room', 'Plant room (riser)', 'Plant room to Tank']);
});

test('without riser lengths the riser\u2019s bend goes to the next section', () => {
  const table = tableOf(ORDINARY.tank, { showRisers: false });
  assert.deepEqual(brief(table), [['Pump to Point 1', 'B1', 100, 16, 2, 1], ['Point 1 to Tank', 'Roof', 100, 17, 3, 0]]);
  assert.equal(table.riserNote, true);
  assert.equal(tableOf(ORDINARY.simple, { showRisers: false }).riserNote, false);
  // With nothing after it the riser hands to the section before; a branch that is all riser, to the section it leaves.
  const end = tableOf(listOf('1,A,,E,4,100,Elbow 90,,', '2,Riser,,Up,3,100,Elbow 90,,'), { showRisers: false });
  assert.deepEqual(end.sections.map((s) => s.counts.count90), [2]);
  const spur = tableOf(listOf('1,A,,E,4,100,Tee,Up,', '2,A,,E,4,80,,,', '3,Riser,,Up,3,100,Elbow 90,,1'), { showRisers: false });
  assert.deepEqual(spur.sections.map((s) => [s.counts.count90, s.counts.teesStraight + s.counts.teesBranch]), [[1, 1], [0, 0]]);
  // Nothing but risers: one row stays for the counts, without a distance.
  const only = tableOf(listOf('1,Riser,,Up,3,100,Elbow 90,,'), { showRisers: false });
  assert.deepEqual(only.sections.map((s) => [s.distance, s.counts.count90]), [[null, 1]]);
});

test('blank lengths make a section incomplete, with the known part', () => {
  const table = tableOf(listOf('1,A,,E,4,100,Elbow 90,,', '2,A,,N,,100,,,', '3,B,,E,,100,,,'));
  assert.deepEqual(table.sections.map((s) => [s.distance, s.incomplete]), [[4, true], [null, true]]);
  assert.equal(table.incompleteNote, true);
});

test('the fittings add up to the same with risers shown or hidden, and in the totals', () => {
  const total = (list) => list.reduce((sum, s) => { for (const k of Object.keys(sum)) sum[k] += s.counts[k]; return sum; },
    { count90: 0, count45: 0, teesStraight: 0, teesBranch: 0 });
  const names = { 90: 'count90', 45: 'count45', 'tee-straight': 'teesStraight', 'tee-branch': 'teesBranch' };
  for (const rows of [...Object.values(ORDINARY), ...randomLists(1500)]) {
    const expected = { count90: 0, count45: 0, teesStraight: 0, teesBranch: 0 };
    for (const kind of endKinds(rows)) if (kind) expected[names[kind]] += 1;
    for (const showRisers of [true, false]) {
      const table = tableOf(rows, { showRisers });
      assert.deepEqual(total(table.sections), expected, JSON.stringify(rows));
      assert.deepEqual(table.totals.overall.counts, expected);
      for (const group of [table.totals.byFloorDn, table.totals.byRoute]) assert.deepEqual(total(group), expected);
      for (const s of table.sections) assert.ok(s.name && !s.name.includes('undefined'), JSON.stringify([s.name, rows]));
    }
    const metres = rows.reduce((sum, r) => sum + (r.length ?? 0), 0);
    assert.ok(Math.abs((tableOf(rows).totals.overall.distance ?? 0) - metres) < 1e-9);
  }
});

test('counts given for a list with rows left out are used as they are', () => {
  const rows = listOf('1,A,,E,4,100,Tee,,', '2,A,,S,4,100,,,1');
  const table = tableOf(rows.slice(0, 1), { kinds: ['tee-branch'] });
  assert.equal(table.totals.overall.counts.teesBranch, 1);
});
