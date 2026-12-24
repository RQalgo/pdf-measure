// What shows and what the table lists: hidden floors and routes, a table from one point to another, and the arrows of
// flow. All rows here are invented.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  addRows, checks, clearPath, hiddenPieces, newState, removePiece, reverse, rowsOf, setHidden, setPath, setSettings, sheetOf, splitRoute,
} from '../../js/iso/model.js';
import { crosses } from '../../js/iso/labels.js';
import { tableOf } from '../../js/iso/sections.js';
import { viewOf } from '../../js/iso/model-view.js';
import { buildSheet, PIPE } from '../../js/iso/sheet.js';
import { ORDINARY, listOf } from './iso-helpers.mjs';

const load = (...lines) => addRows(newState(), listOf(...lines), 'typed');
const route = (state, name) => state.pieces.find((p) => p.name === name);
const pipe = (state, name, i = -1) => route(state, name).pipes.at(i).id;
const end = (state, name, i = -1) => ({ pipe: pipe(state, name, i), at: 'end' });
const start = (state, name, i = 0) => ({ pipe: pipe(state, name, i), at: 'start' });
const floor = (state, name) => state.floors.find((f) => f.name === name).id;
const tableFor = (state, options = {}) => {
  const { rows, pipeIds } = rowsOf(state);
  return tableOf(rows, { ...viewOf(state, pipeIds), ...options });
};
const brief = (state, options) => tableFor(state, options).sections.map((s) => [s.name, s.floor, s.dn, s.distance,
  s.counts.count90, s.counts.count45, s.counts.teesStraight, s.counts.teesBranch].join(' '));
const texts = (state) => checks(state).map((c) => c.text);
const shownNames = (state) => sheetOf(state).sheet.labels.map((l) => l.text).filter((t) => !/\d m|^\?/.test(t));

/** A main of three pipes with a branch at each of its two tees. */
const tree = () => load('1,A,Main,E,4,100,Tee,S,Pump', '2,A,Main,E,6,100,Tee,N,', '3,A,Main,E,5,80,Elbow 90,,', '4,A,Main,S,2,80,Fitting,,',
  '5,A,South,S,3,100,,,1', '6,A,North,N,7,50,,,2');

// ------------------------------------------------------------------ path

test('a path lists only the pipes on the way, with points 1 to N', () => {
  const state = setPath(tree(), start(tree(), 'Main'), end(tree(), 'North')).state;
  // The tee inside the first section counts straight and gets no number; the one where the way turns is a branch tee.
  assert.deepEqual(brief(state), ['Pump to Point 1 A 100 10 0 0 1 1', 'Point 1 to Point 2 A 50 7 0 0 0 0']);
  assert.deepEqual(tableFor(state).points.map((p) => p.name), ['Point 1', 'Point 2']);
  assert.deepEqual(shownNames(state), ['Point 1', 'Point 2']);
  assert.deepEqual(brief(clearPath(state)), brief(tree()));
});

test('a path may run against the flow and turn into a branch', () => {
  const state = setPath(tree(), end(tree(), 'North'), end(tree(), 'South')).state;
  // Up the north branch backwards, back along the main through its tee, then down the south branch.
  assert.deepEqual(brief(state), ['Point 1 to Point 2 A 50 7 0 0 0 1', 'Point 2 to Point 3 A 100 9 0 0 0 1']);
  const back = setPath(tree(), end(tree(), 'Main'), start(tree(), 'Main')).state;
  assert.deepEqual(brief(back), ['Fitting to Point 1 A 80 7 1 0 1 0', 'Point 1 to Pump A 100 10 0 0 1 0']);
});

test('at the last point counts what the list counts there, at the first nothing', () => {
  const state = tree();
  const one = setPath(state, end(state, 'Main', 1), end(state, 'Main', 2)).state;
  assert.deepEqual(brief(one), ['Point 1 to Point 2 A 80 5 1 0 0 0']);
});

test('a tee written as one kind keeps it on its own run, either way', () => {
  const state = load('1,A,Main,E,4,100,Tee (branch),N,', '2,A,Main,E,6,100,,,', '3,A,Spur,N,3,100,,,1');
  const along = setPath(state, start(state, 'Main'), end(state, 'Main')).state;
  assert.equal(tableFor(along).sections[0].counts.teesBranch, 1);
  const against = setPath(state, end(state, 'Main'), start(state, 'Main')).state;
  assert.equal(tableFor(against).sections[0].counts.teesBranch, 1);
  // Off that run the way itself says it: from the spur back to the start is a turn, on to the far end too.
  const spur = setPath(state, end(state, 'Spur'), end(state, 'Main')).state;
  assert.equal(tableFor(spur).sections[0].counts.teesBranch, 1);
});

test('a path follows its points when a route is turned round or cut, and goes with its pipe', () => {
  let state = load('1,A,Main,E,4,100,Elbow 90,,', '2,A,Main,N,6,100,,,');
  state = setPath(state, start(state, 'Main'), end(state, 'Main', 0)).state;
  assert.deepEqual(brief(state), ['Point 1 to Point 2 A 100 4 1 0 0 0']);
  const turned = reverse(state, route(state, 'Main').id).state;
  assert.equal(tableFor(turned).sections[0].distance, 4);
  assert.deepEqual([turned.path.from.at, turned.path.to.at], ['end', 'start']);
  const cut = splitRoute(state, pipe(state, 'Main', 0), 0.5).state;
  assert.equal(tableFor(cut).sections.reduce((n, s) => n + s.distance, 0), 4);
  assert.equal(removePiece(state, route(state, 'Main').id).path, null);
});

test('two points that are not joined, or one twice, are refused; what comes apart later is said', () => {
  const state = load('1,A,Main,E,4,100,,,', '2,A,Other,N,6,100,,,Start');
  assert.equal(setPath(state, start(state, 'Main'), end(state, 'Other')).message, 'These two points are not joined.');
  assert.equal(setPath(state, start(state, 'Main'), start(state, 'Main')).message, 'Pick two different points.');
  const apart = { ...state, path: { from: start(state, 'Main'), to: end(state, 'Other') } };
  assert.deepEqual(brief(apart), brief(state));
  assert.ok(texts(apart).includes('The start and end of the table are no longer joined.'));
});

// ------------------------------------------------------------------ hidden

test('a hidden branch is not listed or drawn, and its tee looks as a tee to elsewhere', () => {
  const state = tree();
  const hidden = setHidden(state, route(state, 'North').id, true);
  // Both tees of the main still count as they did.
  assert.deepEqual(brief(hidden), ['Pump to Point 2 A 100 10 0 0 2 0', 'Point 2 to Fitting A 80 7 1 0 0 0', 'Point 1 to End of South A 100 3 0 0 0 0']);
  const all = sheetOf(state);
  const found = sheetOf(hidden);
  assert.equal(found.pipes.length, all.pipes.length - 1);
  assert.ok(!found.pieces.some((p) => p.id === route(state, 'North').id));
  // The stub with its ellipse stands where the branch was.
  const ellipses = (s) => s.sheet.items.filter((i) => i.type === 'ellipse').length;
  assert.equal(ellipses(found), ellipses(all) + 1);
  // What is left keeps its place, and the list keeps every row.
  assert.deepEqual(rowsOf(hidden).rows, rowsOf(state).rows);
  assert.deepEqual(setHidden(hidden, route(state, 'North').id, false).hidden, []);
});

test('a branch whose main is hidden starts as a piece of its own', () => {
  const state = load('1,A,Main,E,4,100,Tee,N,', '2,A,Main,E,6,100,,,', '3,B,Up,N,3,100,,,1');
  const hidden = setHidden(state, floor(state, 'A'), true);
  // The riser between them has all the routes of one end hidden.
  assert.deepEqual([...hiddenPieces(hidden)].sort(), hidden.pieces.filter((p) => p.name !== 'Up').map((p) => p.id).sort());
  assert.deepEqual(tableFor(hidden).sections.map((s) => s.name), ['Start of Up to End of Up']);
});

test('routes without a floor are hidden together; gone ids are dropped; a part wholly hidden leaves no gap', () => {
  const state = load('1,Page 1,A,E,4,100,,,', '2,B1,C,N,5,100,,,Start', '3,B1,D,E,5,100,,,Start');
  const none = setHidden(state, 'none', true);
  assert.deepEqual([...hiddenPieces(none)], [route(state, 'A').id]);
  assert.equal(setHidden(state, 'r999', true), state);
  const one = setHidden(state, route(state, 'C').id, true);
  assert.deepEqual(removePiece(one, route(state, 'C').id).hidden, []);
  const without = removePiece(state, route(state, 'C').id);
  const place = (s, name) => sheetOf(s).pipes.find((p) => p.id === pipe(state, name));
  assert.deepEqual(place(one, 'D'), place(without, 'D'));
  // Everything hidden leaves an empty drawing.
  const empty = setHidden(setHidden(state, 'none', true), floor(state, 'B1'), true);
  assert.deepEqual([sheetOf(empty).pipes, sheetOf(empty).sheet.labels, sheetOf(empty).sheet.table.sections], [[], [], []]);
});

test('a path through something hidden lists the rest and says so', () => {
  let state = setPath(tree(), start(tree(), 'Main'), end(tree(), 'North')).state;
  state = setHidden(state, route(state, 'Main').id, true);
  assert.deepEqual(brief(state), ['Point 1 to Point 2 A 50 7 0 0 0 0']);
  assert.ok(texts(state).includes('The table runs through something hidden.'));
});

// ------------------------------------------------------------------ arrows

const arrows = (sheet) => sheet.items.filter((i) => i.type === 'polygon' && i.fill === PIPE && !i.stroke);

test('each straight pipe has an arrow along the flow that no label lies on; the setting takes them off', () => {
  for (const [name, rows] of Object.entries(ORDINARY)) {
    const sheet = buildSheet(rows);
    assert.ok(arrows(sheet).length, name);
    for (const { points } of arrows(sheet)) {
      for (const label of sheet.labels) {
        if (!label.clear) continue;
        for (let k = 0; k < 3; k++) assert.ok(!crosses(points[k], points[(k + 1) % 3], label.box), `${name}: ${label.text} on an arrow`);
      }
    }
    assert.equal(arrows(buildSheet(rows, { showFlow: false })).length, 0, name);
  }
  // One pipe going east: the tip is down and to the right of the back.
  const [[tip, left, right]] = arrows(buildSheet(listOf('1,A,,E,9,100,,,'))).map((a) => a.points);
  assert.ok(tip[0] > left[0] && tip[0] > right[0] && tip[1] > (left[1] + right[1]) / 2);
  assert.ok(Math.abs(Math.hypot(left[0] - right[0], left[1] - right[1]) - 5) < 0.01);
  const state = load('1,A,Main,E,4,100,,,');
  assert.equal(arrows(sheetOf(setSettings(state, { showFlow: false })).sheet).length, 0);
});

test('turning a route round turns its arrows', () => {
  const state = load('1,A,Main,E,9,100,,,');
  const heading = (s) => {
    const [tip, left, right] = arrows(sheetOf(s).sheet)[0].points;
    return Math.sign(tip[0] - (left[0] + right[0]) / 2);
  };
  assert.equal(heading(state), -heading(reverse(state, route(state, 'Main').id).state));
});
