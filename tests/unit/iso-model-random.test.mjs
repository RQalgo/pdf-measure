// Long random runs of actions on the model: the state stays sound and the list it gives can be read again.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  addFloor, addRiser, addRows, checks, cut, dragPiece, duplicate, floorGroup, insertAfter, insertBefore, join,
  mirror, moveFloor, newState, removeFloor, removePiece, removePipe, renameFloor, renameRoute, reverse, riserFloors, rowsOf,
  setBranch, setDirection, setDn, setEnd, setFloor, setLength, setRouteDn, setSettings, setSourceFloor, setSquares,
  setStart, sheetOf, split, tidy, turn, unjoin,
} from '../../js/iso/model.js';
import { DIRECTIONS, ENDS, endKinds, readPipeList, writePipeList } from '../../js/iso/pipe-list.js';
import { randomLists } from './iso-helpers.mjs';

const readable = randomLists(600, 11).filter((rows) => !readPipeList(writePipeList(rows)).errors.length);

function random(seed) {
  let state = seed;
  const rnd = () => { state = (state * 1103515245 + 12345) % 2147483648; return state / 2147483648; };
  return { rnd, int: (n) => Math.floor(rnd() * n), pick: (list) => list[Math.floor(rnd() * list.length)] };
}

function sound(state, context) {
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
      assert.equal(new Set(floorGroup(state, piece).map((p) => p.floor)).size, 1, `${context}: two floors in one group`);
    } else assert.ok(piece.pipes.every((p) => p.direction === 'Up' || p.direction === 'Down'), `${context}: a level riser`);
  }
  const { rows, pipeIds } = rowsOf(state);
  assert.equal(rows.length, pipes.size, `${context}: every pipe has its row`);
  assert.equal(new Set(pipeIds).size, rows.length, context);
  if (!rows.length) return;
  const back = readPipeList(writePipeList(rows));
  assert.deepEqual(back.errors, [], `${context}\n${writePipeList(rows)}`);
  assert.deepEqual(endKinds(back.rows), endKinds(rows), context);
}

/** Metres and what the ends count, over the whole sheet. */
function totals(state) {
  const { rows } = rowsOf(state);
  const out = { metres: 0, 90: 0, 45: 0, 'tee-straight': 0, 'tee-branch': 0 };
  for (const kind of endKinds(rows)) if (kind) out[kind] += 1;
  out.metres = Math.round(rows.reduce((sum, r) => sum + (r.length ?? 0), 0) * 1000) / 1000;
  return out;
}

/** Risers follow the order of the floors. */
function ordered(state, context) {
  const at = (id) => state.floors.findIndex((f) => f.id === id);
  for (const riser of state.pieces.filter((p) => p.kind === 'riser')) {
    const { from, to } = riserFloors(state, riser);
    if (!from || !to || from === to) continue;
    const way = at(to) > at(from) ? 'Up' : 'Down';
    assert.ok(riser.pipes.every((p) => p.direction === way), `${context}: a riser against the order`);
  }
}

/** One random action: [its name, the new state]. */
function act(state, r) {
  const piece = r.pick(state.pieces);
  const routes = state.pieces.filter((p) => p.kind === 'route');
  const any = r.pick(state.pieces.flatMap((p) => p.pipes)).id;
  const floor = () => r.pick([null, ...state.floors.map((f) => f.id), { new: `New ${r.int(4)}` }]);
  const target = () => {
    const other = r.pick(state.pieces);
    if (r.rnd() < 0.25) return { piece: other.id, at: 'start' };
    return { pipe: r.pick(other.pipes).id, at: r.rnd() < 0.6 ? 'end' : r.rnd() };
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
    load: () => (state.pieces.length < 8 ? addRows(state, r.pick(readable), 'more') : state),
  };
  const name = r.rnd() < 0.2 ? 'join' : r.pick(Object.keys(actions));
  return [name, actions[name]()];
}

const UNCHANGED = new Set(['reverse', 'turn', 'mirror', 'drag', 'squares', 'tidy', 'insert', 'split', 'start', 'settings', 'renameRoute', 'renameFloor', 'addFloor', 'removeFloor']);
const FLOORS = new Set(['moveFloor', 'setFloor', 'sourceFloor']);

test('random runs of actions keep the state sound, the list readable and the totals where they belong', () => {
  const done = new Map();
  for (let seed = 1; seed <= 24; seed++) {
    const r = random(seed * 97);
    let state = addRows(addRows(newState(), r.pick(readable), 'one'), r.pick(readable), 'two');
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
      const [a, b] = [totals(before), totals(after)];
      if (UNCHANGED.has(name)) assert.deepEqual(b, a, context);
      if (FLOORS.has(name)) assert.equal(b.metres, a.metres, context);
      if (name === 'join') assert.equal(b.metres, a.metres, `${context}: metres lost`);
      if (name === 'join' || FLOORS.has(name)) ordered(after, context);
      state = after;
      if (step % 40 === 0) {
        const { sheet, pipes } = sheetOf(state);
        assert.ok(pipes.every((p) => [...p.a, ...p.b].every(Number.isFinite)), context);
        assert.equal(pipes.length, sheet.ends.length, context);
        assert.ok(checks(state).every((c) => c.text && !c.text.includes('undefined')), context);
      }
    }
  }
  for (const name of ['join', 'unjoin', 'reverse', 'drag', 'cut', 'removePipe', 'addRiser', 'moveFloor']) assert.ok(done.get(name) > 3, `${name}: ${done.get(name)}`);
});
