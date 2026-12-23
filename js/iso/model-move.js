// Taking joined ends apart and putting them elsewhere (docs/ISOMETRIC.md section 2). Pure.

import { childMap, findPipe, freeEnd, pieceOf, riserSpans, setPipe } from './model-base.js';
import { freeze, movePart } from './model-hand.js';
import { join, unjoin } from './model-join.js';

/** The route that alone hangs on a riser a join made for it, or null. */
function madeFor(state, riser) {
  if (!riser.madeFor) return null;
  const mine = new Set(riser.pipes.map((p) => p.id));
  const on = state.pieces.filter((p) => mine.has(p.from?.pipe));
  return on.length === 1 && on[0].id === riser.madeFor ? on[0] : null;
}

/**
 * Takes one end of a piece off what it is joined to: at the 'start' that is `unjoin`; at the 'end' everything that
 * begins there comes off.
 * @returns {{ state: object, message: string|null }}
 */
export function detach(state, pieceId, end) {
  if (end === 'start') return unjoin(state, pieceId);
  const last = pieceOf(state, pieceId).pipes.at(-1).id;
  if (!childMap(state).has(last)) return { state, message: 'It isn\u2019t joined.' };
  let out = state;
  for (let leaving = childMap(out).get(last); leaving; leaving = childMap(out).get(last)) {
    const route = leaving[0].kind === 'riser' ? madeFor(out, leaving[0]) : null;
    out = unjoin(out, (route ?? leaving[0]).id).state;
  }
  return { state: out, message: null };
}

/**
 * The target in the state after a detach, where two halves of a pipe may have become one; null when what it names went
 * with the detach.
 */
function retarget(before, after, target) {
  if (target.piece !== undefined) return pieceOf(after, target.piece) ? target : null;
  const { piece, index, pipe } = findPipe(before, target.pipe);
  const [previous, next] = [piece.pipes[index - 1], piece.pipes[index + 1]];
  const there = (p) => Boolean(findPipe(after, p.id));
  const t = target.at === 'end' ? 1 : target.at;
  /** The share of the first of two halves in the one pipe they became. */
  const shareOf = (a, b) => {
    const known = [[a.length, b.length], [a.squares, b.squares]].find(([x, y]) => x !== null && y !== null && x + y > 0);
    const [x, y] = known ?? [1, 1];
    return x / (x + y);
  };
  if (there(pipe)) {
    if (!previous?.half || there(previous)) return target;
    const share = shareOf(previous, pipe);
    return { pipe: pipe.id, at: t >= 1 ? 'end' : share + t * (1 - share) };
  }
  return pipe.half && next && there(next) ? { pipe: next.id, at: t * shareOf(pipe, next) } : null;
}

/** A length typed on the riser a join had made stays with the new one between the same floors. */
function keepLength(before, after, pieceId, riserId) {
  const from = pieceOf(before, pieceId).from;
  const old = from && findPipe(before, from.pipe).piece;
  if (!old || old.madeFor !== pieceId || old.pipes.length > 1 || old.pipes[0].length === null) return after;
  const made = pieceOf(after, riserId);
  const floors = (state, riser) => riserSpans(state, riser).map((s) => `${s.from} ${s.to}`).join();
  return floors(before, old) === floors(after, made) ? setPipe(after, made.pipes[0].id, { length: old.pipes[0].length }) : after;
}

/**
 * Moves an end of a piece, joined or not: off what it is joined to, then onto `target` (as `join` takes it), or left
 * free. Left free, its part moves by `shift` lattice steps, so that the gap shows. The far end of a riser that a join made
 * is the start of the route it was made for.
 * @returns {ReturnType<typeof join>} with the given state when it refuses
 */
export function moveEnd(state, pieceId, end, target, shift = [0, 0]) {
  const same = { state, message: null, riser: null, riserKnown: false, note: null };
  const piece = pieceOf(state, pieceId);
  const route = end === 'end' && piece.kind === 'riser' ? madeFor(state, piece) : null;
  if (route) return moveEnd(state, route.id, 'start', target, shift);
  const joined = end === 'start' ? Boolean(piece.from) : !freeEnd(state, piece);
  if (!joined) return target ? join(state, pieceId, end, target) : same;
  const moves = !target && (shift[0] || shift[1]);
  // The picture is frozen first, so that only what comes off moves.
  const base = moves ? freeze(state) : state;
  const off = detach(base, pieceId, end).state;
  if (!target) return { ...same, state: moves ? movePart(off, pieceId, shift) : off };
  const to = retarget(base, off, target);
  if (!to) return { ...same, message: 'What is there goes when this end comes off.' };
  const out = join(off, pieceId, end, to);
  if (out.message) return { ...out, state };
  if (!out.riser || end !== 'start') return out;
  const kept = keepLength(base, out.state, pieceId, out.riser);
  return { ...out, state: kept, riserKnown: out.riserKnown || kept !== out.state };
}
