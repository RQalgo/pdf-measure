// Long random runs of actions on the model: the state stays sound and the list it gives can be read again.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  addFloor, addRiser, addRows, checks, clearPath, componentOf, cut, detach, dragPiece, duplicate, endsOf, floorGroup, freeze,
  hiddenPieces, insertAfter, insertBefore, join, mirror, moveEnd, moveFloor, newState, removeFloor, removePiece, removePipe,
  merge, moveLabel, removePieces, renameFloor, renameRoute, reverse, rowsOf, setBranch, setDirection, setDn, setEnd, setEndItem, setFfl, setFloor, setHidden, setItem,
  setLength, setPath, setRouteDn, setSettings, setSourceFloor, setSquares, setStart, sheetOf, split, splitRoute, tidy, turn,
  unjoin, deletePipe, directionsAt, fittingAt, newRoute, pull, setFitting, slide, movePoint, pinned,
} from '../../js/iso/model.js';
import { DIRECTIONS, ENDS, endKinds, readPipeList } from '../../js/iso/pipe-list.js';
import { writePipeList } from '../csv.mjs';
import { brokenRule } from '../../js/iso/invariants.js';
import { FIELDS, readSheet, writeSheet } from '../../js/iso/save-file.js';
import { childMap, pointOf, positionsOf, riserSpans } from '../../js/iso/model-base.js';
import { pathsOf } from '../../js/iso/paths.js';
import { tableOf } from '../../js/iso/sections.js';
import { viewOf } from '../../js/iso/model-view.js';
import { tableRows, wayOf } from '../../js/iso/table-rows.js';
import { listOf, randomLists } from './iso-helpers.mjs';

const readable = randomLists(600, 11).filter((rows) => !readPipeList(writePipeList(rows)).errors.length);

function random(seed) {
  let state = seed;
  const rnd = () => { state = (state * 1103515245 + 12345) % 2147483648; return state / 2147483648; };
  return { rnd, int: (n) => Math.floor(rnd() * n), pick: (list) => list[Math.floor(rnd() * list.length)] };
}

const meets = (state) => checks(state).filter((c) => c.text.includes('meet without a riser')).length;

/** Routes of two floors never touch at a point, unless the checks say so. */
function apart(state, context) {
  const floor = new Map();
  for (const piece of state.pieces) {
    if (piece.kind !== 'route' || !piece.floor) continue;
    const points = piece.pipes.map((p) => p.id);
    if (piece.from) points.push(piece.from.pipe);
    for (const point of points) {
      if (floor.has(point) && floor.get(point) !== piece.floor) assert.ok(meets(state), `${context}: two floors meet unsaid`);
      floor.set(point, piece.floor);
    }
  }
}

function sound(state, context) {
  assert.equal(brokenRule(state), null, context);
  apart(state, context);
  const said = meets(state);
  const pipes = new Map(state.pieces.flatMap((p) => p.pipes.map((pipe) => [pipe.id, p])));
  assert.equal(pipes.size, state.pieces.reduce((n, p) => n + p.pipes.length, 0), `${context}: ids`);
  for (const piece of state.pieces) {
    assert.ok(piece.pipes.length, `${context}: a piece without pipes`);
    if (piece.from) assert.ok(pipes.has(piece.from.pipe), `${context}: from a pipe that is gone`);
    const seen = new Set();
    for (let at = piece; at.from; at = pipes.get(at.from.pipe)) {
      assert.ok(!seen.has(at), `${context}: a circle`);
      seen.add(at);
    }
    if (piece.kind === 'route') {
      assert.ok(piece.floor === null || state.floors.some((f) => f.id === piece.floor), `${context}: no such floor`);
      if (!said) assert.ok(new Set(floorGroup(state, piece).map((p) => p.floor).filter(Boolean)).size <= 1, `${context}: two floors in one group`);
    } else assert.ok(piece.pipes.every((p) => p.direction === 'Up' || p.direction === 'Down'), `${context}: a level riser`);
  }
  const ids = new Set(['none', ...state.floors.map((f) => f.id), ...state.pieces.map((p) => p.id)]);
  assert.ok(state.hidden.every((id) => ids.has(id)), `${context}: a hidden id that is gone`);
  if (state.path) for (const place of [state.path.from, state.path.to]) assert.ok(pipes.has(place.pipe), `${context}: a path on a pipe that is gone`);
  const { rows, pipeIds } = rowsOf(state);
  assert.equal(rows.length, pipes.size, `${context}: every pipe has its row`);
  assert.equal(new Set(pipeIds).size, rows.length, context);
  if (!rows.length) return;
  const back = readPipeList(writePipeList(rows));
  assert.deepEqual(back.errors, [], `${context}\n${writePipeList(rows)}`);
  assert.deepEqual(endKinds(back.rows), endKinds(rows), context);
  table(state, rows, pipeIds, context);
}

const COUNTS = { 90: 'count90', 45: 'count45', 'tee-straight': 'teesStraight', 'tee-branch': 'teesBranch' };

/**
 * With nothing hidden and no path the table counts what the list counts; along a path its sections add up to the pipes of
 * the way.
 */
function table(state, rows, pipeIds, context) {
  const view = viewOf(state, pipeIds);
  const whole = tableOf(rows);
  for (const [kind, key] of Object.entries(COUNTS)) {
    // A set of pumps counts as one fitting besides.
    const sets = rows.flatMap((row) => [row.set, row.startSet]).filter(Boolean)
      .filter((set) => kind === (set.join === 'Centre' ? 'tee-branch' : '90')).length;
    assert.equal(whole.sections.reduce((n, s) => n + s.counts[key], 0), endKinds(rows).filter((k) => k === kind).length + sets, `${context}: ${key}`);
  }
  for (const s of tableOf(rows, view).sections) assert.ok(!s.name.includes('undefined'), `${context}: ${s.name}`);
  if (!view.path) return;
  const { runs, along } = tableRows(rows, endKinds(rows), view);
  if (!along) return;
  const listed = runs.flatMap((r) => r.rows);
  const { parent } = pathsOf(rows);
  const at = ({ row, at: end }) => (end === 'end' ? row : parent[row] ?? -1 - row);
  const way = wayOf(parent, at(view.path.from), at(view.path.to));
  assert.deepEqual(listed, way.map((s) => s.row).filter((i) => !view.hidden[i]), `${context}: the way`);
  const found = tableOf(rows, view);
  const sum = (list) => Math.round(list.reduce((n, x) => n + x, 0) * 1000) / 1000;
  assert.equal(sum(found.sections.map((s) => s.distance ?? 0)), sum(listed.map((i) => rows[i].length ?? 0)), `${context}: metres of the way`);
  assert.deepEqual(found.points.map((p) => p.number), found.points.map((_, i) => i + 1), `${context}: gaps in the numbers`);
}

/** Every pipe that was there still ends where it did, in a drawing where every part had its place. */
function stays(before, after, context) {
  const was = freeze(before);
  const rooted = was.pieces.every((p) => p.from || was.placed.roots[p.id]);
  if (!rooted || hiddenPieces(was).size) return;
  const [old, now] = [positionsOf(was), positionsOf(after)];
  // A pipe of one square that is cut gets one square longer.
  const over = (s) => s.pieces.flatMap((p) => p.pipes).filter((p) => p.over).length;
  if (over(after) > over(before)) return;
  for (const [id, place] of old) {
    assert.deepEqual(now.get(id).end, place.end, `${context}: ${id} moved`);
  }
}

/** Metres and what the ends count, over the whole sheet. */
function totals(state) {
  const { rows } = rowsOf(state);
  const out = { metres: 0, 90: 0, 45: 0, 'tee-straight': 0, 'tee-branch': 0 };
  for (const kind of endKinds(rows)) if (kind) out[kind] += 1;
  // The typed ones: an automatic length of a riser comes and goes with what is known.
  const typed = state.pieces.flatMap((p) => p.pipes).reduce((sum, p) => sum + (p.length ?? 0), 0);
  out.metres = Math.round(typed * 1000) / 1000;
  return out;
}

/** Every riser pipe between two floors that are known goes the way of their order. */
function ordered(state, context, pieces = state.pieces) {
  const at = (id) => state.floors.findIndex((f) => f.id === id);
  for (const riser of pieces.filter((p) => p.kind === 'riser')) {
    const ways = new Set(riserSpans(state, riser).filter(({ from, to }) => from && to && from !== to)
      .map(({ from, to }) => (at(to) > at(from) ? 'Up' : 'Down')));
    // Where the floors would make it double back, it keeps its direction.
    if (ways.size === 1) assert.ok(riser.pipes.every((p) => ways.has(p.direction)), `${context}: a riser against the order`);
  }
}

/** One random action: [its name, the new state]. */
function act(state, r) {
  const piece = r.pick(state.pieces);
  const routes = state.pieces.filter((p) => p.kind === 'route');
  const any = r.pick(state.pieces.flatMap((p) => p.pipes)).id;
  const floor = () => r.pick([null, ...state.floors.map((f) => f.id), { new: `New ${r.int(4)}` }]);
  // Every kind of point: free starts, ends of level pipes and risers, along them, their very starts and near their ends.
  const target = () => {
    const risers = state.pieces.filter((p) => p.kind === 'riser');
    const other = risers.length && r.rnd() < 0.3 ? r.pick(risers) : r.pick(state.pieces);
    if (r.rnd() < 0.2) return { piece: other.id, at: 'start' };
    return { pipe: r.pick(other.pipes).id, at: r.pick(['end', 'end', 0, 0.001, 0.999, r.rnd()]) };
  };
  const actions = {
    join: () => join(state, piece.id, r.pick(['start', 'end']), target()).state,
    unjoin: () => unjoin(state, piece.id).state,
    reverse: () => reverse(state, piece.id).state,
    turn: () => turn(state, piece.id, r.pick([1, -1])),
    mirror: () => mirror(state, piece.id),
    drag: () => dragPiece(state, piece.id, [r.int(21) - 10, r.int(21) - 10]),
    squares: () => setSquares(state, any, 1 + r.int(9)),
    tidy: () => tidy(state),
    duplicate: () => (state.pieces.length < 14 ? duplicate(state, piece.id) : removePiece(state, piece.id)),
    removePiece: () => (state.pieces.length > 3 ? removePiece(state, piece.id) : state),
    addRiser: () => addRiser(state, piece.id).state,
    direction: () => setDirection(state, any, r.pick(DIRECTIONS)).state,
    length: () => setLength(state, any, r.pick([null, 0, 1.5, 12])),
    dn: () => (r.rnd() < 0.5 ? setDn(state, any, r.pick([null, 80, 90, 7])) : setRouteDn(state, piece.id, 150)),
    end: () => setEnd(state, any, r.pick(['', ...ENDS])).state,
    branch: () => setBranch(state, any, r.pick(['', ...DIRECTIONS])).state,
    insert: () => r.pick([insertBefore, insertAfter])(state, any).state,
    split: () => split(state, any).state,
    cut: () => cut(state, any).state,
    removePipe: () => removePipe(state, any).state,
    start: () => setStart(state, piece.id, r.pick(['Start', 'Pump', 'Tank'])).state,
    addFloor: () => (state.floors.length < 7 ? addFloor(state) : state),
    renameFloor: () => (state.floors.length ? renameFloor(state, r.pick(state.floors).id, r.pick(['B1', 'Roof', ' L 2 ', 'riser', '=x', 'a,"b"'])).state : state),
    renameRoute: () => renameRoute(state, piece.id, r.pick(['Main', 'a,b', '"q', '=1+1', '  ', 'x\ty'])),
    moveFloor: () => (state.floors.length ? moveFloor(state, r.pick(state.floors).id, r.int(state.floors.length)) : state),
    removeFloor: () => (state.floors.length ? removeFloor(state, r.pick(state.floors).id).state : state),
    setFloor: () => (routes.length ? setFloor(state, r.pick(routes).id, floor()) : state),
    sourceFloor: () => setSourceFloor(state, piece.source, floor()),
    settings: () => setSettings(state, { showRisers: r.rnd() < 0.5, showFloor: r.rnd() < 0.5, showDn: r.rnd() < 0.5, detailed: r.rnd() < 0.5 }),
    ffl: () => (state.floors.length ? setFfl(state, r.pick(state.floors).id, r.pick([null, -3.5, 0, 3, 6.25, 10])) : state),
    endItem: () => setEndItem(state, piece.id, r.pick(['', 'Pump', 'Tank', 'Fitting'])).state,
    item: () => {
      // A pump or tank at a free end first, so that there is something to shape.
      const end = r.pick(['start', 'end']);
      const word = r.pick(['Pump', 'Tank']);
      const at = endsOf(state, piece.id)[end];
      const out = at.joined || at.item === word ? state : (end === 'start' ? setStart(state, piece.id, word) : setEndItem(state, piece.id, word)).state;
      return setItem(out, piece.id, end, word === 'Pump' ? { pumps: 1 + r.int(6), join: r.pick(['Left', 'Centre', 'Right']) }
        : { shape: r.pick(['Box', 'Round']), length: 2 + r.int(11), height: 2 + r.int(11), join: r.pick(['Top', 'Middle', 'Bottom']) });
    },
    merge: () => {
      // Two routes that follow each other, when there are any.
      const owner = new Map(routes.flatMap((p) => p.pipes.map((pipe) => [pipe.id, p])));
      const next = routes.filter((p) => p.from && owner.has(p.from.pipe));
      if (!next.length) return state;
      const second = r.pick(next);
      return merge(state, [second.id, owner.get(second.from.pipe).id]).state;
    },
    removeSeveral: () => (state.pieces.length > 3 ? removePieces(state, [piece.id, r.pick(state.pieces).id]) : state),
    hide: () => setHidden(state, r.pick([piece.id, 'none', ...state.floors.map((f) => f.id)]), r.rnd() < 0.6),
    path: () => {
      const place = () => ({ pipe: r.rnd() < 0.5 ? any : r.pick(componentOf(state, piece).flatMap((p) => p.pipes)).id, at: r.pick(['start', 'end']) });
      return r.rnd() < 0.15 ? clearPath(state) : setPath(state, place(), place()).state;
    },
    splitRoute: () => splitRoute(state, any, r.pick(['end', 0, r.rnd()])).state,
    detach: () => detach(state, piece.id, r.pick(['start', 'end'])).state,
    moveEnd: () => moveEnd(state, piece.id, r.pick(['start', 'end']), r.rnd() < 0.3 ? null : target(), [r.int(9) - 4, r.int(9) - 4]).state,
    load: () => (state.pieces.length < 8 ? addRows(state, r.pick(readable), 'more') : state),
    freeze: () => freeze(state),
    // Several lists on top of a picture that was dragged.
    loadDragged: () => (state.pieces.length < 6
      ? addRows(addRows(dragPiece(state, piece.id, [6, 2]), r.pick(readable), 'a'), r.pick(readable), 'b') : state),
    // A tee on a riser with a route on it, then the floors in another order.
    riserTee: () => {
      const riser = state.pieces.find((p) => p.kind === 'riser');
      if (!riser || !routes.length || state.floors.length < 2) return state;
      const out = join(state, r.pick(routes).id, 'start', { pipe: r.pick(riser.pipes).id, at: 0.5 }).state;
      return moveFloor(out, r.pick(out.floors).id, r.int(out.floors.length));
    },
    pull: () => {
      if (state.pieces.length > 14) return state;
      const at = r.pick([{ pipe: any, at: 'end' }, { pipe: any, at: 'end' }, { pipe: piece.pipes[0].id, at: 'start' }, { pipe: any, at: r.rnd() }]);
      const free = directionsAt(state, at);
      return free.length ? pull(state, at, r.pick(free), 1 + r.int(5)).state : state;
    },
    slide: () => slide(state, r.rnd() < 0.5 ? { pipe: any } : { at: { pipe: any, at: 'end' } }, [r.int(13) - 6, r.int(13) - 6]),
    fitting: () => {
      const at = { pipe: any, at: r.pick(['end', 'end', 'start']) };
      const fitting = fittingAt(state, at);
      return fitting ? setFitting(state, at, r.pick(fitting.choices)).state : state;
    },
    deletePipe: () => (state.pieces.length > 3 ? deletePipe(state, any).state : state),
    movePoint: () => movePoint(state, { pipe: any, at: r.pick(['end', 'end', 'start']) }, [r.int(13) - 6, r.int(13) - 6]).state,
    newRoute: () => (state.pieces.length < 10 ? newRoute(state).state : state),
  };
  const name = r.rnd() < 0.2 ? 'join' : r.pick(Object.keys(actions));
  return [name, actions[name]()];
}

const UNCHANGED = new Set(['freeze', 'reverse', 'turn', 'mirror', 'drag', 'squares', 'tidy', 'insert', 'split', 'start', 'settings', 'renameRoute',
  'renameFloor', 'addFloor', 'removeFloor', 'ffl', 'hide', 'path', 'splitRoute', 'slide', 'newRoute', 'movePoint']);
const FLOORS = new Set(['moveFloor', 'setFloor', 'sourceFloor']);

/**
 * The rows without their numbers, in an order that does not depend on which of two branches is listed first. A loaded
 * riser may go against the floor order, which any join then puts right, so Up and Down are one here. The Branch of a tee
 * names whichever of two pipes does not go on, and a route that was joined again is listed last, so it is left out. `None`
 * is also how the list writes a pipe that the next one doubles back on, which says nothing more than a blank.
 */
const rowSet = (state) => rowsOf(state).rows
  .map((r) => [r.floor, r.route, r.floor === 'Riser' ? 'Up' : r.direction, r.length, r.dn, r.end === 'None' ? '' : r.end].join(' ')).sort();

test('an end taken off and put back at the same point gives the same rows', () => {
  let tried = 0;
  for (let seed = 1; seed <= 300; seed++) {
    const r = random(seed * 31);
    let state = addRows(addRows(newState(), r.pick(readable), 'one'), r.pick(readable), 'two');
    for (let k = 0; k < 6; k++) {
      const pipe = r.pick(state.pieces.flatMap((p) => p.pipes));
      const out = join(state, r.pick(state.pieces).id, r.pick(['start', 'end']), { pipe: pipe.id, at: r.pick(['end', r.rnd()]) });
      state = out.state;
    }
    // Where two floors already meet without a riser, a join rightly puts one in.
    if (meets(state)) continue;
    for (const piece of state.pieces.filter((p) => p.from && p.kind === 'route')) {
      const back = { pipe: piece.from.pipe, at: 'end' };
      // A fitting at the point, which only a loaded list can have there, gives way to a join as it always has.
      const word = state.pieces.flatMap((p) => p.pipes).find((p) => p.id === back.pipe).end;
      if (word === 'Fitting' || word === 'None' || word.startsWith('Elbow')) continue;
      const again = moveEnd(state, piece.id, 'start', back);
      // A point that goes with the detach, such as the far end of a riser made for the route, can't be named again.
      if (again.message) continue;
      if (pointOf(again.state, { pipe: again.state.pieces.find((p) => p.id === piece.id).pipes[0].id, at: 'start' }) === null) continue;
      tried += 1;
      assert.deepEqual(rowSet(again.state), rowSet(state), `seed ${seed} ${piece.id}`);
    }
  }
  assert.ok(tried > 100, `${tried}`);
});

/** The fields seen in the states of the random run, by what holds them. */
const seen = Object.fromEntries(Object.keys(FIELDS).map((kind) => [kind, new Set()]));
const plus = (kind, things) => { for (const thing of things) for (const key of Object.keys(thing)) if (thing[key] !== undefined) seen[kind].add(key); };

/** A state written to a sheet file and read back is the same state, every length to the last digit. */
function roundTrip(state, context) {
  plus('state', [state]);
  plus('floor', state.floors);
  plus('piece', state.pieces);
  plus('pipe', state.pieces.flatMap((p) => p.pipes));
  plus('settings', [state.settings]);
  plus('placed', state.placed ? [state.placed] : []);
  plus('note', state.notes);
  plus('place', state.path ? [state.path.from, state.path.to] : []);
  // As JSON has it: no field that is there but undefined, and no -0.
  assert.deepEqual(readSheet(writeSheet(state)), JSON.parse(JSON.stringify(state)), context);
}

test('random runs of actions keep the state sound, the list readable and the totals where they belong', () => {
  const done = new Map();
  for (let seed = 1; seed <= 24; seed++) {
    const r = random(seed * 97);
    // A stream of its own for the moved labels, so that they don't change which actions are tried.
    const side = random(seed * 53);
    let state = addRows(addRows(newState(), r.pick(readable), 'one'), r.pick(readable), 'two');
    // Some sheets have one source twice, so their routes are numbered.
    if (seed % 4 === 0) state = addRows(state, side.pick(readable), 'one');
    sound(state, `seed ${seed} loaded`);
    const trail = [];
    for (let step = 0; step < 220; step++) {
      if (!state.pieces.length) state = addRows(state, r.pick(readable), 'again');
      const before = state;
      const frozen = JSON.stringify(before);
      const [name, after] = act(before, r);
      trail.push(name);
      const context = `seed ${seed} step ${step} ${name} (after ${trail.slice(-6, -1).join(', ')})`;
      assert.equal(JSON.stringify(before), frozen, `${context}: the old state was changed`);
      if (after === before) continue;
      done.set(name, (done.get(name) ?? 0) + 1);
      sound(after, context);
      roundTrip(after, context);
      for (const p of after.pieces) endsOf(after, p.id);
      hiddenPieces(after);
      // No action but loading a list may bring two floors together.
      if (!meets(before) && !name.startsWith('load')) assert.equal(meets(after), 0, `${context}: floors brought together`);
      // What a drag froze stays where it is under every change that isn't about it.
      if (after.placed) {
        const off = hiddenPieces(after);
        for (const p of after.pieces) {
          if (!p.from && componentOf(after, p).some((x) => !off.has(x.id))) assert.ok(after.placed.roots[p.id] || name === 'hide', `${context}: a part without a place`);
        }
      }
      const [a, b] = [totals(before), totals(after)];
      // A riser that turns over with the floors can make a tee on it straight where it branched, or the other way.
      const ways = (s) => s.pieces.filter((p) => p.kind === 'riser').flatMap((p) => p.pipes.map((x) => x.direction)).join();
      const turnedOver = (name === 'removeFloor' || name === 'ffl') && ways(before) !== ways(after);
      if (turnedOver) assert.equal(b.metres, a.metres, context);
      else if (UNCHANGED.has(name)) assert.deepEqual(b, a, context);
      if (FLOORS.has(name)) assert.equal(b.metres, a.metres, context);
      if (name === 'join') assert.equal(b.metres, a.metres, `${context}: metres lost`);
      // Pulling types no metres and loses none; what was drawn stays where it was.
      if (name === 'pull') {
        assert.equal(b.metres, a.metres, context);
        stays(before, after, context);
      }
      // A fitting is a choice about one point: no metres with it.
      if (name === 'fitting') assert.equal(b.metres, a.metres, context);
      // Sliding changes drawn lengths only.
      if (name === 'slide') assert.deepEqual(rowsOf(after).rows, rowsOf(before).rows, `${context}: rows`);
      if (name === 'deletePipe') assert.ok(b.metres <= a.metres + 1e-9, context);
      // A merge loses nothing that was counted; a joint may become an elbow that nothing counted before.
      if (name === 'merge') {
        assert.equal(b.metres, a.metres, context);
        assert.deepEqual([b['tee-straight'], b['tee-branch']], [a['tee-straight'], a['tee-branch']], context);
        assert.ok(b[90] >= a[90] && b[45] >= a[45], context);
      }
      if (name === 'ffl') {
        const levels = after.floors.map((f) => f.ffl).filter((ffl) => ffl !== null);
        assert.deepEqual(levels, [...levels].sort((x, y) => x - y), `${context}: floors out of the order of their levels`);
      }
      if (name === 'moveFloor') ordered(after, context);
      // A route put on another floor turns the risers of its own part.
      else if (FLOORS.has(name)) {
        const floorOf = new Map(before.pieces.map((p) => [p.id, p.floor]));
        const changed = after.pieces.filter((p) => floorOf.get(p.id) !== p.floor);
        for (const piece of changed) ordered(after, context, componentOf(after, piece));
      }
      state = after;
      if (step % 9 === 0 && state.pieces.length) {
        const pipe = side.pick(state.pieces.flatMap((p) => p.pipes)).id;
        state = moveLabel(state, `${pipe}${side.pick(['', ':start', ':end'])}`, [side.int(9) - 4, side.rnd()]);
        sound(state, context);
        roundTrip(state, context);
      }
      if (step % 40 === 0) {
        const { sheet, pipes } = sheetOf(state);
        assert.ok(pipes.every((p) => [...p.a, ...p.b].every(Number.isFinite)), context);
        const off = hiddenPieces(state);
        assert.equal(sheet.ends.length, rowsOf(state).rows.length, context);
        assert.equal(pipes.length, state.pieces.filter((p) => !off.has(p.id)).reduce((n, p) => n + p.pipes.length, 0), context);
        assert.ok(checks(state).every((c) => c.text && !c.text.includes('undefined')), context);
      }
    }
  }
  for (const name of ['join', 'unjoin', 'reverse', 'drag', 'cut', 'removePipe', 'addRiser', 'moveFloor', 'ffl', 'endItem', 'hide', 'path', 'splitRoute',
    'detach', 'moveEnd', 'merge', 'pull', 'slide', 'fitting', 'deletePipe', 'newRoute', 'movePoint']) assert.ok(done.get(name) > 3, `${name}: ${done.get(name)}`);
  // The sheet file has been tried with every field it knows, so none can be forgotten in it.
  for (const [kind, fields] of Object.entries(FIELDS)) assert.deepEqual([...seen[kind]].sort(), [...fields].sort(), kind);
});

/** A route run the same whichever end it starts from: the two ways of writing it, the first in order. */
function eitherWay(piece) {
  const back = { N: 'S', S: 'N', E: 'W', W: 'E', NE: 'SW', SW: 'NE', NW: 'SE', SE: 'NW' };
  const parts = piece.pipes.map((p) => [p.direction, p.length, p.dn]);
  const reversed = [...parts].reverse().map(([d, ...rest]) => [back[d], ...rest]);
  return `${piece.name} ${[JSON.stringify(parts), JSON.stringify(reversed)].sort()[0]}`;
}

test('twelve moves of starts keep every metre and leave no riser or pipe that nothing asked for', () => {
  for (let seed = 1; seed <= 300; seed++) {
    const r = random(seed * 17);
    let state = newState();
    for (let i = 0, count = 3 + r.int(3); i < count; i++) {
      let last = null;
      const size = 1 + r.int(4);
      const lines = Array.from({ length: size }, (_, j) => {
        let way;
        do way = r.pick(['N', 'E', 'S', 'W', 'NE']); while (last && way !== last && DIRECTIONS.indexOf(way) % 4 === DIRECTIONS.indexOf(last) % 4);
        last = way;
        const end = r.pick(j === size - 1 ? ['', 'Pump', 'Fitting', 'Tee'] : ['', '', 'Tee', 'None']);
        return `${j + 1},${['A', 'B', ''][i % 3]},R${i},${way},${r.pick([1, 2.5, 7.3, 0.1])},100,${end},,${j ? '' : r.pick(['Start', 'Pump', 'Tank'])}`;
      });
      state = addRows(state, listOf(...lines), 'typed');
    }
    if (r.rnd() < 0.4) state = freeze(state);
    const loaded = state;
    const metres = (s) => Math.round(s.pieces.flatMap((p) => p.pipes).reduce((n, p) => n + (p.length ?? 0), 0) * 1e4) / 1e4;
    for (let step = 0; step < 12; step++) {
      const pipe = r.pick(r.pick(state.pieces).pipes);
      const target = r.rnd() < 0.15 ? null : { pipe: pipe.id, at: r.pick(['end', r.rnd(), r.rnd()]) };
      state = moveEnd(state, r.pick(loaded.pieces).id, 'start', target, [2, 2]).state;
      const context = `seed ${seed} step ${step}`;
      assert.equal(metres(state), metres(loaded), context);
      const children = childMap(state);
      for (const riser of state.pieces.filter((p) => p.kind === 'riser')) assert.ok(children.has(riser.pipes.at(-1).id), `${context}: a riser to nowhere`);
      const joins = state.pieces.filter((p) => p.from).length;
      const pipes = (s) => s.pieces.filter((p) => p.kind === 'route').reduce((n, p) => n + p.pipes.length, 0);
      assert.ok(pipes(state) <= pipes(loaded) + joins, `${context}: pipes left over`);
    }
    for (let guard = 0; state.pieces.some((p) => p.from); guard++) {
      assert.ok(guard < 40, `seed ${seed}: endless`);
      const piece = r.pick(state.pieces.filter((p) => p.from));
      const parent = state.pieces.find((p) => p.pipes.some((x) => x.id === piece.from.pipe));
      state = r.rnd() < 0.5 ? detach(state, piece.id, 'start').state : detach(state, parent.id, 'end').state;
    }
    assert.deepEqual(state.pieces.map(eitherWay).sort(), loaded.pieces.map(eitherWay).sort(), `seed ${seed}`);
  }
});

// ------------------------------------------------------------------ free moves

const BACK = { N: 'S', S: 'N', E: 'W', W: 'E', NE: 'SW', SW: 'NE', NW: 'SE', SE: 'NW', Up: 'Down', Down: 'Up' };

/** The pipes of one joined part as { id, pipe, from, to }, the points named as the drawing has them. */
const runsOf = (pieces) => pieces.flatMap((piece) => piece.pipes.map((pipe, i) => ({
  pipe, from: i ? piece.pipes[i - 1].id : piece.from?.pipe ?? `start ${pipe.id}`, to: pipe.id,
})));

/** Every point of the runs, in squares north and east. */
function pointsOf(state, runs) {
  const at = positionsOf(state);
  const squares = ([x, y]) => [(x - y) / 2, (x + y) / 2];
  return new Map(runs.flatMap((run) => [[run.from, squares(at.get(run.pipe.id).start)], [run.to, squares(at.get(run.pipe.id).end)]]));
}

/** The ways the pipes leave each point, a way used twice there. */
function lyingOn(runs) {
  const ways = new Set();
  const out = new Set();
  for (const run of runs) {
    for (const [point, way] of [[run.from, run.pipe.direction], [run.to, BACK[run.pipe.direction]]]) {
      if (ways.has(`${point} ${way}`)) out.add(`${point} ${way}`);
      ways.add(`${point} ${way}`);
    }
  }
  return out;
}

test('a point moved freely is where it was asked to be, the pipes stretch or push without new bends, and it can be moved back', () => {
  let [moves, pushes, turns, back] = [0, 0, 0, 0];
  for (let seed = 1; seed <= 60; seed++) {
    const r = random(seed * 41);
    let state = addRows(addRows(newState(), r.pick(readable), 'one'), r.pick(readable), 'two');
    for (let step = 0; step < 30; step++) {
      const [, after] = act(state, r);
      if (after.pieces.length) state = after;
    }
    for (let k = 0; k < 40; k++) {
      const piece = r.pick(state.pieces);
      const pipe = r.pick(piece.pipes);
      const place = { pipe: pipe.id, at: pipe === piece.pipes[0] && !piece.from && r.rnd() < 0.3 ? 'start' : 'end' };
      const [n, e] = [r.int(9) - 4, r.int(9) - 4];
      if (!n && !e) continue;
      const out = movePoint(state, place, [n, e]);
      const context = `seed ${seed} move ${k}`;
      assert.ok(out.ok, `${context}: refused`);
      moves += 1;
      const base = pinned(state);
      assert.equal(brokenRule(out.state), null, context);
      assert.deepEqual(totals(out.state), totals(base), context);
      const kinds = (s) => tableOf(rowsOf(s).rows).sections.reduce((sum, x) => sum.map((v, i) => v + Object.values(x.counts)[i]), [0, 0, 0, 0, 0, 0]);
      assert.deepEqual(kinds(out.state), kinds(base), context);
      assert.deepEqual(out.state.pieces.map((p) => [p.id, p.from, p.pipes.map((x) => [x.id, x.length, x.dn, x.end])]),
        base.pieces.map((p) => [p.id, p.from, p.pipes.map((x) => [x.id, x.length, x.dn, x.end])]), context);
      const part = componentOf(base, base.pieces.find((p) => p.id === piece.id));
      const runs = runsOf(part);
      const after = runsOf(componentOf(out.state, out.state.pieces.find((p) => p.id === piece.id)));
      const [was, now] = [pointsOf(base, runs), pointsOf(out.state, after)];
      const moved = (point) => now.get(point).map((v, i) => v - was.get(point)[i]);
      // Walk out from the point: each pipe along north or east has taken up its part, all others pass the move on. One that
      // was in the way is one square long, goes the way it went, and has pushed its other end along in its own direction.
      let pushed = 0;
      const start = pointOf(base, place);
      assert.deepEqual(moved(start), [n, e], context);
      const todo = [start];
      const passed = new Set();
      while (todo.length) {
        const point = todo.pop();
        for (const run of runs.filter((x) => (x.from === point || x.to === point) && !passed.has(x.pipe.id))) {
          passed.add(run.pipe.id);
          const other = run.from === point ? run.to : run.from;
          const [dn, de] = moved(point);
          const drawn = run.pipe.squares !== null;
          const expected = drawn && 'NS'.includes(run.pipe.direction) ? [0, de] : drawn && 'EW'.includes(run.pipe.direction) ? [dn, 0] : [dn, de];
          if (String(moved(other)) !== String(expected)) {
            pushed += 1;
            const { pipe: left } = after.find((x) => x.pipe.id === run.pipe.id);
            assert.deepEqual([left.squares, left.direction], [1, run.pipe.direction], `${context}: ${run.pipe.id}`);
            const across = 'NS'.includes(run.pipe.direction) ? 1 : 0;
            assert.ok(drawn && 'NESW'.includes(run.pipe.direction), `${context}: ${run.pipe.id}`);
            assert.equal(moved(other)[across], expected[across], `${context}: ${run.pipe.id}`);
          }
          todo.push(other);
        }
      }
      const turned = after.filter((run) => run.pipe.direction !== runs.find((x) => x.pipe.id === run.pipe.id).pipe.direction);
      turns += turned.length;
      for (const on of lyingOn(after)) assert.ok(lyingOn(runs).has(on), `${context}: a pipe turned onto another, ${on}`);
      pushes += pushed;
      if (pushed || lyingOn(runs).size) continue;
      const again = movePoint(out.state, place, [-n, -e]);
      assert.ok(again.ok, `${context}: not back`);
      back += 1;
      assert.deepEqual(again.state.pieces, base.pieces, context);
      // (A hidden part has no place before its first move.)
      for (const [id, at] of Object.entries(base.placed.roots)) assert.deepEqual(again.state.placed.roots[id], at, context);
    }
  }
  assert.ok(moves > 500 && pushes > 100 && turns > 50 && back > 300, `${moves} ${pushes} ${turns} ${back}`);
});
