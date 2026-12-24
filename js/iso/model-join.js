// Joining pieces, taking them apart and turning a flow round (docs/ISOMETRIC.md section 2). Pure.

import {
  changeEnd, childMap, componentOf, done, endMemory, findPipe, floorGroup, forgetEnd, freeEnd, ids, leaveEnd, movePlaces, orientRisers,
  overshoot, pieceOf, positionsOf, riserSpans, rootOf, setPiece, setPipe, sure, upOrDown, withPieces,
} from './model-base.js';
import { atEnd, atStart, forEnd, forStart, otherSide, withoutEndItem, withoutStartItem } from './ends.js';
import { riserHeights } from './heights.js';
import { partRisers } from './model-hand.js';
import { OPPOSITE } from './pipe-list.js';

const isItem = (word) => word === 'Pump' || word === 'Tank';
const refuse = (state, message) => ({ state, message });
const BOTH = 'Both already have a flow. Unjoin one of them first.';
const round1 = (n) => Math.round(n * 10) / 10;

/** Why the piece can't be turned round, or null. */
export function reverseProblem(state, piece) {
  if (piece.from) return 'It continues from another piece. Unjoin it first.';
  if (!freeEnd(state, piece)) return 'Something is joined to its far end. Unjoin that first.';
  const { end } = piece.pipes.at(-1);
  if (end.startsWith('Tee') || end.startsWith('Elbow')) return 'There is a fitting at its open end. Set that End to automatic first.';
  return null;
}

/**
 * The moved labels of a piece that is turned round, kept at their points: the name at the end of a pipe is then at the end
 * of the one after it, and a length goes to what is then the first pipe of its straight pipe.
 */
function turnedLabels(labels, pipes) {
  const same = (a, b) => a && b && a.direction === b.direction && a.dn === b.dn;
  const keyNow = (key) => {
    const [id, at] = key.split(':');
    let i = pipes.findIndex((p) => p.id === id);
    if (i < 0) return key;
    if (at === 'start') return i ? key : `${id}:end`;
    if (at === 'end') return i < pipes.length - 1 ? `${pipes[i + 1].id}:end` : `${id}:start`;
    while (same(pipes[i], pipes[i + 1])) i += 1;
    return pipes[i].id;
  };
  return Object.fromEntries(Object.entries(labels).map(([key, offset]) => [keyNow(key), offset]));
}

/**
 * The root piece turned round. What is at a point stays at that point, so each pipe takes the End of the one before it,
 * and what left a tee still leaves it.
 */
function turnedRound(state, piece) {
  const { pipes } = piece;
  const last = pipes.at(-1);
  // A fitting at a start isn't drawn, but it is back when that end is the far one again.
  const startWord = isItem(piece.start) ? piece.start : piece.startFitting ? 'Fitting' : '';
  const reversed = pipes.map((pipe, i) => {
    const before = pipes[i - 1];
    // What a tank or set is like stays at its point; looking along the flow, the two sides of a set change places.
    const item = otherSide(before ? atEnd(before) : atStart(piece));
    return {
      ...withoutEndItem(forgetEnd(pipe)), direction: OPPOSITE[pipe.direction], end: before ? before.end : startWord,
      branch: before ? before.branch : '', ...endMemory(before), ...forEnd(item),
    };
  }).reverse();
  // The tee that was at the end of pipe i is now at the end of pipe i + 1.
  const moved = new Map(pipes.slice(0, -1).map((pipe, i) => [pipe.id, pipes[i + 1].id]));
  // The ends of the table stay at their points.
  const flip = (place) => (pipes.some((p) => p.id === place.pipe) ? { ...place, at: place.at === 'end' ? 'start' : 'end' } : place);
  const path = state.path && { from: flip(state.path.from), to: flip(state.path.to) };
  return withPieces({ ...state, path, labels: turnedLabels(state.labels, pipes) }, (p) => {
    if (p === piece) {
      const { startFitting, ...own } = withoutStartItem(p);
      return {
        ...own, start: isItem(last.end) ? last.end : 'Start', ...(last.end === 'Fitting' && { startFitting: true }), ...forStart(otherSide(atEnd(last))), pipes: reversed,
      };
    }
    return p.from && moved.has(p.from.pipe) ? { ...p, from: { pipe: moved.get(p.from.pipe) } } : p;
  });
}

/** @returns {{ state: object, message: string|null }} */
export function reverse(state, pieceId) {
  const piece = pieceOf(state, pieceId);
  const message = reverseProblem(state, piece);
  if (message) return refuse(state, message);
  return { state: done(state, orientRisers(turnedRound(state, piece), [pieceId]), new Set([pieceId])), message: null };
}

/**
 * Where a join goes: the piece and pipe, and `t` from 0 to 1 along it (1 is its end), or the free start of a piece.
 */
export function resolve(state, target) {
  if (target.piece !== undefined) return { piece: pieceOf(state, target.piece), start: true };
  const { piece, index, pipe } = findPipe(state, target.pipe);
  let t = target.at === 'end' ? 1 : target.at;
  // A point so near an end that a share of the length would round to nothing is that end.
  if (t > 0 && t < 1 && pipe.length !== null) {
    const share = round1(pipe.length * t);
    if (share <= 0) t = 0;
    else if (share >= pipe.length) t = 1;
  }
  if (t >= 1) return { piece, pipe, t: 1 };
  if (t > 0) return { piece, pipe, t };
  // The start of a pipe is the end of the one before it, or the free start of the piece.
  if (index) return { piece, pipe: piece.pipes[index - 1], t: 1 };
  return piece.from ? { piece: findPipe(state, piece.from.pipe).piece, pipe: findPipe(state, piece.from.pipe).pipe, t: 1 } : { piece, start: true };
}

/** A pump anywhere in the part the piece belongs to: its flow has to stay as it is. */
const hasPump = (state, piece) => componentOf(state, piece)
  .some((p) => (!p.from && p.start === 'Pump') || p.pipes.some((pipe) => pipe.end === 'Pump'));

/**
 * Who goes on from whom: `child` begins at the end of the pipe `up` (or at a point along it), after `turn` has been
 * reversed. Where either side could be turned, the one without a pump is, so flow leaves the pump. Null when neither side
 * can give way.
 */
function plan(state, piece, end, target) {
  const other = target.piece;
  const can = (p) => !reverseProblem(state, p);
  const spare = (p, than) => can(p) && (!can(than) || (!hasPump(state, p) && hasPump(state, than)));
  if (target.start) {
    if (end === 'end') return { child: other, up: piece.pipes.at(-1).id };
    if (piece.from) return null;
    if (can(other) && !spare(piece, other)) return { child: piece, up: other.pipes[0].id, turn: other };
    return can(piece) ? { child: other, up: piece.pipes[0].id, turn: piece } : null;
  }
  const along = { up: target.pipe.id, t: target.t };
  if (end === 'start') return piece.from ? null : { child: piece, ...along };
  // At the free end of the target, that end can become a free start instead.
  const free = target.t === 1 && target.pipe === other.pipes.at(-1) && can(other);
  if (free && (!can(piece) || spare(other, piece))) return { child: other, up: piece.pipes.at(-1).id, turn: other };
  return can(piece) ? { child: piece, ...along, turn: piece } : null;
}

/** The pipe cut in two at `t` with a tee; the second half keeps the id, so what left its end still does. */
export function splitAt(state, pipeId, t, take) {
  const { piece, index, pipe } = findPipe(state, pipeId);
  const a = pipe.length === null ? null : Math.min(pipe.length, round1(pipe.length * t));
  const b = a === null ? null : Math.round((pipe.length - a) * 1e6) / 1e6;
  const n = pipe.squares;
  const first = n === null ? null : Math.max(1, Math.min(n - 1, Math.round(n * t)));
  const id = take('p');
  const rest = n === null ? null : Math.max(1, n - first);
  // The two shares of a typed riser length are guesses: only their sum was said.
  const guess = piece.kind === 'riser' && a !== null ? { guess: pipe.guess ?? id } : {};
  const { over, ...plain } = pipe;
  const half = { ...withoutEndItem(plain), ...guess, id, length: a, end: 'Tee', branch: '', wasEnd: '', half: true, squares: first, ...(n !== null && first + rest > n && { over: first + rest - n }) };
  const pipes = piece.pipes.toSpliced(index, 1, half, { ...pipe, ...guess, length: b, squares: rest });
  return { state: movePlaces(setPiece(state, piece.id, { pipes }), pipeId, 'start', id), up: id };
}

/** Gives the routes of a floor group the floor. */
const onFloor = (state, piece, floor) => {
  const group = new Set(floorGroup(state, piece).map((p) => p.id));
  return withPieces(state, (p) => (group.has(p.id) ? { ...p, floor } : p));
};

/** A tee, or a pipe end that a turn made, gives way to what a join puts there. */
const GIVES_WAY = new Set(['', 'Elbow 90', 'Elbow 45', 'None', 'Fitting']);
const itemHere = (word) => `there is a ${word.toLowerCase()} here`;

/** Why a route of this floor can't start partway up the riser, at the end of its pipe `index`, or null. */
function notBetween(state, riser, index, floor) {
  const spans = riserSpans(state, riser);
  if (!overshoot(state.floors, riser, spans, index, floor)) return null;
  const name = (id) => state.floors.find((f) => f.id === id).name;
  const [from, to] = [spans[index].from, spans[index + 1]?.to ?? null];
  const low = from ?? to;
  // With one floor known, the riser's direction says on which side of it there is room.
  const side = (riser.pipes[index].direction === 'Up') === Boolean(from) ? 'above' : 'below';
  const where = from && to ? `between ${name(from)} and ${name(to)}` : `${side} ${name(low)}`;
  return `${name(floor)} is not ${where}. Join it to the end of the riser.`;
}

/**
 * Makes `childId` begin at the end of the pipe `upId`, with a riser between when a route that touches that point is on
 * another floor. `refused` says why it can't be done.
 */
export function attach(before, upId, childId, take) {
  let state = before;
  const up = findPipe(state, upId);
  const child = pieceOf(state, childId);
  const free = up.index === up.piece.pipes.length - 1 && freeEnd(state, up.piece);
  const held = up.pipe.end;
  if (!free && isItem(held)) return { refused: `There is a ${held.toLowerCase()} here. Join beside it.` };
  const word = isItem(child.start) ? child.start : '';
  let riser = null;
  let note = null;
  let from = upId;
  const there = childMap(state).get(upId)?.filter((p) => p.kind === 'route') ?? [];
  const touching = up.piece.kind === 'route' ? up.piece : there.find((p) => p.floor) ?? there[0];
  // A point that the riser goes on from, with no floor of its own yet, takes only a floor the riser passes on its way.
  const goesOn = up.index < up.piece.pipes.length - 1 || childMap(state).get(upId)?.some((p) => p.kind === 'riser');
  if (up.piece.kind === 'riser' && goesOn && !touching?.floor && child.kind === 'route' && child.floor) {
    const refused = notBetween(state, up.piece, up.index, child.floor);
    if (refused) return { refused };
  }
  if (!free && !held.startsWith('Tee')) state = changeEnd(state, upId, 'Tee');
  if (touching && child.kind === 'route') {
    const [a, b] = [touching.floor, child.floor];
    if (a && b && a !== b) {
      from = take('p');
      riser = take('r');
      const pipe = {
        id: from, direction: upOrDown(state.floors, a, b), length: null, dn: up.pipe.dn, end: word, branch: '', squares: null,
        ...(word && forEnd(atStart(child))),
      };
      const piece = {
        id: riser, kind: 'riser', name: '', floor: null, source: child.source, start: 'Start', from: { pipe: upId }, pipes: [pipe],
        madeFor: childId,
      };
      state = { ...state, pieces: [...state.pieces, piece] };
    } else if (a !== b) {
      state = onFloor(onFloor(state, touching, a ?? b), child, a ?? b);
    }
  }
  if (free) {
    // A riser keeps the child's pump or tank at its own end.
    const next = GIVES_WAY.has(held) ? (riser ? '' : word) : held;
    if (next !== held) state = changeEnd(state, upId, next);
    // The tank or pumps of the start go to the pipe that now has them.
    if (word && next === word && next !== held) state = setPipe(state, upId, forEnd(atStart(child)));
  }
  if (word && !riser) {
    const why = isItem(held) ? itemHere(held) : (!free || held.startsWith('Tee')) && 'a tee is there now';
    if (why) note = `The ${word.toLowerCase()} at the start of ${child.name || 'the riser'} is left out: ${why}.`;
  }
  // Listed last, so it leaves what went on from there as it was. What its start was like is kept with it only while no
  // pipe has taken it over.
  const there2 = findPipe(state, from).pipe;
  const given = word && there2.end === word && (riser || (free && held !== word));
  const own = pieceOf(state, childId);
  const joined = { ...(given ? withoutStartItem(own) : own), start: 'Start', from: { pipe: from }, ...(word && { startBefore: word }) };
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
  if (!after.placed.roots[root]) return after;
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
 * @returns {{ state: object, message: string|null, riser: string|null, riserKnown: boolean, note: string|null }}
 *   `message` says why nothing was joined; `riser` is the riser that was put between, and `riserKnown` whether its length
 *   follows from the floors or other risers; `note` is something to tell the person
 */
export function join(state, pieceId, end, target) {
  const no = (message) => ({ state, message, riser: null, riserKnown: false, note: null });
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
  if (joined.refused) return no(joined.refused);
  out = done(state, orientRisers({ ...joined.state, nextId: made.next }, [way.child.id]), new Set(way.turn ? [way.turn.id] : []));
  if (joined.riser && out.placed) out = partNew(out, joined.riser, piece.id);
  const anchor = to.start ? { pipe: to.piece.pipes[0].id, at: 'start' } : { pipe: to.pipe.id, at: 'end' };
  const turned = Boolean(way.turn?.pipes.some((p) => p.id === anchor.pipe));
  const riserKnown = Boolean(joined.riser) && riserHeights(out).lengths.has(pieceOf(out, joined.riser).pipes[0].id);
  return { state: holdStill(state, out, anchor, turned), message: null, riser: joined.riser, riserKnown, note: joined.note };
}

/** A riser that a join made, with nothing left at its far end. */
const leadsNowhere = (state, piece) => Boolean(piece.madeFor) && freeEnd(state, piece);

/**
 * A riser that a join made, after the route it was made for left: it ends at the last point that is still used, and is
 * then there for what is on that point. With nothing on it, it goes.
 */
function shorten(state, riser) {
  const children = childMap(state);
  const used = riser.pipes.findLastIndex((p) => children.has(p.id));
  if (used < 0) {
    const out = leaveEnd({ ...state, pieces: state.pieces.filter((p) => p.id !== riser.id) }, riser.from?.pipe);
    // The riser below, if a join made it too, may now lead nowhere.
    const below = riser.from && findPipe(out, riser.from.pipe)?.piece;
    return below && leadsNowhere(out, below) ? shorten(out, below) : out;
  }
  const gone = new Set(riser.pipes.slice(used + 1).map((p) => p.guess).filter(Boolean));
  let pipes = riser.pipes.slice(0, used + 1)
    // A share whose other shares are gone no longer says anything.
    .map((p) => (gone.has(p.guess) ? { ...sure(p), length: null } : p));
  if (used < riser.pipes.length - 1) {
    const { half, over, ...end } = pipes.at(-1);
    pipes = [...pipes.slice(0, -1), end];
  }
  const there = children.get(pipes.at(-1).id);
  const madeFor = (there.find((p) => p.kind === 'route') ?? there[0]).id;
  return leaveEnd(setPiece(state, riser.id, { pipes, madeFor }), pipes.at(-1).id);
}

/**
 * Takes a piece off what it continues from, and puts back what was there before they were joined. A riser that a join
 * made for this route goes with it as far as nothing else is on it; any other riser stays.
 * @returns {{ state: object, message: string|null }}
 */
export function unjoin(state, pieceId) {
  const piece = pieceOf(state, pieceId);
  if (!piece.from) return refuse(state, 'It isn\u2019t joined.');
  const parent = piece.from.pipe;
  const below = findPipe(state, parent);
  const { startBefore, ...loose } = piece;
  // What the pipe has for this start goes back with it, when the pipe loses it.
  const held = startBefore && below.pipe.end === startBefore ? atEnd(below.pipe) : null;
  const goBack = (after) => {
    if (!held || findPipe(after, parent)?.pipe.end === startBefore) return after;
    return withPieces(after, (p) => (p.id === pieceId ? { ...withoutStartItem(p), ...forStart(held) } : p));
  };
  let out = withPieces(state, (p) => (p === piece ? { ...loose, from: null, start: startBefore ?? 'Start' } : p));
  // The pump or tank goes back with the piece, not to be there twice.
  if (below.piece.kind === 'riser' && startBefore && below.pipe.end === startBefore) out = setPipe(out, parent, { end: '' });
  if (below.piece.madeFor === pieceId || leadsNowhere(out, below.piece)) {
    out = shorten(out, pieceOf(out, below.piece.id));
    // The point the piece left is still there when the riser goes on past it.
    if (findPipe(out, parent)) out = leaveEnd(out, parent);
  } else out = leaveEnd(out, parent);
  return { state: done(state, orientRisers(goBack(out), [pieceId, below.piece.id])), message: null };
}
