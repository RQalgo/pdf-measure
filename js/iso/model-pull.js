// Pipes edited on the sheet by pulling (docs/ISOMETRIC.md section 2): what can be pulled out of a point or a pipe,
// sliding a corner or a pipe along the grid, the fitting at a point, and a route drawn from nothing. Pure.
//
// A place is `{ pipe, at }`: 'end' or 'start' of a pipe, or how far along it, from 0 to 1. One point has one name: the
// end of the pipe that leads to it, or the start of a root (`placeOf`).

import { atEnd, forEnd, withoutEndItem, withoutStartItem } from './ends.js';
import { COS30, STEPS, perUnit } from './layout.js';
import {
  childMap, done, findPipe, forgetEnd, ids, movePlaces, orientRisers, pieceOf, positionsOf, rootOf, routeName, setPipe,
} from './model-base.js';
import { removePiece, removePipe, setEnd, setEndItem, setStart } from './model-edit.js';
import { MAX_SQUARES, fitted, freeze } from './model-hand.js';
import { attach, resolve, splitAt } from './model-join.js';
import { DIRECTIONS, OPPOSITE, elbowFor, turnBetween } from './pipe-list.js';

/** A riser pipe is not made shorter than this by sliding, as by dragging a block. */
const RISER_LEAST = 2;
/** A new route is drawn with one pipe of so many squares. */
export const NEW_SQUARES = 5;

const isItem = (word) => word === 'Pump' || word === 'Tank';
const vertical = (d) => d === 'Up' || d === 'Down';
const clamp = (n, low, high) => Math.min(high, Math.max(low, n)) || 0;

/** The squares, in units of its direction, that a pipe is drawn with now. */
const drawnSquares = (state, pipe) => pipe.squares ?? positionsOf(state).get(pipe.id).steps / perUnit(pipe.direction);

/**
 * The drawing placed by hand, with every drawn length written down. A pipe made after the first drag has none yet, and
 * what it takes would change with its neighbours.
 */
function pinned(state) {
  const out = freeze(state);
  if (out.pieces.every((p) => p.pipes.every((pipe) => pipe.squares !== null))) return out;
  const at = positionsOf(out);
  const squared = (pipe) => (pipe.squares === null && at.get(pipe.id).steps ? { ...pipe, squares: at.get(pipe.id).steps / perUnit(pipe.direction) } : pipe);
  return { ...out, pieces: out.pieces.map((p) => ({ ...p, pipes: p.pipes.map(squared) })) };
}

/**
 * The place under its one name, or null when its pipe is gone. A place along a pipe goes to a whole square of it, and near
 * enough to an end of the pipe it is that point.
 */
export function placeOf(state, place) {
  const found = place && findPipe(state, place.pipe);
  if (!found) return null;
  const { piece, index, pipe } = found;
  let { at } = place;
  if (typeof at === 'number') {
    const n = Math.round(drawnSquares(state, pipe));
    const t = n >= 2 && at > 0 && at < 1 ? clamp(Math.round(at * n), 1, n - 1) / n : at;
    if (t > 0 && t < 1) {
      const to = resolve(state, { pipe: pipe.id, at: t });
      if (to.t > 0 && to.t < 1) return { pipe: pipe.id, at: t };
      at = to.start || to.pipe !== pipe ? 'start' : 'end';
    } else at = t >= 1 ? 'end' : 'start';
  }
  if (at === 'end') return { pipe: pipe.id, at };
  if (index) return { pipe: piece.pipes[index - 1].id, at: 'end' };
  return piece.from ? { pipe: piece.from.pipe, at: 'end' } : { pipe: pipe.id, at: 'start' };
}

/**
 * What meets at a point: the pipe that leads to it (null at the start of a root), its piece, and the pipes that leave it,
 * the one that goes on first.
 */
function meeting(state, { pipe: id, at }, children = childMap(state)) {
  const { piece, index, pipe } = findPipe(state, id);
  if (at === 'start') return { piece, index: -1, before: null, after: [{ piece, pipe }] };
  const next = piece.pipes[index + 1];
  const after = [
    ...(next ? [{ piece, pipe: next }] : []),
    ...(children.get(id) ?? []).map((child) => ({ piece: child, pipe: child.pipes[0] })),
  ];
  return { piece, index, before: pipe, after };
}

/** The directions in which a pipe can be pulled out of a place: none where the model's rules let nothing begin. */
export function directionsAt(state, place) {
  const at = placeOf(state, place);
  if (!at) return [];
  if (typeof at.at === 'number') {
    const { direction } = findPipe(state, at.pipe).pipe;
    return DIRECTIONS.filter((d) => d !== direction && d !== OPPOSITE[direction]);
  }
  const { piece, before, after } = meeting(state, at);
  // A pump or tank that the pipe passes takes no joint.
  if (before && after.length && isItem(before.end)) return [];
  const used = new Set(after.map((a) => a.pipe.direction));
  if (before) used.add(OPPOSITE[before.direction]);
  // Up and down from a riser would be the riser itself.
  const riser = piece.kind === 'riser' || after.some((a) => a.piece.kind === 'riser');
  return DIRECTIONS.filter((d) => !used.has(d) && !(riser && vertical(d)));
}

const freshPipe = (id, direction, dn, squares) => ({ id, direction, length: null, dn, end: '', branch: '', squares });

/** A route of one pipe, not joined to anything yet. */
const freshRoute = (state, id, pipe, floor, source) => ({
  id, kind: 'route', name: routeName(state.pieces), floor, source, start: 'Start', from: null, pipes: [pipe],
});

const withRoot = (state, id, point) => ({ ...state, placed: { ...state.placed, roots: { ...state.placed.roots, [id]: point } } });

/** Before the start of a root: the point that was its start stays, and the start is where the pipe was pulled to. */
function before(state, piece, direction, squares, made) {
  const first = piece.pipes[0];
  const pipe = freshPipe(made.take('p'), OPPOSITE[direction], first.dn, squares);
  const [x, y] = positionsOf(state).get(first.id).start;
  const [dx, dy] = STEPS[direction];
  const k = squares * perUnit(direction);
  const start = [x + dx * k, y + dy * k];
  // The name of the start and the table's end there go to the new start.
  const moved = movePlaces({ ...state, labels: without(state.labels, first.id) }, first.id, 'start', pipe.id);
  const labels = { ...moved.labels, ...(state.labels[first.id] && { [first.id]: state.labels[first.id] }) };
  let out = { ...moved, labels };
  let route = piece.id;
  if (piece.kind === 'route') {
    out = { ...out, pieces: out.pieces.map((p) => (p.id === piece.id ? { ...p, pipes: [pipe, ...p.pipes] } : p)) };
  } else {
    // A riser is only up and down: a route comes to it, and takes over what it starts with.
    route = made.take('r');
    const { startTank, startSet, start: word } = piece;
    const own = { ...freshRoute(out, route, pipe, null, piece.source), start: word, ...(startTank && { startTank }), ...(startSet && { startSet }) };
    const riser = { ...withoutStartItem(piece), start: 'Start', from: { pipe: pipe.id } };
    out = { ...out, pieces: [...out.pieces.map((p) => (p.id === piece.id ? riser : p)), own] };
  }
  const settled = done(state, out);
  return { state: withRoot(settled, route, start), pipe: pipe.id, piece: route };
}

const without = (labels, key) => {
  if (!(key in labels)) return labels;
  const { [key]: gone, ...rest } = labels;
  return rest;
};

/** On from the free end of a route: what was at the end is at the new one. */
function onward(state, piece, direction, squares, made) {
  const last = piece.pipes.at(-1);
  const goes = isItem(last.end) || last.end === 'Fitting';
  const pipe = { ...freshPipe(made.take('p'), direction, last.dn, squares), ...(goes && { end: last.end }), ...atEnd(last) };
  const pipes = [...piece.pipes.slice(0, -1), { ...withoutEndItem(forgetEnd(last)), end: '', branch: '' }, pipe];
  // The name of the end and the table's end there go along.
  const moved = movePlaces(state, last.id, 'end', pipe.id);
  return { state: done(state, { ...moved, pieces: moved.pieces.map((p) => (p.id === piece.id ? { ...p, pipes } : p)) }), pipe: pipe.id, piece: piece.id };
}

/** A new route from the end of the pipe `upId`, with the tee that needs. */
function branch(state, upId, direction, squares, made) {
  const { piece, index, pipe: up } = findPipe(state, upId);
  const free = index === piece.pipes.length - 1 && !childMap(state).has(upId);
  // At the free end of a riser, its pump, tank or fitting goes on to the end of the new pipe.
  const goes = free && piece.kind === 'riser' && (isItem(up.end) || up.end === 'Fitting');
  const pipe = { ...freshPipe(made.take('p'), direction, up.dn, squares), ...(goes && { end: up.end }), ...(goes && forEnd(atEnd(up))) };
  const id = made.take('r');
  const route = freshRoute(state, id, pipe, piece.kind === 'route' ? piece.floor : null, piece.source);
  let out = goes ? setPipe(state, upId, { end: '' }) : state;
  out = { ...out, pieces: [...out.pieces, route] };
  const joined = attach(out, upId, id, made.take);
  if (joined.refused) return { message: joined.refused };
  return { state: done(state, joined.state), pipe: pipe.id, piece: id };
}

/**
 * Pulls a pipe of `squares` drawn squares (in units of the direction) out of a place. At a free end or start the route
 * goes on; anywhere else a route begins there, on the same floor. The metres of the new pipe are blank.
 * @returns {{ state: object, message: string|null, pipe: string|null, piece: string|null }} `pipe` is the new one and
 *   `piece` the route it is on
 */
export function pull(state, place, direction, squares) {
  const no = (message) => ({ state, message, pipe: null, piece: null });
  let at = placeOf(state, place);
  if (!at || !directionsAt(state, at).includes(direction)) return no('No pipe can be pulled that way there.');
  const n = clamp(Math.round(squares), 1, MAX_SQUARES) || 1;
  let out = pinned(state);
  const made = ids(out);
  let result;
  if (typeof at.at === 'number') {
    const split = splitAt(out, at.pipe, at.at, made.take);
    result = branch(split.state, split.up, direction, n, made);
  } else if (at.at === 'start') result = before(out, findPipe(out, at.pipe).piece, direction, n, made);
  else {
    const { piece, index, pipe } = findPipe(out, at.pipe);
    const free = index === piece.pipes.length - 1 && !childMap(out).has(at.pipe);
    result = free && piece.kind === 'route' && !pipe.end.startsWith('Tee')
      ? onward(out, piece, direction, n, made) : branch(out, at.pipe, direction, n, made);
  }
  if (result.message) return no(result.message);
  const next = fitted(orientRisers({ ...result.state, nextId: made.next }, [result.piece]));
  return { state: next, message: null, pipe: result.pipe, piece: result.piece };
}

// ------------------------------------------------------------------ sliding

/**
 * The pipes that give when a corner `{ at }` or a pipe `{ pipe }` is slid: the one before it and the one after, either
 * may be null. Null when there is nothing to slide: a free end is moved with its handle, a pipe on its own with its block.
 */
function givers(state, thing) {
  const children = childMap(state);
  if (thing.at) {
    const at = placeOf(state, thing.at);
    if (!at || at.at !== 'end') return null;
    const point = meeting(state, at, children);
    return point.after.length ? { a: point.before, b: point.after[0].pipe } : null;
  }
  const found = findPipe(state, thing.pipe);
  if (!found) return null;
  const { piece, index, pipe } = found;
  const a = index ? piece.pipes[index - 1] : piece.from ? findPipe(state, piece.from.pipe).pipe : null;
  const b = piece.pipes[index + 1] ?? children.get(pipe.id)?.[0].pipes[0] ?? null;
  return a || b ? { a, b } : null;
}

/** True when the corner or pipe can be slid. */
export const movable = (state, thing) => Boolean(givers(state, thing));

/** One unit of the pipe's direction, in lattice steps. */
const unitOf = (pipe) => STEPS[pipe.direction].map((v) => v * perUnit(pipe.direction));
/** How many units of the vector `v` the move comes nearest to, seen on the sheet. */
const along = ([x, y], [vx, vy]) => Math.round((x * vx * COS30 ** 2 + (y * vy) / 4) / ((vx * COS30) ** 2 + (vy / 2) ** 2));

/**
 * Slides a corner `{ at: place }` or a pipe `{ pipe: id }` by about `delta` (lattice steps, see `sheetOf().grid`) along
 * the grid. Only drawn lengths change, each staying at least 1: a move of a of the pipe before and b of the pipe after
 * makes the one longer by a and the other shorter by b, and what comes before and what follows move along. Where the two
 * run the same way, or against each other, only they change.
 * @returns {object} the given state when nothing moves
 */
export function slide(state, thing, delta) {
  if (!givers(state, thing)) return state;
  const frozen = pinned(state);
  const { a, b } = givers(frozen, thing);
  const least = (pipe) => (findPipe(frozen, pipe.id).piece.kind === 'riser' ? RISER_LEAST : 1);
  // How much a pipe may give and take, in units.
  const range = (pipe) => [Math.min(0, least(pipe) - (pipe.squares ?? 0)), MAX_SQUARES - (pipe.squares ?? 0)];
  const parallel = a && b && (a.direction === b.direction || a.direction === OPPOSITE[b.direction]);
  let grow = 0; // of the pipe before
  let shrink = 0; // of the pipe after
  let shift = 0; // of what comes before, in units of the pipe after
  if (parallel) {
    const same = a.direction === b.direction ? 1 : -1;
    const [low, high] = range(b);
    const [from, to] = range(a);
    grow = clamp(along(delta, unitOf(a)), Math.max(from, same > 0 ? -high : low), Math.min(to, same > 0 ? -low : high));
    shrink = same * grow;
  } else {
    if (a && b) {
      const [u, v] = [unitOf(a), unitOf(b)];
      const det = u[0] * v[1] - u[1] * v[0];
      grow = Math.round((delta[0] * v[1] - delta[1] * v[0]) / det);
      shrink = Math.round((u[0] * delta[1] - u[1] * delta[0]) / det);
    } else if (a) grow = along(delta, unitOf(a));
    else shrink = along(delta, unitOf(b));
    if (a) grow = clamp(grow, ...range(a));
    if (b) {
      const [low, high] = range(b);
      shrink = clamp(shrink, -high, -low);
    }
    shift = b ? shrink : 0;
  }
  if (!grow && !shrink) return state;
  let out = frozen;
  if (a && grow) out = setPipe(out, a.id, { squares: a.squares + grow });
  if (b && shrink) out = setPipe(out, b.id, { squares: b.squares - shrink });
  if (shift) {
    const root = rootOf(out, findPipe(out, b.id).piece);
    const [x, y] = out.placed.roots[root.id] ?? positionsOf(out).get(root.pipes[0].id).start;
    const [dx, dy] = unitOf(b);
    out = withRoot(out, root.id, [x + dx * shift, y + dy * shift]);
  }
  return fitted(out);
}

// ------------------------------------------------------------------ fittings

/**
 * What can be chosen for the fitting at a point, or null: at a corner the elbow of its angle or `None`; at a tee whose
 * branch isn't drawn, or a straight joint that had one, `Tee` or `None`; at a free end '', Pump, Tank or Fitting; at a free start
 * Start, Pump or Tank.
 * @returns {null|{ type: 'corner'|'tee'|'end'|'start', value: string, choices: string[] }}
 */
export function fittingAt(state, place) {
  const at = placeOf(state, place);
  if (!at || typeof at.at === 'number') return null;
  const { piece, before: up, after } = meeting(state, at);
  if (!up) return { type: 'start', value: piece.start, choices: ['Start', 'Pump', 'Tank'] };
  const tee = up.end.startsWith('Tee');
  if (!after.length && !tee) return { type: 'end', value: isItem(up.end) || up.end === 'Fitting' ? up.end : '', choices: ['', 'Pump', 'Tank', 'Fitting'] };
  if (piece.kind === 'riser' || after.length > 1 || isItem(up.end)) return null;
  const angle = after.length ? turnBetween(up.direction, after[0].pipe.direction) : 0;
  // A straight joint is a tee without its branch only where one was, or was taken away.
  if (tee || (angle === 0 && up.end === 'None')) return { type: 'tee', value: tee ? 'Tee' : 'None', choices: ['Tee', 'None'] };
  const elbow = elbowFor(angle);
  return elbow ? { type: 'corner', value: up.end === 'None' ? 'None' : elbow, choices: [elbow, 'None'] } : null;
}

/** Sets one of the choices of `fittingAt`. @returns {{ state: object, message: string|null, note?: string }} */
export function setFitting(state, place, value) {
  const fitting = fittingAt(state, place);
  if (!fitting || !fitting.choices.includes(value) || fitting.value === value) return { state, message: null };
  const at = placeOf(state, place);
  const { piece, before: up, after } = meeting(state, at);
  if (fitting.type === 'start') return setStart(state, piece.id, value);
  if (fitting.type === 'end') return setEndItem(state, piece.id, value);
  if (fitting.type === 'corner') return setEnd(state, up.id, value === 'None' ? 'None' : '');
  if (value === 'Tee') return setEnd(state, up.id, 'Tee');
  // At a free end with no tee there is nothing; elsewhere the word stays, so the tee can be chosen again.
  return setEnd(state, up.id, after.length ? 'None' : '');
}

// ------------------------------------------------------------------ removing and new

/** Removes one pipe, as `removePipe` does; with the only pipe of a piece the piece goes. */
export function deletePipe(state, pipeId) {
  const found = findPipe(state, pipeId);
  if (!found) return { state, message: null };
  return found.piece.pipes.length === 1 ? { state: removePiece(state, found.piece.id), message: null } : removePipe(state, pipeId);
}

/**
 * A route drawn from nothing: without a floor, one pipe to the east of unknown length, below what is drawn.
 * @returns {{ state: object, message: null, pipe: string, piece: string }}
 */
export function newRoute(state) {
  const made = ids(state);
  const pipe = freshPipe(made.take('p'), 'E', null, NEW_SQUARES);
  const route = freshRoute(state, made.take('r'), pipe, null, '');
  const hidden = state.hidden.filter((id) => id !== 'none');
  let out = done(state, { ...state, pieces: [...state.pieces, route], hidden, nextId: made.next });
  if (out.placed) out = fitted(out);
  return { state: out, message: null, pipe: pipe.id, piece: route.id };
}

/** The piece that is meant by a piece id and a point: that one when it touches the point, else the one that leads to it. */
export function pieceAt(state, pieceId, place) {
  const at = placeOf(state, place);
  if (!at) return null;
  if (typeof at.at === 'number') return findPipe(state, at.pipe).piece.id;
  const { piece, after } = meeting(state, at);
  return pieceOf(state, pieceId) && [piece, ...after.map((a) => a.piece)].some((p) => p.id === pieceId) ? pieceId : piece.id;
}
