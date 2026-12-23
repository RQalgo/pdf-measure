// The other edits: floors, settings, routes and pipes (docs/ISOMETRIC.md section 2). Pure. An action gives the new
// state; one that can refuse gives { state, message }.

import { nearestDn, DN_TYPED_MAX } from '../core/dn-sizes.js';
import {
  childMap, componentOf, done, dropTee, findPipe, floorGroup, freeEnd, ids, keepKinds, kindsByPipe, needsTee, orientRisers, pieceOf,
  positionsOf, resetElbow, rootOf, routeName, setPiece, setPipe, withPieces,
} from './model-base.js';
import { sizeOf } from './layout.js';
import { partRisers } from './model-hand.js';
import { DIRECTIONS, ENDS } from './pipe-list.js';

const refuse = (state, message) => ({ state, message });
const ok = (state) => ({ state, message: null });
/** A name in one line. */
const tidyName = (name) => String(name).replace(/[\s\u0000-\u001f]+/g, ' ').trim();

// ------------------------------------------------------------------ floors

const floorNamed = (state, name) => state.floors.find((f) => f.name.toLowerCase() === name.toLowerCase());

/** A new floor on top, named "Floor n". */
export function addFloor(state) {
  let n = state.floors.length + 1;
  while (floorNamed(state, `Floor ${n}`)) n += 1;
  const made = ids(state);
  const floors = [...state.floors, { id: made.take('f'), name: `Floor ${n}` }];
  return { ...state, floors, nextId: made.next };
}

export function renameFloor(state, id, name) {
  const typed = tidyName(name);
  if (!typed) return refuse(state, 'A floor needs a name.');
  if (typed.toLowerCase() === 'riser') return refuse(state, '\u201cRiser\u201d is what the pipes between floors are called.');
  const other = floorNamed(state, typed);
  if (other && other.id !== id) return refuse(state, `There is already a floor called ${other.name}.`);
  return ok({ ...state, floors: state.floors.map((f) => (f.id === id ? { ...f, name: typed } : f)) });
}

/** Moves a floor to place `toIndex`, counted from the bottom. */
export function moveFloor(state, id, toIndex) {
  const floor = state.floors.find((f) => f.id === id);
  const rest = state.floors.filter((f) => f !== floor);
  const floors = rest.toSpliced(Math.max(0, Math.min(rest.length, toIndex)), 0, floor);
  return done(state, orientRisers({ ...state, floors }));
}

export function removeFloor(state, id) {
  if (state.pieces.some((p) => p.floor === id)) return refuse(state, 'There are routes on this floor. Move them first.');
  return ok({ ...state, floors: state.floors.filter((f) => f.id !== id) });
}

/** The floor meant by an id, null or `{ new: name }`, with the state that has it. */
function floorFor(state, floor) {
  if (floor === null || typeof floor === 'string') return { state, id: floor };
  const typed = tidyName(floor.new ?? '');
  const found = typed && floorNamed(state, typed);
  if (found) return { state, id: found.id };
  let out = addFloor(state);
  const { id } = out.floors.at(-1);
  if (typed) out = renameFloor(out, id, typed).state;
  return { state: out, id };
}

/** The riser pipes with one end on the group and one off it. */
function risersOf(state, group) {
  const points = new Set(group.flatMap((p) => [p.from?.pipe, ...p.pipes.map((pipe) => pipe.id)]).filter(Boolean));
  return componentOf(state, group[0]).filter((p) => p.kind === 'riser').flatMap((riser) => riser.pipes.filter((pipe, i) => {
    const start = i ? riser.pipes[i - 1].id : riser.from?.pipe;
    return points.has(start) !== points.has(pipe.id);
  }).map((pipe) => pipe.id));
}

/**
 * In a hand-placed drawing, a floor group whose risers turned over goes to the other side of what they join: it is drawn
 * with risers long enough for the floors not to overlap, and nothing else moves.
 */
function partMoved(before, after, pieceId) {
  const group = floorGroup(after, pieceOf(after, pieceId));
  const risers = risersOf(after, group);
  const flipped = risers.filter((id) => findPipe(before, id).pipe.direction !== findPipe(after, id).pipe.direction);
  if (!flipped.length) return after;
  const side = new Set(group.map((p) => p.id));
  const root = rootOf(after, group[0]).id;
  const shift = (state, [dx, dy]) => {
    const [x, y] = state.placed.roots[root];
    return { ...state, placed: { ...state.placed, roots: { ...state.placed.roots, [root]: [x + dx, y + dy] } } };
  };
  let out = after;
  if (!side.has(root)) return partRisers(out, side, risers).state;
  // The group holds the start of the drawing, so the far end of a riser is what has to stay.
  const far = flipped.find((id) => !side.has(findPipe(out, id).piece.from?.pipe));
  const [was, is] = [positionsOf(before).get(far).end, positionsOf(out).get(far).end];
  out = shift(out, [was[0] - is[0], was[1] - is[1]]);
  const parted = partRisers(out, side, risers);
  return shift(parted.state, [0, -2 * parted.up]);
}

function toFloor(state, pieces, floor) {
  if (!pieces.length) return state;
  const made = floorFor(state, floor);
  const moving = new Set(pieces.flatMap((p) => floorGroup(state, p)).map((p) => p.id));
  let out = done(state, orientRisers(withPieces(made.state, (p) => (moving.has(p.id) ? { ...p, floor: made.id } : p))));
  if (out.placed) for (const piece of pieces) out = partMoved(state, out, piece.id);
  return out;
}

/** Puts a route, with its whole floor group, on a floor: an id, null for none, or `{ new: name }`. */
export function setFloor(state, pieceId, floor) {
  const piece = pieceOf(state, pieceId);
  return piece.kind === 'route' ? toFloor(state, [piece], floor) : state;
}

/** The same for all routes of one source that have no floor yet. */
export function setSourceFloor(state, source, floor) {
  return toFloor(state, state.pieces.filter((p) => p.kind === 'route' && p.source === source && !p.floor), floor);
}

// ------------------------------------------------------------------ settings and routes

/** Changes some of the settings, the title and footer among them. */
export function setSettings(state, changes) {
  const settings = { ...state.settings };
  for (const key of Object.keys(settings)) if (key in changes) settings[key] = changes[key];
  return { ...state, settings };
}

export function renameRoute(state, pieceId, name) {
  const typed = tidyName(name);
  return typed && pieceOf(state, pieceId).kind === 'route' ? setPiece(state, pieceId, { name: typed }) : state;
}

/** A DN as the model takes it: a standard size, null for blank, undefined for what is no size. */
function sizeFrom(dn) {
  if (dn === null) return null;
  return dn > DN_TYPED_MAX && dn <= 2400 ? dn : nearestDn(dn) ?? undefined;
}

export function setRouteDn(state, pieceId, dn) {
  const size = sizeFrom(dn);
  if (size === undefined) return state;
  const piece = pieceOf(state, pieceId);
  return setPiece(state, pieceId, { pipes: piece.pipes.map((p) => ({ ...p, dn: size })) });
}

export function setStart(state, pieceId, start) {
  const piece = pieceOf(state, pieceId);
  if (piece.from) return refuse(state, 'It continues from another piece, so it has no start of its own.');
  return ok(setPiece(state, pieceId, { start }));
}

const turned = (quarter) => (d) => {
  const i = DIRECTIONS.indexOf(d);
  return i >= 0 && i < 8 ? DIRECTIONS[(i + 2 * quarter + 8) % 8] : d;
};
const mirrored = (d) => {
  const i = DIRECTIONS.indexOf(d);
  return i >= 0 && i < 8 ? DIRECTIONS[(8 - i) % 8] : d;
};

/** Gives every direction and Branch of the floor group a new one; a length set by hand stays about as long. */
function redirect(state, pieceId, change) {
  const piece = pieceOf(state, pieceId);
  if (piece.kind !== 'route') return state;
  const group = new Set(floorGroup(state, piece).map((p) => p.id));
  const pipeOf = (pipe) => {
    const direction = change(pipe.direction);
    const squares = pipe.squares === null ? null : Math.max(1, Math.round((pipe.squares * sizeOf(pipe.direction)) / sizeOf(direction)));
    return { ...pipe, direction, branch: pipe.branch && change(pipe.branch), squares };
  };
  const out = withPieces(state, (p) => (group.has(p.id) ? { ...p, pipes: p.pipes.map(pipeOf) } : p));
  return done(state, out);
}

/** A quarter turn of the floor group, 1 clockwise on the plan, -1 back. */
export const turn = (state, pieceId, quarter) => redirect(state, pieceId, turned(quarter));
/** East and west of the floor group swapped. */
export const mirror = (state, pieceId) => redirect(state, pieceId, mirrored);

/** A copy of the one piece, not joined to anything. It counts what the piece counts. */
export function duplicate(state, pieceId) {
  const piece = pieceOf(state, pieceId);
  const made = ids(state);
  const pipes = piece.pipes.map((p) => ({ ...p, id: made.take('p'), madeByJoin: false }));
  const copy = {
    ...piece, id: made.take('r'), from: null, start: piece.from ? 'Start' : piece.start, pipes,
    name: piece.kind === 'route' ? `${piece.name} copy` : '',
  };
  const counted = kindsByPipe(state);
  const out = { ...state, pieces: [...state.pieces, copy], nextId: made.next };
  return done(state, keepKinds(out, new Map(piece.pipes.map((p, i) => [pipes[i].id, counted.get(p.id)]))));
}

/** Removes a piece; what left it becomes free. */
export function removePiece(state, pieceId) {
  const piece = pieceOf(state, pieceId);
  const mine = new Set(piece.pipes.map((p) => p.id));
  const pieces = state.pieces.filter((p) => p !== piece)
    .map((p) => (p.from && mine.has(p.from.pipe) ? { ...p, from: null, start: 'Start' } : p));
  let out = { ...state, pieces };
  if (piece.from) {
    out = dropTee(out, piece.from.pipe);
    if (!needsTee(out, piece.from.pipe)) out = resetElbow(out, piece.from.pipe);
  }
  return done(state, orientRisers(out));
}

/** A riser, up and of unknown length, on the free end of a route. */
export function addRiser(state, pieceId) {
  const piece = pieceOf(state, pieceId);
  if (piece.kind !== 'route') return refuse(state, 'It is a riser already.');
  if (!freeEnd(state, piece)) return refuse(state, 'Its far end is joined already.');
  const last = piece.pipes.at(-1);
  let out = resetElbow(state, last.id);
  if (last.end === 'Fitting') out = setPipe(out, last.id, { end: '' });
  const made = ids(out);
  const pipe = { id: made.take('p'), direction: 'Up', length: null, dn: last.dn, end: '', branch: '', squares: null };
  const riser = { id: made.take('r'), kind: 'riser', name: '', floor: null, source: piece.source, start: 'Start', from: { pipe: last.id }, pipes: [pipe] };
  return ok(done(state, { ...out, pieces: [...out.pieces, riser], nextId: made.next }));
}

// ------------------------------------------------------------------ pipes

const isRiserPipe = (state, pipeId) => findPipe(state, pipeId).piece.kind === 'riser';
const RISER_ONLY = 'A riser goes up or down, as the floors are; only its length and size can be set.';

/** The pipe that ends where this one starts. */
function pipeBefore(state, pipeId) {
  const { piece, index } = findPipe(state, pipeId);
  return index ? piece.pipes[index - 1].id : piece.from?.pipe ?? null;
}

export function setDirection(state, pipeId, direction) {
  if (isRiserPipe(state, pipeId)) return refuse(state, RISER_ONLY);
  if (!DIRECTIONS.includes(direction) || findPipe(state, pipeId).pipe.direction === direction) return ok(state);
  const out = resetElbow(resetElbow(setPipe(state, pipeId, { direction }), pipeId), pipeBefore(state, pipeId));
  return ok(done(state, out));
}

/** Metres, 0 or more, or null for blank. */
export function setLength(state, pipeId, length) {
  return length === null || (Number.isFinite(length) && length >= 0) ? setPipe(state, pipeId, { length }) : state;
}

export function setDn(state, pipeId, dn) {
  const size = sizeFrom(dn);
  return size === undefined ? state : setPipe(state, pipeId, { dn: size });
}

/** An End word, or '' for automatic. */
export function setEnd(state, pipeId, end) {
  if (isRiserPipe(state, pipeId)) return refuse(state, RISER_ONLY);
  if (end !== '' && !ENDS.includes(end)) return ok(state);
  if (!end.startsWith('Tee') && needsTee(state, pipeId)) return refuse(state, 'Something leaves this tee. Unjoin it first.');
  return ok(setPipe(state, pipeId, { end, madeByJoin: false }));
}

export function setBranch(state, pipeId, branch) {
  if (isRiserPipe(state, pipeId)) return refuse(state, RISER_ONLY);
  return ok(branch === '' || DIRECTIONS.includes(branch) ? setPipe(state, pipeId, { branch }) : state);
}

/** The state with the pipes of one piece replaced. */
const withPipes = (state, piece, pipes) => setPiece(state, piece.id, { pipes });

/** A new pipe before or after: same direction and size, no length yet. */
function insert(state, pipeId, after) {
  if (isRiserPipe(state, pipeId)) return refuse(state, RISER_ONLY);
  const { piece, index, pipe } = findPipe(state, pipeId);
  const made = ids(state);
  const fresh = { id: made.take('p'), direction: pipe.direction, length: null, dn: pipe.dn, end: '', branch: '', squares: null };
  let pipes;
  let { pieces } = state;
  if (after) {
    // What was at the end of the pipe (a symbol, a tee and what leaves it) stays at the end of the stretch.
    const moved = { ...fresh, end: pipe.end, branch: pipe.branch, madeByJoin: pipe.madeByJoin };
    pipes = piece.pipes.toSpliced(index, 1, { ...pipe, end: '', branch: '', madeByJoin: false }, moved);
    pieces = pieces.map((p) => (p.from?.pipe === pipeId ? { ...p, from: { pipe: fresh.id } } : p));
  } else {
    pipes = piece.pipes.toSpliced(index, 0, fresh);
  }
  return ok(done(state, withPipes({ ...state, pieces, nextId: made.next }, piece, pipes)));
}

export const insertBefore = (state, pipeId) => insert(state, pipeId, false);
export const insertAfter = (state, pipeId) => insert(state, pipeId, true);

/** The pipe in two halves, with nothing counted between them. */
export function split(state, pipeId) {
  if (isRiserPipe(state, pipeId)) return refuse(state, RISER_ONLY);
  const { piece, index, pipe } = findPipe(state, pipeId);
  const made = ids(state);
  const half = pipe.length === null ? null : Math.round(pipe.length * 50) / 100;
  const n = pipe.squares;
  const first = {
    ...pipe, id: made.take('p'), length: half, end: '', branch: '', madeByJoin: false, squares: n === null ? null : Math.ceil(n / 2),
  };
  const second = {
    ...pipe, length: half === null ? null : Math.round((pipe.length - half) * 1e6) / 1e6, squares: n === null ? null : Math.max(1, Math.floor(n / 2)),
  };
  return ok(done(state, withPipes({ ...state, nextId: made.next }, piece, piece.pipes.toSpliced(index, 1, first, second))));
}

/** The route in two after this pipe; the second still goes on from the first. */
export function cut(state, pipeId) {
  if (isRiserPipe(state, pipeId)) return refuse(state, RISER_ONLY);
  const { piece, index } = findPipe(state, pipeId);
  if (index === piece.pipes.length - 1) return refuse(state, 'There is nothing after this pipe to cut off.');
  const made = ids(state);
  const rest = {
    ...piece, id: made.take('r'), name: routeName(state.pieces), start: 'Start', from: { pipe: pipeId }, pipes: piece.pipes.slice(index + 1),
  };
  const head = { ...piece, pipes: piece.pipes.slice(0, index + 1) };
  const pieces = state.pieces.map((p) => (p === piece ? head : p));
  // Listed before whatever else leaves that point, so it is what goes on.
  const other = pieces.findIndex((p) => p.from?.pipe === pipeId);
  const at = other >= 0 ? other : pieces.indexOf(head) + 1;
  return ok(done(state, { ...state, pieces: pieces.toSpliced(at, 0, rest), nextId: made.next }));
}

/**
 * Removes a pipe of a route: what follows closes up, and what left its end leaves the end before it, or becomes free.
 */
export function removePipe(state, pipeId) {
  if (isRiserPipe(state, pipeId)) return refuse(state, 'Remove the whole riser instead.');
  const { piece, index, pipe } = findPipe(state, pipeId);
  if (piece.pipes.length === 1) return refuse(state, 'It is the only pipe. Remove the route instead.');
  const last = index === piece.pipes.length - 1;
  const before = pipeBefore(state, pipeId);
  const leaving = childMap(state).get(pipeId) ?? [];
  const moved = leaving.map((p) => ({ ...p, from: before ? { pipe: before } : null, start: 'Start' }));
  const rest = state.pieces.filter((p) => !leaving.includes(p));
  // Pieces that went on from the removed last pipe are listed first, so they still are what goes on.
  const pieces = last ? [...moved, ...rest] : [...rest, ...moved];
  let out = withPipes({ ...state, pieces }, piece, piece.pipes.filter((p) => p !== pipe));
  if (index) {
    const previous = piece.pipes[index - 1];
    const takes = pipe.end.startsWith('Tee') ? previous.end !== 'Pump' && previous.end !== 'Tank'
      : last && !leaving.length && !previous.end.startsWith('Tee') && ['Pump', 'Tank', 'Fitting'].includes(pipe.end);
    out = takes ? setPipe(out, before, { end: pipe.end, branch: pipe.branch, madeByJoin: pipe.madeByJoin ?? false }) : resetElbow(out, before);
  } else if (before) out = resetElbow(out, before);
  return ok(done(state, out));
}
