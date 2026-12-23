// The other edits: floors, settings, routes and pipes (docs/ISOMETRIC.md section 2). Pure. An action gives the new
// state; one that can refuse gives { state, message }.

import { nearestDn, DN_TYPED_MAX } from '../core/dn-sizes.js';
import {
  changeEnd, childMap, componentOf, done, endMemory, findPipe, floorGroup, forgetEnd, freeEnd, ids, keepKinds, kindsByPipe, leaveEnd,
  movePlaces, needsTee, newState, orientRisers, pieceOf, positionsOf, resetElbow, rootOf, routeName, setPiece, setPipe, sure, withPieces,
} from './model-base.js';
import {
  atEnd, atStart, fitEnd, fitStart, forEnd, forStart, otherSide, quarterTurned, setOf, tankOf, withoutEndItem, withoutStartItem,
} from './ends.js';
import { unjoin } from './model-join.js';
import { unsuffixed } from './route-names.js';
import { sizeOf } from './layout.js';
import { partRisers } from './model-hand.js';
import { DIRECTIONS, ENDS, MAX_METRES } from './pipe-list.js';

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
  const floors = [...state.floors, { id: made.take('f'), name: `Floor ${n}`, ffl: null }];
  return { ...state, floors, nextId: made.next };
}

export function renameFloor(state, id, name) {
  const typed = tidyName(name);
  if (!typed) return refuse(state, 'A floor needs a name.');
  if (typed.toLowerCase() === 'riser') return refuse(state, '\u201cRiser\u201d is what the pipes between floors are called.');
  if (/^page \d+$/i.test(typed)) return refuse(state, `\u201c${typed}\u201d is what PDF Measure writes for a page, not a floor.`);
  const other = floorNamed(state, typed);
  if (other && other.id !== id) return refuse(state, `There is already a floor called ${other.name}.`);
  return ok({ ...state, floors: state.floors.map((f) => (f.id === id ? { ...f, name: typed } : f)) });
}

/** A sheet as the page starts it: one empty floor. */
export const newSheet = () => addFloor(newState());

/**
 * The floors with those of typed levels in the order of their levels, lowest first. A floor without one stays right above
 * the floor it was above, and those below every typed one stay below.
 */
function byLevels(floors) {
  const below = [];
  const groups = []; // a floor with a level and those without that stand on it
  for (const floor of floors) {
    if (floor.ffl !== null) groups.push([floor]);
    else (groups.at(-1) ?? below).push(floor);
  }
  return [...below, ...groups.sort((a, b) => a[0].ffl - b[0].ffl).flat()];
}

/** True when the floor can go to place `toIndex` without passing a floor that its level says it may not. */
export function canMoveFloor(state, id, toIndex) {
  const from = state.floors.findIndex((f) => f.id === id);
  if (toIndex < 0 || toIndex >= state.floors.length) return false;
  const { ffl } = state.floors[from];
  const up = toIndex > from;
  const passed = up ? state.floors.slice(from + 1, toIndex + 1) : state.floors.slice(toIndex, from);
  return ffl === null || passed.every((f) => f.ffl === null || (up ? ffl >= f.ffl : ffl <= f.ffl));
}

/** Moves a floor to place `toIndex`, counted from the bottom. */
export function moveFloor(state, id, toIndex) {
  const floor = state.floors.find((f) => f.id === id);
  const rest = state.floors.filter((f) => f !== floor);
  const floors = rest.toSpliced(Math.max(0, Math.min(rest.length, toIndex)), 0, floor);
  return done(state, orientRisers({ ...state, floors }));
}

/** Sets the level of a floor in metres, or null to leave it blank. The floors then stand in the order of their levels. */
export function setFfl(state, id, ffl) {
  const floor = state.floors.find((f) => f.id === id);
  if (!floor || floor.ffl === ffl || !(ffl === null || Math.abs(ffl) <= MAX_METRES)) return state;
  const typed = state.floors.map((f) => (f === floor ? { ...f, ffl } : f));
  const floors = byLevels(typed);
  if (floors.every((f, i) => f === typed[i])) return { ...state, floors };
  return done(state, orientRisers({ ...state, floors }));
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
  const moved = withPieces(made.state, (p) => (moving.has(p.id) ? { ...p, floor: made.id } : p));
  let out = done(state, orientRisers(moved, [...moving]));
  if (out.placed) for (const piece of pieces) out = partMoved(state, out, piece.id);
  return out;
}

/**
 * Removes a floor. Its routes are left without a floor.
 * @returns {{ state: State, message: null, moved: number }} `moved` is how many routes that was
 */
export function removeFloor(state, id) {
  const routes = state.pieces.filter((p) => p.floor === id);
  // Only its own routes: others of a floor group that meets two floors keep theirs.
  const loose = withPieces(state, (p) => (p.floor === id ? { ...p, floor: null } : p));
  let out = done(state, orientRisers(loose, routes.map((p) => p.id)));
  if (out.placed) for (const piece of routes) out = partMoved(state, out, piece.id);
  const floors = out.floors.filter((f) => f.id !== id);
  return { ...ok(done(out, { ...out, floors })), moved: routes.length };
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
  const piece = pieceOf(state, pieceId);
  if (!typed || piece.kind !== 'route' || typed === piece.name) return state;
  return withPieces(state, (p) => (p === piece ? { ...unsuffixed(p), name: typed } : p));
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

const END_ITEMS = ['Pump', 'Tank', 'Fitting'];

/**
 * What is at the free far end of a route or riser: '' for nothing, 'Pump', 'Tank' or 'Fitting'. A tee there gives way,
 * which `note` says.
 */
export function setEndItem(state, pieceId, word) {
  const piece = pieceOf(state, pieceId);
  if (!freeEnd(state, piece)) return refuse(state, 'Something is joined there. Unjoin it first.');
  const last = piece.pipes.at(-1);
  const tee = last.end.startsWith('Tee');
  if (word === '' ? !tee && !END_ITEMS.includes(last.end) : !END_ITEMS.includes(word) || last.end === word) return ok(state);
  const out = setPiece(state, pieceId, { pipes: [...piece.pipes.slice(0, -1), fitEnd({ ...forgetEnd(last), end: word, branch: '' })] });
  return { ...ok(out), ...(tee && { note: 'The tee at that end is replaced.' }) };
}

/**
 * What each end of a piece has: `item` is the pump, tank or fitting there ('' for none), `joined` names what it is joined
 * to there, or is null.
 * @returns {{ start: { item: string, joined: null|{ names: string[] } }, end: { item: string, joined: null|{ names: string[] } } }}
 */
export function endsOf(state, pieceId) {
  const piece = pieceOf(state, pieceId);
  const nameOf = (p) => (p.kind === 'riser' ? 'Riser' : p.name);
  const after = childMap(state).get(piece.pipes.at(-1).id);
  const { end } = piece.pipes.at(-1);
  return {
    start: {
      item: !piece.from && piece.start !== 'Start' ? piece.start : '',
      joined: piece.from ? { names: [nameOf(findPipe(state, piece.from.pipe).piece)] } : null,
    },
    end: { item: END_ITEMS.includes(end) ? end : '', joined: after ? { names: after.map(nameOf) } : null },
  };
}

export function setStart(state, pieceId, start) {
  const piece = pieceOf(state, pieceId);
  if (piece.from) return refuse(state, 'It continues from another piece, so it has no start of its own.');
  return ok(withPieces(state, (p) => {
    if (p !== piece) return p;
    const { startFitting, ...own } = p;
    return fitStart({ ...own, start });
  }));
}

/** A tank or set of pumps with the changes, as it is kept; the sizes within what can be drawn. */
const changed = {
  Tank: (was, changes) => ({ tank: tankOf({ ...was.tank, ...changes }) }),
  Pump: (was, changes) => ({ set: setOf({ pumps: 1, ...was.set, ...changes }) }),
};

/** Changes what the tank or the pumps at the 'start' or 'end' of a piece are like (ends.js). */
export function setItem(state, pieceId, end, changes) {
  const piece = pieceOf(state, pieceId);
  const at = endsOf(state, pieceId)[end];
  if (at.joined || (at.item !== 'Tank' && at.item !== 'Pump')) return state;
  const was = end === 'start' ? atStart(piece) : atEnd(piece.pipes.at(-1));
  const next = changed[at.item](was, changes);
  if (JSON.stringify(forEnd(next)) === JSON.stringify(forEnd(was))) return state;
  if (end === 'start') return withPieces(state, (p) => (p === piece ? { ...withoutStartItem(p), ...forStart(next) } : p));
  const pipes = piece.pipes.map((p) => (p === piece.pipes.at(-1) ? { ...withoutEndItem(p), ...forEnd(next) } : p));
  return setPiece(state, pieceId, { pipes });
}

const turned = (quarter) => (d) => {
  const i = DIRECTIONS.indexOf(d);
  return i >= 0 && i < 8 ? DIRECTIONS[(i + 2 * quarter + 8) % 8] : d;
};
const mirrored = (d) => {
  const i = DIRECTIONS.indexOf(d);
  return i >= 0 && i < 8 ? DIRECTIONS[(8 - i) % 8] : d;
};

/** A length set by hand, for the pipe going another way: about as long, in the units of that way. */
const redrawn = (pipe, direction) => (pipe.squares === null ? null
  : Math.max(1, Math.round((pipe.squares * sizeOf(pipe.direction)) / sizeOf(direction))));

/**
 * Gives every direction and Branch of the floor group a new one; a length set by hand stays about as long. `item` changes
 * what the tanks and pump sets on them are like to match.
 */
function redirect(state, pieceId, change, item) {
  const piece = pieceOf(state, pieceId);
  if (piece.kind !== 'route') return state;
  const group = new Set(floorGroup(state, piece).map((p) => p.id));
  const pipeOf = (pipe) => {
    const direction = change(pipe.direction);
    return { ...pipe, direction, branch: pipe.branch && change(pipe.branch), squares: redrawn(pipe, direction), ...forEnd(item(atEnd(pipe))) };
  };
  const out = withPieces(state, (p) => (group.has(p.id) ? { ...p, ...forStart(item(atStart(p))), pipes: p.pipes.map(pipeOf) } : p));
  return done(state, out);
}

/** A quarter turn of the floor group, 1 clockwise on the plan, -1 back. */
export const turn = (state, pieceId, quarter) => redirect(state, pieceId, turned(quarter), quarter % 2 ? quarterTurned : (item) => item);
/** East and west of the floor group swapped. */
export const mirror = (state, pieceId) => redirect(state, pieceId, mirrored, otherSide);

/** A copy of the one piece, not joined to anything. It counts what the piece counts. */
export function duplicate(state, pieceId) {
  const piece = pieceOf(state, pieceId);
  const made = ids(state);
  const pipes = piece.pipes.map((p) => ({ ...forgetEnd(p), id: made.take('p') }));
  const { startBefore, madeFor, ...own } = unsuffixed(piece);
  const copy = fitStart({
    ...own, id: made.take('r'), from: null, start: piece.from ? 'Start' : piece.start, pipes,
    name: piece.kind === 'route' ? `${piece.name} copy` : '',
  });
  const counted = kindsByPipe(state);
  const out = { ...state, pieces: [...state.pieces, copy], nextId: made.next };
  return done(state, keepKinds(out, new Map(piece.pipes.map((p, i) => [pipes[i].id, counted.get(p.id)]))));
}

/**
 * A piece that nothing holds any more: a root, with the pump or tank it had before it was joined. `pipe` is the one it
 * left, which took over what they are like.
 */
function freed({ startBefore, ...piece }, pipe) {
  const taken = startBefore && pipe?.end === startBefore ? forStart(atEnd(pipe)) : {};
  return { ...piece, from: null, start: startBefore ?? 'Start', ...taken };
}

/** Removes a piece, first taking it off what it is joined to; what left it becomes free. */
export function removePiece(before, pieceId) {
  const state = pieceOf(before, pieceId).from ? unjoin(before, pieceId).state : before;
  const piece = pieceOf(state, pieceId);
  const mine = new Set(piece.pipes.map((p) => p.id));
  const loose = state.pieces.filter((p) => p.from && mine.has(p.from.pipe));
  let out = { ...state, pieces: state.pieces.filter((p) => p !== piece).map((p) => (loose.includes(p) ? freed(p, piece.pipes.find((x) => x.id === p.from.pipe)) : p)) };
  return done(before, orientRisers(out, loose.map((p) => p.id)));
}

/** Removes several pieces, as one change. */
export const removePieces = (state, ids) => ids.reduce((s, id) => (pieceOf(s, id) ? removePiece(s, id) : s), state);

/** A riser, up and of unknown length, on the free end of a route. */
export function addRiser(state, pieceId) {
  const piece = pieceOf(state, pieceId);
  if (piece.kind !== 'route') return refuse(state, 'It is a riser already.');
  if (!freeEnd(state, piece)) return refuse(state, 'Its far end is joined already.');
  const last = piece.pipes.at(-1);
  // An elbow or fitting there gives way to the riser, and comes back with its removal.
  let out = ['Elbow 90', 'Elbow 45', 'None', 'Fitting'].includes(last.end) ? changeEnd(state, last.id, '') : state;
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
  const { pipe } = findPipe(state, pipeId);
  if (!DIRECTIONS.includes(direction) || pipe.direction === direction) return ok(state);
  const how = { direction, squares: redrawn(pipe, direction) };
  const out = resetElbow(resetElbow(setPipe(state, pipeId, how), pipeId), pipeBefore(state, pipeId));
  return ok(done(state, out));
}

/** Metres, from 0 to MAX_METRES, or null for blank. */
export function setLength(state, pipeId, length) {
  if (!(length === null || (length >= 0 && length <= MAX_METRES))) return state;
  const found = findPipe(state, pipeId);
  if (!found?.pipe.guess) return setPipe(state, pipeId, { length });
  return length === null ? state : setShare(state, found, length);
}

/** One share of a typed riser length is typed: the others get what is left of it. */
function setShare(state, { piece, pipe }, length) {
  const others = piece.pipes.filter((p) => p !== pipe && p.guess === pipe.guess);
  const whole = others.reduce((sum, p) => sum + p.length, 0);
  const left = Math.round((whole + pipe.length - length) * 100) / 100;
  // Shares still side by side stay shares of what is left; a single one is simply what is left.
  const side = others.length > 1 && piece.pipes.indexOf(others.at(-1)) - piece.pipes.indexOf(others[0]) === others.length - 1;
  const rest = (p) => {
    if (left > 0 && others.length === 1) return { ...sure(p), length: left };
    if (left > 0 && side) return { ...p, length: Math.round((left * (whole ? p.length / whole : 1 / others.length)) * 100) / 100 };
    return { ...sure(p), length: null };
  };
  return setPiece(state, piece.id, {
    pipes: piece.pipes.map((p) => {
      if (p === pipe) return { ...sure(p), length };
      return others.includes(p) ? rest(p) : p;
    }),
  });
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
  // What the person sets stands: no join puts anything back over it.
  const { piece, pipe } = findPipe(state, pipeId);
  const out = setPiece(state, piece.id, { pipes: piece.pipes.map((p) => (p === pipe ? fitEnd({ ...forgetEnd(p), end }) : p)) });
  return ok(withPieces(out, (p) => {
    if (p.from?.pipe !== pipeId || !p.startBefore) return p;
    const { startBefore, ...rest } = p;
    return fitStart(rest);
  }));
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
    const moved = { ...fresh, end: pipe.end, branch: pipe.branch, ...endMemory(pipe), ...atEnd(pipe) };
    pipes = piece.pipes.toSpliced(index, 1, { ...withoutEndItem(forgetEnd(pipe)), end: '', branch: '' }, moved);
    pieces = pieces.map((p) => (p.from?.pipe === pipeId ? { ...p, from: { pipe: fresh.id } } : p));
  } else {
    pipes = piece.pipes.toSpliced(index, 0, fresh);
  }
  const placed = movePlaces({ ...state, pieces, nextId: made.next }, pipeId, after ? 'end' : 'start', fresh.id);
  return ok(done(state, withPipes(placed, piece, pipes)));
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
  const squares = n === null ? [null, null] : [Math.ceil(n / 2), Math.max(1, Math.floor(n / 2))];
  const id = made.take('p');
  return ok(done(state, divide({ ...state, nextId: made.next }, piece, index, id, half, squares)));
}

/** The pipe in two with nothing counted between: the first part is new, `length` metres long; the second keeps the id. */
function divide(state, piece, index, id, length, squares) {
  const pipe = piece.pipes[index];
  const first = { ...withoutEndItem(forgetEnd(pipe)), id, length, end: '', branch: '', squares: squares[0] };
  const second = { ...pipe, length: length === null ? null : Math.round((pipe.length - length) * 1e6) / 1e6, squares: squares[1] };
  return withPipes(movePlaces(state, pipe.id, 'start', id), piece, piece.pipes.toSpliced(index, 1, first, second));
}

/** The route in two after this pipe; the second still goes on from the first. */
export function cut(state, pipeId) {
  if (isRiserPipe(state, pipeId)) return refuse(state, RISER_ONLY);
  const { piece, index } = findPipe(state, pipeId);
  if (index === piece.pipes.length - 1) return refuse(state, 'There is nothing after this pipe to cut off.');
  const made = ids(state);
  const { startBefore, startFitting, ...own } = withoutStartItem(unsuffixed(piece));
  const rest = {
    ...own, id: made.take('r'), name: routeName(state.pieces), start: 'Start', from: { pipe: pipeId }, pipes: piece.pipes.slice(index + 1),
  };
  const head = { ...piece, pipes: piece.pipes.slice(0, index + 1) };
  const pieces = state.pieces.map((p) => (p === piece ? head : p));
  // Listed before whatever else leaves that point, so it is what goes on.
  const other = pieces.findIndex((p) => p.from?.pipe === pipeId);
  const at = other >= 0 ? other : pieces.indexOf(head) + 1;
  const hidden = state.hidden.includes(piece.id) ? [...state.hidden, rest.id] : state.hidden;
  return ok(done(state, { ...state, pieces: pieces.toSpliced(at, 0, rest), hidden, nextId: made.next }));
}

/**
 * Cuts a route in two at a point: `at` from 0 to 1 along the pipe, or 'end'. Both parts stay joined, so the drawing stays
 * as it is. Along a pipe, the pipe is divided by position, to a centimetre.
 * @returns {{ state: State, message: string|null, route: string|null }} `route` is the second part
 */
export function splitRoute(state, pipeId, at) {
  const no = (message) => ({ state, message, route: null });
  const { piece, index, pipe } = findPipe(state, pipeId);
  if (piece.kind === 'riser') return no('A riser can\u2019t be split.');
  let t = at === 'end' ? 1 : at;
  let length = null;
  if (pipe.length !== null) {
    length = Math.round(pipe.length * t * 100) / 100;
    if (length <= 0) t = 0;
    else if (length >= pipe.length) t = 1;
  }
  if ((t <= 0 && index === 0) || (t >= 1 && index === piece.pipes.length - 1)) return no('There is nothing on one side of that point.');
  let out = state;
  let last = t <= 0 ? piece.pipes[index - 1].id : pipeId;
  if (t > 0 && t < 1) {
    const made = ids(state);
    last = made.take('p');
    const n = pipe.squares;
    const first = n === null ? null : Math.max(1, Math.min(n - 1, Math.round(n * t)));
    out = divide({ ...state, nextId: made.next }, piece, index, last, length, [first, n === null ? null : Math.max(1, n - first)]);
  }
  const parted = cut(out, last).state;
  const route = parted.pieces.find((p) => p.from?.pipe === last && !out.pieces.some((old) => old.id === p.id));
  return { state: parted, message: null, route: route.id };
}

const isItem = (word) => word === 'Pump' || word === 'Tank';

/**
 * Removes a pipe of a route: what follows closes up, and what left its end leaves the end before it, or becomes free.
 * A pump or tank at the removed end moves back with it, where there is room for it.
 * @returns {{ state: State, message: string|null, note?: string }}
 */
export function removePipe(state, pipeId) {
  if (isRiserPipe(state, pipeId)) return refuse(state, 'Remove the whole riser instead.');
  const { piece, index, pipe } = findPipe(state, pipeId);
  if (piece.pipes.length === 1) return refuse(state, 'It is the only pipe. Remove the route instead.');
  const last = index === piece.pipes.length - 1;
  const before = pipeBefore(state, pipeId);
  const leaving = childMap(state).get(pipeId) ?? [];
  const moved = leaving.map((p) => (before ? { ...p, from: { pipe: before }, start: 'Start' } : freed(p, pipe)));
  const rest = state.pieces.filter((p) => !leaving.includes(p));
  // Pieces that went on from the removed last pipe are listed first, so they still are what goes on.
  const pieces = last ? [...moved, ...rest] : [...rest, ...moved];
  let out = withPipes({ ...state, pieces }, piece, piece.pipes.filter((p) => p !== pipe));
  const item = isItem(pipe.end) ? pipe.end : null;
  let lost = null;
  if (index) {
    const previous = piece.pipes[index - 1];
    const tee = needsTee(out, before);
    if (tee && isItem(previous.end)) {
      return refuse(state, `There is a ${previous.end.toLowerCase()} at the end of the pipe before. Set that End to automatic first.`);
    }
    let takes;
    if (item) {
      takes = !isItem(previous.end) && !previous.end.startsWith('Tee') && !tee;
      if (!takes) lost = isItem(previous.end) ? previous.end : 'tee';
    } else if (pipe.end.startsWith('Tee')) takes = !isItem(previous.end);
    else takes = pipe.end === 'Fitting' && last && !leaving.length && !previous.end.startsWith('Tee') && !isItem(previous.end);
    if (takes) {
      const taker = findPipe(out, before);
      const given = { ...withoutEndItem(forgetEnd(taker.pipe)), end: pipe.end, branch: pipe.branch, ...endMemory(pipe), ...atEnd(pipe) };
      out = withPipes(out, taker.piece, taker.piece.pipes.map((p) => (p === taker.pipe ? given : p)));
    } else out = resetElbow(out, before);
  } else {
    if (before) out = resetElbow(out, before);
    if (item && !piece.from && piece.start === 'Start') out = setPiece(out, piece.id, { start: item, ...forStart(atEnd(pipe)) });
    else if (item) lost = piece.from ? 'joint' : piece.start;
  }
  const why = lost === 'tee' ? 'a tee is there now' : lost === 'joint' ? 'the route starts at a joint' : lost && `there is a ${lost.toLowerCase()} here`;
  const note = why ? { note: `The ${item.toLowerCase()} at the end of the removed pipe goes with it: ${why}.` } : {};
  return { ...ok(done(state, out)), ...note };
}
