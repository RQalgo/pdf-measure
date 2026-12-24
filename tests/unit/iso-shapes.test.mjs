// Tanks of different shapes and sizes, sets of pumps, and what keeps them with their end. All rows here are invented.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  addRows, cut, detach, duplicate, join, mirror, newState, removePiece, removePipe, reverse, rowsOf, setEnd, setEndItem, setItem, setStart,
  sheetOf, split, splitRoute, turn, unjoin,
} from '../../js/iso/model.js';
import { brokenRule } from '../../js/iso/invariants.js';
import { COS30, STEPS, tankBox } from '../../js/iso/layout.js';
import { readSheet, writeSheet } from '../../js/iso/save-file.js';
import { tableOf } from '../../js/iso/sections.js';
import {  } from '../../js/iso/pipe-list.js';
import { writePipeList } from '../csv.mjs';
import { TANK } from '../../js/iso/ends.js';
import { listOf } from './iso-helpers.mjs';

const load = (...lines) => addRows(newState(), listOf(...lines), 'typed');
const route = (state, name) => state.pieces.find((p) => p.name === name);
const id = (state, name) => route(state, name).id;
const lastPipe = (state, name) => route(state, name).pipes.at(-1);

// ------------------------------------------------------------------ tanks

/**
 * How deep inside the tank the line of sight from a point goes, the view being from the south-east and above: towards
 * south (1), east (1) and up (1). 0 when the point can be seen, or is on the outline.
 */
function hidden(box, point) {
  const { half, centre, round } = box;
  let [from, to] = [0, Infinity];
  const slab = (p, way, c, h) => {
    const [a, b] = [(c - h - p) / way, (c + h - p) / way].sort((x, y) => x - y);
    from = Math.max(from, a);
    to = Math.min(to, b);
  };
  slab(point.u, 1, centre.u, half.u);
  if (round) {
    // (n - t - cn)^2 + (e + t - ce)^2 <= r^2
    const [dn, de] = [point.n - centre.n, point.e - centre.e];
    const [b, c] = [2 * (de - dn), dn * dn + de * de - half.e ** 2];
    const root = Math.sqrt(Math.max(0, b * b - 8 * c));
    from = Math.max(from, (-b - root) / 4);
    to = Math.min(to, (-b + root) / 4);
  } else {
    slab(point.n, -1, centre.n, half.n);
    slab(point.e, 1, centre.e, half.e);
  }
  return Math.max(0, to - from);
}

test('the end of a pipe and the pipe up to it are never hidden by its tank, in any direction, shape, size or join', () => {
  const sizes = [[5, 4, 3], [2, 2, 2], [12, 2, 2], [2, 12, 2], [2, 2, 12], [12, 12, 12], [3, 7, 9]];
  for (const direction of Object.keys(STEPS)) {
    for (const shape of ['Box', 'Round']) {
      for (const join of ['Top', 'Middle', 'Bottom']) {
        for (const [length, width, height] of sizes) {
          for (const into of [true, false]) {
            const box = tankBox([0, 0], direction, into, { shape, length, width, height, join });
            const n = (direction.startsWith('N') ? 1 : 0) - (direction.startsWith('S') ? 1 : 0);
            const e = (direction.endsWith('E') ? 1 : 0) - (direction.endsWith('W') ? 1 : 0);
            const u = direction === 'Up' ? 1 : direction === 'Down' ? -1 : 0;
            // Back along the pipe from its end: against the flow for one that goes in.
            for (const s of [0, 0.25, 1, 3, 8]) {
              const by = into ? -s : s;
              const depth = hidden(box, { n: n * by, e: e * by, u: u * by });
              assert.ok(depth < 1e-6, `${direction} ${shape} ${join} ${length}x${width}x${height} ${into ? 'in' : 'out'} at ${s}: ${depth}`);
            }
          }
        }
      }
    }
  }
});

test('the usual tank is where it was, and the join moves it up or down', () => {
  const middle = tankBox([0, 0], 'E', true);
  assert.deepEqual(middle.half, { n: 2, e: 2.5, u: 1.5 });
  assert.equal(middle.centre.u, 0);
  assert.ok(tankBox([0, 0], 'E', true, { ...TANK, join: 'Top' }).centre.u < 0, 'joined near its top, the tank hangs lower');
  assert.ok(tankBox([0, 0], 'E', true, { ...TANK, join: 'Bottom' }).centre.u > 0);
  assert.equal(tankBox([0, 0], 'Down', true, { ...TANK, join: 'Top' }).centre.n, 0, 'from above it goes in through the lid');
  assert.equal(tankBox([0, 0], 'Down', true, { ...TANK, join: 'Top' }).centre.u, -1.5);
});

test('a tank keeps its shape through changes, and a usual one is not written', () => {
  let state = load('1,A,Main,E,4,100,,,Tank', '2,A,Main,N,6,100,Tank,,');
  state = setItem(state, id(state, 'Main'), 'end', { length: 8, width: 3 });
  state = setItem(state, id(state, 'Main'), 'start', { shape: 'Round', length: 6, join: 'Top' });
  assert.deepEqual(lastPipe(state, 'Main').tank, { ...TANK, length: 8, width: 3 });
  assert.equal(route(state, 'Main').startTank.shape, 'Round');
  const turned = turn(state, id(state, 'Main'), 1);
  assert.deepEqual([lastPipe(turned, 'Main').tank.length, lastPipe(turned, 'Main').tank.width], [3, 8]);
  assert.equal(route(turned, 'Main').startTank.length, 6);
  assert.deepEqual(turn(turned, id(state, 'Main'), -1).pieces, state.pieces);
  const back = reverse(state, id(state, 'Main')).state;
  assert.equal(lastPipe(back, 'Main').tank.shape, 'Round');
  assert.equal(route(back, 'Main').startTank.length, 8);
  const usual = setItem(state, id(state, 'Main'), 'end', { length: 5, width: 4 });
  assert.equal('tank' in lastPipe(usual, 'Main'), false);
  assert.equal(setItem(state, id(state, 'Main'), 'end', { length: 8 }), state, 'nothing changed');
  assert.equal('tank' in lastPipe(setEndItem(state, id(state, 'Main'), 'Fitting').state, 'Main'), false);
  assert.equal('startTank' in route(setStart(state, id(state, 'Main'), 'Pump').state, 'Main'), false);
  assert.equal('tank' in lastPipe(setEnd(state, lastPipe(state, 'Main').id, 'Fitting').state, 'Main'), false);
});

// ------------------------------------------------------------------ pump sets

const counts = (state, options) => tableOf(rowsOf(state).rows, options).sections.map((s) => [s.counts.count90, s.counts.count45, s.counts.teesStraight, s.counts.teesBranch].join(''));

test('a set of pumps counts a branch tee when joined in the middle, a bend at an end, and one pump nothing', () => {
  const state = load('1,A,Main,E,4,100,,,Pump', '2,A,Main,E,6,80,,,');
  const main = id(state, 'Main');
  assert.deepEqual(counts(state), ['0000', '0000']);
  const three = setItem(state, main, 'start', { pumps: 3 });
  assert.deepEqual(route(three, 'Main').startSet, { pumps: 3, join: 'Centre' });
  assert.deepEqual(counts(three), ['0001', '0000']);
  assert.deepEqual(counts(setItem(three, main, 'start', { join: 'Left' })), ['1000', '0000']);
  assert.equal('startSet' in route(setItem(three, main, 'start', { pumps: 1 }), 'Main'), false);
  const end = setItem(setEndItem(state, main, 'Pump').state, main, 'end', { pumps: 2, join: 'Right' });
  assert.deepEqual(counts(end), ['0000', '1000']);
  // The CSV has no place for a set.
  assert.equal(writePipeList(rowsOf(three).rows), writePipeList(rowsOf(state).rows));
});

test('on a path a set counts only where the path starts or ends at it, and with risers hidden too', () => {
  let state = load('1,A,Main,E,4,100,,,Pump', '2,A,Main,E,6,100,,,', '3,Riser,,Up,5,100,,,');
  state = setItem(state, id(state, 'Main'), 'start', { pumps: 2 });
  const [first, second] = route(state, 'Main').pipes.map((p) => p.id);
  const view = (from, to) => ({ path: { from: { row: from, at: 'start' }, to: { row: to, at: 'end' } } });
  // The bend at the end of the way is that of the riser.
  assert.deepEqual(counts(state, view(0, 1)), ['1001']);
  assert.deepEqual(counts(state, view(1, 1)), ['1000']);
  assert.ok(first && second);
  const riser = state.pieces.find((p) => p.kind === 'riser');
  const top = setItem(setEndItem(state, riser.id, 'Pump').state, riser.id, 'end', { pumps: 4 });
  assert.equal(tableOf(rowsOf(top).rows, { showRisers: false }).sections.reduce((n, s) => n + s.counts.teesBranch, 0), 2);
});

test('a set is drawn with its manifold and pumps, behind a start and beyond an end', () => {
  let state = load('1,A,Main,E,9,100,,,Pump');
  const main = id(state, 'Main');
  state = setItem(setEndItem(state, main, 'Pump').state, main, 'end', { pumps: 3 });
  state = setItem(state, main, 'start', { pumps: 2, join: 'Left' });
  const { sheet, pipes } = sheetOf(state);
  const circles = sheet.items.slice(sheet.under, sheet.over).filter((i) => i.type === 'ellipse' && i.rx > 5);
  assert.equal(circles.length, 5);
  assert.equal(sheet.items.filter((i) => i.type === 'line' && i.width === 3).length, 2);
  const along = ({ cx, cy }) => (cx - pipes[0].a[0]) * COS30 + (cy - pipes[0].a[1]) * 0.5;
  const long = (pipes[0].b[0] - pipes[0].a[0]) * COS30 + (pipes[0].b[1] - pipes[0].a[1]) * 0.5;
  assert.equal(circles.filter((c) => along(c) < -1).length, 2, 'behind the start');
  assert.equal(circles.filter((c) => along(c) > long + 1).length, 3, 'beyond the end');
});

// ------------------------------------------------------------------ staying with the end

const SET = { pumps: 3, join: 'Left' };

/** A main, and a route that starts at a set of pumps of its own. */
function two(floor = 'A') {
  const state = load('1,A,Main,E,4,100,,,', `2,${floor},Feed,N,6,100,,,Pump`);
  return setItem(state, id(state, 'Feed'), 'start', SET);
}

const sets = (state) => state.pieces.flatMap((p) => [p.startSet, ...p.pipes.map((x) => x.set)]).filter(Boolean);
const fine = (state) => {
  assert.equal(brokenRule(state), null);
  assert.deepEqual(readSheet(writeSheet(state)), state);
  return state;
};

test('a join hands the set to the pipe that takes the pump, and unjoin hands it back', () => {
  for (const floor of ['A', 'B']) {
    const state = two(floor);
    const joined = fine(join(state, id(state, 'Feed'), 'start', { pipe: lastPipe(state, 'Main').id, at: 'end' }).state);
    assert.equal(sets(joined).length, 1, floor);
    const apart = fine(unjoin(joined, id(state, 'Feed')).state);
    assert.deepEqual(route(apart, 'Feed').startSet, SET, floor);
    assert.equal(sets(apart).length, 1);
    fine(detach(joined, id(state, 'Main'), 'end').state);
    const removed = fine(removePiece(joined, id(state, 'Main')));
    // Between floors the riser stays, and the pumps with it.
    assert.deepEqual(sets(removed), [SET], `${floor}: the other removed`);
  }
});

test('a set left out of a join, at a tee, comes back with unjoin', () => {
  const state = two();
  const joined = fine(join(state, id(state, 'Feed'), 'start', { pipe: lastPipe(state, 'Main').id, at: 0.5 }).state);
  assert.deepEqual(sets(joined), [SET]);
  assert.deepEqual(route(fine(unjoin(joined, id(state, 'Feed')).state), 'Feed').startSet, SET);
});

test('a set stays at its point through splits, cuts, copies and removed pipes, and the sides swap with the view', () => {
  let state = load('1,A,Main,E,4,100,,,', '2,A,Main,N,6,100,Pump,,');
  state = setItem(state, id(state, 'Main'), 'end', SET);
  const main = id(state, 'Main');
  for (const next of [split(state, lastPipe(state, 'Main').id).state, cut(state, route(state, 'Main').pipes[0].id).state,
    splitRoute(state, lastPipe(state, 'Main').id, 0.5).state, duplicate(state, main)]) {
    fine(next);
    assert.ok(sets(next).every((s) => s.join === 'Left'));
  }
  assert.equal(sets(duplicate(state, main)).length, 2);
  assert.equal(route(fine(reverse(state, main).state), 'Main').startSet.join, 'Right');
  assert.equal(lastPipe(mirror(state, main), 'Main').set.join, 'Right');
  assert.equal(lastPipe(turn(state, main, 1), 'Main').set.join, 'Left');
  const shorter = fine(removePipe(state, lastPipe(state, 'Main').id).state);
  assert.deepEqual(lastPipe(shorter, 'Main').set, SET);
});

test('a file of version 1, and one of version 2 from before these fields, load', () => {
  const v1 = `{"format":"isometric-gen","version":1,"savedAt":"2026-01-01T00:00:00.000Z","state":{"floors":[{"id":"f1","name":"A","ffl":null}],
    "pieces":[{"id":"r3","kind":"route","name":"Main","floor":"f1","source":"typed","start":"Pump","from":null,"pipes":[
    {"id":"p2","direction":"E","length":4,"dn":100,"end":"Tank","branch":"","squares":null}]}],
    "settings":{"title":"Old","footer":"","detailed":false,"showFloor":true,"showDn":true,"showRisers":true,"showFlow":true},
    "placed":null,"notes":[],"nextId":4,"hidden":[],"path":null,"labels":{}}}`;
  for (const content of [v1, v1.replace('"version":1', '"version":2')]) {
    const state = readSheet(content);
    assert.deepEqual([state.settings.title, state.settings.project, state.settings.date, state.settings.drawnBy], ['Old', '', '', '']);
    assert.equal(sheetOf(state).sheet.messages.length, 0);
    assert.equal(brokenRule(state), null);
  }
});

test('a file with a tank or set that nothing can have is refused', () => {
  const state = two();
  const text = writeSheet(state);
  for (const [from, to] of [[/"pumps": ?3/, '"pumps":7'], [/"pumps": ?3/, '"pumps":1'], [/"join": ?"Left"/, '"join":"Up"'], [/"start": ?"Pump"/, '"start":"Tank"']]) {
    assert.match(text, from);
    assert.throws(() => readSheet(text.replace(from, to)), /can\u2019t be used/, to);
  }
});
