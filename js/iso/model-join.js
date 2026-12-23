// Joining pieces, taking them apart and turning a flow round (docs/ISOMETRIC.md section 2). Pure.

import {
  childMap, componentOf, done, dropTee, findPipe, floorGroup, freeEnd, ids, needsTee, orientRisers, pieceOf, positionsOf,
  resetElbow, rootOf, setPiece, setPipe, upOrDown, withPieces,
} from './model-base.js';
import { partRisers } from './model-hand.js';
import { OPPOSITE } from './pipe-list.js';

const isItem = (word) => word === 'Pump' || word === 'Tank';
const refuse = (state, message) => ({ state, message });
const BOTH = 'Both already have a flow. Unjoin one of them first.';

/** Why the piece can't be turned round, or null. */
export function reverseProblem(state, piece) {
  if (piece.from) return 'It continues from another piece. Unjoin it first.';
  if (!freeEnd(state, piece)) return 'Something is joined to its far end. Unjoin that first.';
  const { end } = piece.pipes.at(-1);
  if (end.startsWith('Tee') || end.startsWith('Elbow')) return 'There is a fitting at its open end. Set that End to automatic first.';
  return null;
}

/**
 * The root piece turned round. What is at a point stays at that point, so each pipe takes the End of the one before it,
 * and what left a tee still leaves it.
 */
function turnedRound(state, piece) {
  const { pipes } = piece;
  const last = pipes.at(-1);
  const startWord = isItem(piece.start) ? piece.start : '';
  const reversed = pipes.map((pipe, i) => {
    const before = pipes[i - 1];
    return {
      ...pipe, direction: OPPOSITE[pipe.direction], end: before ? before.end : startWord,
      branch: before ? before.branch : '', madeByJoin: before?.madeByJoin ?? false,
    };
  }).reverse();
  // The tee that was at the end of pipe i is now at the end of pipe i + 1.
  const moved = new Map(pipes.slice(0, -1).map((pipe, i) => [pipe.id, pipes[i + 1].id]));
  return withPieces(state, (p) => {
    if (p === piece) return { ...p, start: isItem(last.end) ? last.end : 'Start', pipes: reversed };
    return p.from && moved.has(p.from.pipe) ? { ...p, from: { pipe: moved.get(p.from.pipe) } } : p;
  });
}

/** @returns {{ state: object, message: string|null }} */
export function reverse(state, pieceId) {
  const piece = pieceOf(state, pieceId);
  const message = reverseProblem(state, piece);
  if (message) return refuse(state, message);
  return { state: done(state, orientRisers(turnedRound(state, piece)), new Set([pieceId])), message: null };
}

/**
 * Where a join goes: the piece and pipe, and `t` from 0 to 1 along it (1 is its end), or the free start of a piece.
 */
function resolve(state, target) {
  if (target.piece !== undefined) return { piece: pieceOf(state, target.piece), start: true };
  const { piece, index, pipe } = findPipe(state, target.pipe);
  const t = target.at === 'end' ? 1 : target.at;
  if (t >= 1) return { piece, pipe, t: 1 };
  if (t > 0) return { piece, pipe, t };
  // The start of a pipe is the end of the one before it, or the free start of the piece.
  if (index) return { piece, pipe: piece.pipes[index - 1], t: 1 };
  return piece.from ? { piece: findPipe(state, piece.from.pipe).piece, pipe: findPipe(state, piece.from.pipe).pipe, t: 1 } : { piece, start: true };
}

/**
 * Who goes on from whom: `child` begins at the end of the pipe `up` (or at a point along it), after `turn` has been
 * reversed. Null when neither side can give way.
 */
function plan(state, piece, end, target) {
  const other = target.piece;
  const can = (p) => !reverseProblem(state, p);
  if (target.start) {
    if (end === 'end') return { child: other, up: piece.pipes.at(-1).id };
    if (piece.from) return null;
    if (can(other)) return { child: piece, up: other.pipes[0].id, turn: other };
    return can(piece) ? { child: other, up: piece.pipes[0].id, turn: piece } : null;
  }
  const along = { up: target.pipe.id, t: target.t };
  if (end === 'start') return piece.from ? null : { child: piece, ...along };
  if (can(piece)) return { child: piece, ...along, turn: piece };
  // The target's free end can become a free start instead.
  if (target.t === 1 && target.pipe === other.pipes.at(-1) && can(other)) {
    return { child: other, up: piece.pipes.at(-1).id, turn: other };
  }
  return null;
}

const round1 = (n) => Math.round(n * 10) / 10;

/** The pipe cut in two at `t` with a tee; the second half keeps the id, so what left its end still does. */
function splitAt(state, pipeId, t, take) {
  const { piece, index, pipe } = findPipe(state, pipeId);
  const a = pipe.length === null ? null : Math.min(pipe.length, round1(pipe.length * t));
  const b = a === null ? null : Math.round((pipe.length - a) * 1e6) / 1e6;
  const n = pipe.squares;
  const first = n === null ? null : Math.max(1, Math.min(n - 1, Math.round(n * t)));
  const id = take('p');
  const half = { ...pipe, id, length: a, end: 'Tee', branch: '', madeByJoin: true, squares: first };
  const pipes = piece.pipes.toSpliced(index, 1, half, { ...pipe, length: b, squares: n === null ? null : Math.max(1, n - first) });
  return { state: setPiece(state, piece.id, { pipes }), up: id };
}

/** Gives the routes of a floor group the floor. */
const onFloor = (state, piece, floor) => {
  const group = new Set(floorGroup(state, piece).map((p) => p.id));
  return withPieces(state, (p) => (group.has(p.id) ? { ...p, floor } : p));
};

/** Makes `childId` begin at the end of the pipe `upId`, with a riser between when they are on different floors. */
function attach(before, upId, childId, take) {
  let state = before;
  const up = findPipe(state, upId);
  const child = pieceOf(state, childId);
  const last = up.index === up.piece.pipes.length - 1;
  const free = last && freeEnd(state, up.piece);
  const word = isItem(child.start) ? child.start : '';
  let riser = null;
  let note = null;
  let from = upId;
  if (!free && !up.pipe.end.startsWith('Tee')) state = setPipe(state, upId, { end: 'Tee', madeByJoin: true });
  if (up.piece.kind === 'route' && child.kind === 'route') {
    const [a, b] = [up.piece.floor, child.floor];
    if (a && b && a !== b) {
      from = take('p');
      riser = take('r');
      const pipe = {
        id: from, direction: upOrDown(state.floors, a, b), length: null, dn: up.pipe.dn, end: word, branch: '', squares: null,
      };
      const piece = { id: riser, kind: 'riser', name: '', floor: null, source: child.source, start: 'Start', from: { pipe: upId }, pipes: [pipe] };
      state = { ...state, pieces: [...state.pieces, piece] };
    } else if (a !== b) {
      state = onFloor(onFloor(state, up.piece, a ?? b), child, a ?? b);
    }
  }
  if (free) {
    state = resetElbow(state, upId);
    const { end } = findPipe(state, upId).pipe;
    // A riser keeps the child's pump or tank at its own end.
    if (end === 'Fitting' || end === '') state = setPipe(state, upId, { end: riser ? '' : word });
  } else if (word && !riser) note = `The ${word.toLowerCase()} at the start of ${child.name || 'the riser'} is left out: a tee is there now.`;
  // Listed last, so it leaves what went on from there as it was.
  const joined = { ...pieceOf(state, childId), start: 'Start', from: { pipe: from } };
  const rest = state.pieces.filter((p) => p.id !== childId && p.id !== riser);
  const pieces = [...rest, ...(riser ? [pieceOf(state, riser)] : []), joined];
  return { state: { ...state, pieces }, riser, note };
}

/** In a hand-placed drawing the side that was joined to stays where it is. `turned` says the anchor's pipe was turned round. */
function holdStill(before, after, anchor, turned) {
  if (!after.placed) return after;
  const was = positionsOf(before).get(anchor.pipe);
  const now = positionsOf(after).get(anchor.pipe);
  const [p, q] = [was[anchor.at], now[turned ? (anchor.at === 'end' ? 'start' : 'end') : anchor.at]];
  const root = rootOf(after, findPipe(after, anchor.pipe).piece).id;
  const [x, y] = after.placed.roots[root];
  return { ...after, placed: { ...after.placed, roots: { ...after.placed.roots, [root]: [x + p[0] - q[0], y + p[1] - q[1]] } } };
}

/** Lengthens the riser a join put into a hand-placed drawing until its floors are apart; only the dragged side moves. */
function partNew(state, riserId, draggedId) {
  const riser = pieceOf(state, riserId);
  const pipes = new Set(riser.pipes.map((p) => p.id));
  const all = componentOf(state, riser);
  // Everything beyond the riser.
  const beyond = new Set();
  for (let grew = true; grew;) {
    grew = false;
    for (const p of all) {
      if (beyond.has(p.id) || !p.from) continue;
      const parent = findPipe(state, p.from.pipe);
      if (pipes.has(p.from.pipe) || beyond.has(parent.piece.id)) {
        beyond.add(p.id);
        grew = true;
      }
    }
  }
  const side = beyond.has(draggedId) ? beyond : new Set(all.filter((p) => p.id !== riserId && !beyond.has(p.id)).map((p) => p.id));
  return partRisers(state, side, [...pipes]).state;
}

/**
 * Join the start or end of a piece to a target: the end of a pipe `{ pipe, at: 'end' }`, a point along it
 * `{ pipe, at: 0..1 }`, or the free start of a piece `{ piece, at: 'start' }`.
 * @returns {{ state: object, message: string|null, riser: string|null, note: string|null }} `message` says why nothing
 *   was joined; `riser` is the riser that was put between; `note` is something to tell the person
 */
export function join(state, pieceId, end, target) {
  const no = (message) => ({ state, message, riser: null, note: null });
  const piece = pieceOf(state, pieceId);
  const to = resolve(state, target);
  if (componentOf(state, piece).includes(to.piece)) return no('They are already joined.');
  if (to.start && to.piece.from) return no(BOTH);
  const way = plan(state, piece, end, to);
  if (!way) return no(BOTH);
  const made = ids(state);
  let out = state;
  let { up } = way;
  if (way.turn) out = turnedRound(out, way.turn);
  if (way.t !== undefined && way.t < 1) ({ state: out, up } = splitAt(out, up, way.t, made.take));
  const joined = attach(out, up, way.child.id, made.take);
  out = done(state, orientRisers({ ...joined.state, nextId: made.next }), new Set(way.turn ? [way.turn.id] : []));
  if (joined.riser && out.placed) out = partNew(out, joined.riser, piece.id);
  const anchor = to.start ? { pipe: to.piece.pipes[0].id, at: 'start' } : { pipe: to.pipe.id, at: 'end' };
  const turned = Boolean(way.turn?.pipes.some((p) => p.id === anchor.pipe));
  return { state: holdStill(state, out, anchor, turned), message: null, riser: joined.riser, note: joined.note };
}

/**
 * Takes a piece off what it continues from. A riser with nothing on it goes altogether.
 * @returns {{ state: object, message: string|null }}
 */
export function unjoin(state, pieceId) {
  const piece = pieceOf(state, pieceId);
  if (!piece.from) return refuse(state, 'It isn\u2019t joined.');
  const parent = piece.from.pipe;
  const children = childMap(state);
  const bare = piece.kind === 'riser' && !piece.pipes.some((p) => children.has(p.id));
  let out = bare ? { ...state, pieces: state.pieces.filter((p) => p !== piece) } : setPiece(state, pieceId, { from: null, start: 'Start' });
  out = dropTee(out, parent);
  if (!needsTee(out, parent)) out = resetElbow(out, parent);
  return { state: done(state, orientRisers(out)), message: null };
}
