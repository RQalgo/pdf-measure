// The state of an Isometric gen sheet, how its pieces hang together, and the rows of the pipe list made from it
// (docs/ISOMETRIC.md section 2). Pure. A state is never changed: every action gives a new one that shares what stayed.
// model.js is the door to all of it.

import { atEnd, atStart, fitEnd } from './ends.js';
import { riserHeights } from './heights.js';
import { STEPS, layoutRows } from './layout.js';
import { OPPOSITE, endKinds } from './pipe-list.js';

/**
 * @typedef {import('./pipe-list.js').PipeRow} PipeRow
 * @typedef {{ id: string, name: string, ffl: number|null }} Floor  `ffl` is its level in metres, when typed
 * @typedef {{ id: string, direction: import('./pipe-list.js').Direction, length: number|null, dn: number|null,
 *   end: import('./pipe-list.js').End, branch: import('./pipe-list.js').Direction|'', squares: number|null,
 *   wasEnd?: import('./pipe-list.js').End, half?: boolean, over?: number, guess?: string, tank?: object, set?: object }} Pipe
 *   `tank` and `set` say what the tank or the pumps at its End are like (ends.js). `squares` is the drawn
 *   length when set by hand; `wasEnd` is the End word from before a join (or an added riser) changed it, to be put back
 *   when nothing leaves any more; `half` says that a join cut this pipe and the next one out of one, and `over` by how
 *   many squares the two are then drawn longer than the one was. `guess` marks a riser pipe whose length is a share, by
 *   where it was joined, of a typed one: the pipes of one riser with the same `guess` add up to what was typed
 * @typedef {{ id: string, kind: 'route'|'riser', name: string, floor: string|null, source: string,
 *   start: 'Start'|'Pump'|'Tank', from: null|{ pipe: string }, pipes: Pipe[], startBefore?: 'Pump'|'Tank',
 *   madeFor?: string, startFitting?: boolean, auto?: string, copy?: number, startTank?: object, startSet?: object }} Piece
 *   `startTank` and `startSet` are as a pipe's `tank` and `set`, for the start.
 *   `from` is the pipe at whose end the piece begins. `start` counts only for a piece whose `from` is null (a root).
 *   `startBefore` is what a joined piece started with before the join; `madeFor` on a riser is the route that a join
 *   made it for. `startFitting` remembers a fitting of the far end while a turn has made that end the start. `auto` is the
 *   default name ("Route 1") of a route whose name has what tells its source apart after it, and `copy` says which load of
 *   one source it is from, from the second on (route-names.js).
 * @typedef {{ title: string, footer: string, project: string, date: string, drawnBy: string, detailed: boolean, showFloor: boolean, showDn: boolean, showRisers: boolean,
 *   showFlow: boolean }} Settings
 * @typedef {{ pipe: string, at: 'start'|'end' }} Place  an end of a pipe
 * @typedef {{ square: number, origin: number[], roots: Record<string, number[]> }} Placed  see model-hand.js
 * @typedef {{ floors: Floor[], pieces: Piece[], settings: Settings, placed: Placed|null,
 *   notes: { text: string, piece: string|null }[], nextId: number, hidden: string[],
 *   path: null|{ from: Place, to: Place }, labels: Record<string, number[]> }} State  `floors` go from the bottom to the
 *   top. `hidden` are ids of floors and routes, and 'none' for the routes without a floor. `path` are the two ends of the
 *   table, when picked. `labels` are the labels that were moved by hand: by key (invariants.js), how far the middle of
 *   the label is from its point, or from the middle of its pipe, in grid squares
 */

/** @returns {State} */
export const newState = () => ({
  floors: [], pieces: [], notes: [], placed: null, nextId: 1, hidden: [], path: null, labels: {},
  settings: { title: '', footer: '', project: '', date: '', drawnBy: '', detailed: false, showFloor: true, showDn: true, showRisers: true, showFlow: true },
});

/** New ids for one action: `take('p')`, and `ids.next` for the state's `nextId`. */
export function ids(state) {
  const out = { next: state.nextId, take: (letter) => `${letter}${out.next++}` };
  return out;
}

export const pieceOf = (state, id) => state.pieces.find((p) => p.id === id);

/** Every pipe: id -> { piece, index, pipe }. */
export const pipeIndex = (state) => new Map(state.pieces.flatMap((piece) => piece.pipes.map((pipe, index) => [pipe.id, { piece, index, pipe }])));

/** Where the pipe is: its piece, its place in it and itself, or null. */
export function findPipe(state, id) {
  for (const piece of state.pieces) {
    const index = piece.pipes.findIndex((p) => p.id === id);
    if (index >= 0) return { piece, index, pipe: piece.pipes[index] };
  }
  return null;
}

/** pipe id -> the pieces that begin at its end, in the order of the list. */
export function childMap(state) {
  const out = new Map();
  for (const piece of state.pieces) {
    if (!piece.from) continue;
    if (!out.has(piece.from.pipe)) out.set(piece.from.pipe, []);
    out.get(piece.from.pipe).push(piece);
  }
  return out;
}

/** True when nothing begins at the far end of the piece. */
export const freeEnd = (state, piece) => !state.pieces.some((p) => p.from?.pipe === piece.pipes.at(-1).id);

export function rootOf(state, piece, pipes = pipeIndex(state)) {
  let at = piece;
  while (at.from) at = pipes.get(at.from.pipe).piece;
  return at;
}

/** Everything joined to the piece, itself included, in the order of the list. */
export function componentOf(state, piece) {
  const pipes = pipeIndex(state);
  const root = rootOf(state, piece, pipes);
  return state.pieces.filter((p) => rootOf(state, p, pipes) === root);
}

/**
 * The routes that are on one level with this one because they touch it: those joined to it directly, and those leaving
 * the same point of a riser. A riser alone.
 */
export function floorGroup(state, piece) {
  if (piece.kind !== 'route') return [piece];
  const now = pieceOf(state, piece.id);
  const pipes = pipeIndex(state);
  const top = (p) => {
    let at = p;
    while (at.from && pipes.get(at.from.pipe).piece.kind === 'route') at = pipes.get(at.from.pipe).piece;
    return at.from ? at.from.pipe : at.id;
  };
  const mine = top(now);
  return state.pieces.filter((p) => p.kind === 'route' && top(p) === mine);
}

export const withPieces = (state, change) => ({ ...state, pieces: state.pieces.map(change) });
export const setPiece = (state, id, how) => withPieces(state, (p) => (p.id === id ? { ...p, ...how } : p));

/** Changes one pipe; the other pieces stay the same objects. */
export const setPipe = (state, id, how) => withPieces(state, (piece) => (piece.pipes.some((p) => p.id === id)
  ? { ...piece, pipes: piece.pipes.map((p) => (p.id === id ? fitEnd({ ...p, ...how }) : p)) } : piece));

/** Pipes that a piece leaves (not just goes on from): their End has to be a tee. */
function teed(state, children) {
  const out = new Set();
  for (const piece of state.pieces) {
    piece.pipes.forEach((pipe, i) => {
      const n = children.get(pipe.id)?.length ?? 0;
      if (n > (i === piece.pipes.length - 1 ? 1 : 0)) out.add(pipe.id);
    });
  }
  return out;
}

export const needsTee = (state, pipeId) => teed(state, childMap(state)).has(pipeId);

/** Writes `Tee` on every pipe that something leaves and that has no tee yet. */
export function tidyTees(state) {
  let out = state;
  for (const id of teed(state, childMap(state))) if (!findPipe(out, id).pipe.end.startsWith('Tee')) out = setPipe(out, id, { end: 'Tee' });
  return out;
}

const ELBOW_WORDS = new Set(['Elbow 90', 'Elbow 45', 'None']);

/** An elbow word typed beside what has changed is automatic again. */
export function resetElbow(state, pipeId) {
  const found = pipeId ? findPipe(state, pipeId) : null;
  return found && ELBOW_WORDS.has(found.pipe.end) ? setPipe(state, pipeId, { end: '' }) : state;
}

/** The pipe without what a join remembered about its end. */
export const forgetEnd = ({ wasEnd, half, over, ...pipe }) => pipe;

/** What a join remembered about the end of a pipe, to be carried along with that point. */
export const endMemory = (pipe) => ({
  ...(pipe?.wasEnd !== undefined && { wasEnd: pipe.wasEnd }), ...(pipe?.half && { half: true }), ...(pipe?.over && { over: pipe.over }),
});

/** Changes the End for a join, and remembers what was there before the first one. */
export function changeEnd(state, pipeId, end) {
  const { pipe } = findPipe(state, pipeId);
  return setPipe(state, pipeId, { end, wasEnd: pipe.wasEnd ?? pipe.end });
}

/**
 * The end of a pipe after something stopped leaving it. With nothing left there, an End that a join had changed is what
 * it was before; a tee that was there on its own stays one.
 */
export function leaveEnd(state, pipeId) {
  const found = pipeId ? findPipe(state, pipeId) : null;
  if (!found || needsTee(state, pipeId)) return state;
  const { piece, pipe } = found;
  if (pipe.wasEnd === undefined) return resetElbow(state, pipeId);
  if (state.pieces.some((p) => p.from?.pipe === pipeId)) {
    // Something still goes on from here, so only the tee goes.
    return pipe.end.startsWith('Tee') && !pipe.wasEnd.startsWith('Tee') ? setPipe(state, pipeId, { end: '', branch: '' }) : state;
  }
  const back = fitEnd({ ...forgetEnd(pipe), end: pipe.wasEnd, branch: pipe.wasEnd.startsWith('Tee') ? pipe.branch : '', ...(pipe.over && { over: pipe.over }) });
  const out = setPiece(state, piece.id, { pipes: piece.pipes.map((p) => (p === pipe ? back : p)) });
  // The tee that the join wrote is gone with what made it, so the two halves are one pipe again.
  return pipe.half && pipe.end === 'Tee' ? mergeNext(out, pipeId) : out;
}

/** The pipe with its length taken as it stands, no longer as a share of another. */
export const sure = ({ guess, ...pipe }) => pipe;

/** The pipe made one with the next, which keeps its id and its end. Only where the two still read as one. */
function mergeNext(state, pipeId) {
  const { piece, index, pipe } = findPipe(state, pipeId);
  const next = piece.pipes[index + 1];
  if (!next || next.direction !== pipe.direction || next.dn !== pipe.dn || (next.length === null) !== (pipe.length === null)) return state;
  const sum = (a, b) => (a === null || b === null ? null : Math.round((a + b) * 1e6) / 1e6);
  const squares = sum(pipe.squares, next.squares);
  let one = { ...next, length: sum(pipe.length, next.length), squares: squares === null ? null : Math.max(1, squares - (pipe.over ?? 0)) };
  // The last two shares of a typed length make it whole again.
  if (one.guess && !piece.pipes.some((p) => p !== pipe && p !== next && p.guess === one.guess)) one = sure(one);
  const out = setPiece(state, piece.id, { pipes: piece.pipes.toSpliced(index, 2, one) });
  // The point between the two is gone, and the table can't begin or end there any more.
  const gone = (place) => (place.pipe === pipe.id && place.at === 'end') || (place.pipe === next.id && place.at === 'start');
  const lost = out.path && (gone(out.path.from) || gone(out.path.to));
  return movePlaces(lost ? { ...out, path: null } : out, pipe.id, 'start', next.id);
}

/**
 * The moved labels after `movePlaces`: the name of the point goes along, and with the start of a pipe the length too, which
 * the first pipe of a straight pipe holds.
 */
function moveKeys(labels, pipeId, at, newId) {
  const keys = [[`${pipeId}:${at}`, `${newId}:${at}`], ...(at === 'start' ? [[pipeId, newId]] : [])].filter(([old]) => Object.hasOwn(labels, old));
  if (!keys.length) return labels;
  const out = { ...labels };
  for (const [old, key] of keys) {
    out[key] = out[old];
    delete out[old];
  }
  return out;
}

/** After a pipe was cut, or two made one: what was at `at` of the pipe `pipeId` is now there on the pipe `newId`. */
export function movePlaces(before, pipeId, at, newId) {
  const labels = moveKeys(before.labels, pipeId, at, newId);
  const state = labels === before.labels ? before : { ...before, labels };
  if (!state.path) return state;
  const move = (place) => (place.pipe === pipeId && place.at === at ? { pipe: newId, at } : place);
  const [from, to] = [move(state.path.from), move(state.path.to)];
  return from === state.path.from && to === state.path.to ? state : { ...state, path: { from, to } };
}

/** The point a place is at, so that two places at one point are seen to be that. */
export function pointOf(state, { pipe, at }) {
  if (at === 'end') return pipe;
  const { piece, index } = findPipe(state, pipe);
  return index ? piece.pipes[index - 1].id : piece.from?.pipe ?? `start ${pipe}`;
}

/** "Route n" with the first n that no route has, with or without what tells its source apart. */
export function routeName(pieces) {
  const used = new Set(pieces.map((p) => p.auto ?? p.name));
  let n = 1;
  while (used.has(`Route ${n}`)) n += 1;
  return `Route ${n}`;
}

// ------------------------------------------------------------------ rows

/** The roots, those that start at a pump first. */
const roots = (state) => {
  const all = state.pieces.filter((p) => !p.from);
  return [...all.filter((p) => p.start === 'Pump'), ...all.filter((p) => p.start !== 'Pump')];
};

/**
 * The pipe list of a state, for the layout, the table and the Excel file: component by component; a piece, then what goes on
 * from its last pipe with a blank From (the first listed, if several leave there), then its branches in order along it.
 * @param {State} state @returns {{ rows: PipeRow[], pipeIds: string[] }} `pipeIds[i]` is the pipe of `rows[i]`
 */
export function rowsOf(state) {
  const children = childMap(state);
  const floors = new Map(state.floors.map((f) => [f.id, f.name]));
  const automatic = riserHeights(state).lengths;
  const rows = [];
  const pipeIds = [];
  const noOf = new Map();
  const todo = roots(state).reverse().map((piece) => ({ piece, from: piece.start }));
  while (todo.length) {
    const { piece, from } = todo.pop();
    const riser = piece.kind === 'riser';
    piece.pipes.forEach((pipe, i) => {
      // What the tanks and pumps at the two ends of the route are like, for the drawing and the table. A set of pumps is
      // only where the flow begins or ends, not at one that it passes.
      const start = i || piece.from ? {} : atStart(piece);
      const end = atEnd(pipe);
      if (end.set && (i < piece.pipes.length - 1 || children.has(pipe.id))) delete end.set;
      rows.push({
        ...(start.tank && { startTank: start.tank }), ...(start.set && { startSet: start.set }), ...end,
        no: rows.length + 1, floor: riser ? 'Riser' : floors.get(piece.floor) ?? '', route: riser ? '' : piece.name,
        direction: pipe.direction, length: automatic.get(pipe.id) ?? pipe.length, dn: pipe.dn, end: pipe.end, branch: pipe.branch, from: i ? '' : from,
      });
      pipeIds.push(pipe.id);
      noOf.set(pipe.id, rows.length);
    });
    const last = piece.pipes.at(-1);
    const [onward, ...rest] = children.get(last.id) ?? [];
    const branches = piece.pipes.flatMap((pipe) => (pipe === last ? rest : children.get(pipe.id) ?? [])
      .map((child) => ({ piece: child, from: noOf.get(pipe.id) })));
    todo.push(...branches.reverse());
    if (onward) todo.push({ piece: onward, from: '' });
  }
  const tees = teed(state, children);
  rows.forEach((row, i) => {
    const next = rows[i + 1]?.from === '' ? rows[i + 1].direction : null;
    if (tees.has(pipeIds[i]) && !row.end.startsWith('Tee')) row.end = 'Tee';
    // A pipe that doubles back with nothing written could not be read again.
    if (row.end === '' && next === OPPOSITE[row.direction]) row.end = 'None';
    if (!row.end.startsWith('Tee')) row.branch = '';
    else {
      const leaving = children.get(pipeIds[i]) ?? [];
      const branches = leaving.filter((child) => rows[noOf.get(child.pipes[0].id) - 1].from !== '');
      if (branches.length === 1) row.branch = branches[0].pipes[0].direction;
    }
  });
  return { rows, pipeIds };
}

/** pipe id -> what its end counts. */
export function kindsByPipe(state) {
  const { rows, pipeIds } = rowsOf(state);
  return new Map(endKinds(rows).map((kind, i) => [pipeIds[i], kind]));
}

const AUTOMATIC = { 'Elbow 90': '', 'Elbow 45': '', None: '', 'Tee (straight)': 'Tee', 'Tee (branch)': 'Tee' };
const WORD_OF = { 90: 'Elbow 90', 45: 'Elbow 45', 'tee-straight': 'Tee (straight)', 'tee-branch': 'Tee (branch)' };

/**
 * Makes the pipes of `wanted` (pipe id -> what the end is to count) count that: an End word that says what a blank would
 * say is dropped, and one is written where the pipes around would say something else.
 * @param {State} state @param {Map<string, import('./pipe-list.js').EndKind>} wanted
 */
export function keepKinds(state, wanted) {
  const plain = (s) => withPieces(s, (piece) => ({
    ...piece,
    pipes: piece.pipes.map((p) => (wanted.has(p.id) && p.end in AUTOMATIC ? { ...p, end: AUTOMATIC[p.end] } : p)),
  }));
  let out = plain(state);
  const counted = kindsByPipe(out);
  for (const [id, kind] of wanted) if (counted.get(id) !== kind) out = setPipe(out, id, { end: WORD_OF[kind] ?? 'None' });
  return out;
}

// ------------------------------------------------------------------ risers

/**
 * The floor of the point at the end of a pipe: that of a route that ends or starts there, null when no route with a floor
 * touches it.
 */
export function levelAt(state, pipeId, pipes = pipeIndex(state), children = childMap(state)) {
  const { piece } = pipes.get(pipeId);
  if (piece.kind === 'route') return piece.floor;
  return children.get(pipeId)?.find((p) => p.kind === 'route' && p.floor)?.floor ?? null;
}

/** The levels of the points of a riser, from where it starts, one more than it has pipes. */
function levelsOf(state, riser, pipes, children) {
  const points = [riser.from?.pipe, ...riser.pipes.map((p) => p.id)];
  return points.map((id) => (id ? levelAt(state, id, pipes, children) : null));
}

/**
 * For every pipe of a riser the floors it goes between: the nearest known level before it and after it; either is null
 * when not known.
 */
export function riserSpans(state, riser, pipes = pipeIndex(state), children = childMap(state)) {
  const levels = levelsOf(state, riser, pipes, children);
  return riser.pipes.map((_, i) => ({
    from: levels.slice(0, i + 1).findLast(Boolean) ?? null, to: levels.slice(i + 1).find(Boolean) ?? null,
  }));
}

/** The first and the last floor a riser is known to touch, as ids; either is null when not known. */
export function riserFloors(state, riser, pipes = pipeIndex(state), children = childMap(state)) {
  const levels = levelsOf(state, riser, pipes, children);
  const known = levels.filter(Boolean);
  return { from: levels[0] ?? (known.length > 1 ? known[0] : null), to: levels.slice(1).findLast(Boolean) ?? null };
}

/**
 * A floor that a riser would have to go past: at a point partway up (the end of its pipe `i`) a route's floor that isn't
 * between the known levels before and after. `{ past, to }` are the floor gone past and that floor, or null.
 */
export function overshoot(floors, riser, spans, i, level) {
  const at = (id) => floors.findIndex((f) => f.id === id);
  const { from } = spans[i];
  const to = spans[i + 1]?.to ?? null;
  const up = riser.pipes[i].direction === 'Up';
  if (from && to) {
    // Which way the riser goes from `from` to `to`; where they are one floor, any other is beside it.
    const way = Math.sign(at(to) - at(from));
    if ((at(level) - at(from)) * way <= 0) return { past: from, to: level };
    return (at(to) - at(level)) * way <= 0 ? { past: to, to: level } : null;
  }
  if (from) return (at(level) - at(from)) * (up ? 1 : -1) > 0 ? null : { past: from, to: level };
  if (to) return (at(to) - at(level)) * (up ? 1 : -1) > 0 ? null : { past: to, to: level };
  return null;
}

/** The direction a riser has to have between these floors, or null when the floors don't say. */
export function upOrDown(floors, from, to) {
  if (!from || !to || from === to) return null;
  const at = (id) => floors.findIndex((f) => f.id === id);
  return at(to) > at(from) ? 'Up' : 'Down';
}

/**
 * A riser between two different floors points the way the order of the floors says, all its pipes with it. Where the order
 * would make some go up and some down, it keeps the direction it has and the checks say what is wrong: a riser is never
 * made to double back. With `changed`, only in the parts that hold those pieces.
 * @param {State} state @param {string[]} [changed] ids of pieces
 */
export function orientRisers(state, changed) {
  const pipes = pipeIndex(state);
  const children = childMap(state);
  const parts = changed && new Set(changed.map((id) => pieceOf(state, id)).filter(Boolean).map((p) => rootOf(state, p, pipes)));
  return withPieces(state, (piece) => {
    if (piece.kind !== 'riser' || (parts && !parts.has(rootOf(state, piece, pipes)))) return piece;
    const ways = new Set(riserSpans(state, piece, pipes, children).map((s) => upOrDown(state.floors, s.from, s.to)).filter(Boolean));
    const [direction] = ways;
    if (ways.size !== 1 || piece.pipes.every((p) => p.direction === direction)) return piece;
    return { ...piece, pipes: piece.pipes.map((p) => ({ ...p, direction })) };
  });
}

// ------------------------------------------------------------------ where things are

/** What the drawing needs besides the rows: the lengths set by hand, and where each component starts if it was placed. */
export function drawingOf(state) {
  const { rows, pipeIds } = rowsOf(state);
  const pipes = pipeIndex(state);
  const squares = pipeIds.map((id) => pipes.get(id).pipe.squares);
  let roots = null;
  if (state.placed) {
    roots = new Map(state.pieces.filter((p) => !p.from && state.placed.roots[p.id])
      .map((p) => [pipeIds.indexOf(p.pipes[0].id), state.placed.roots[p.id]]));
  }
  return { rows, pipeIds, squares, roots };
}

/** pipe id -> its two lattice points and the grid steps it is drawn with. */
export function positionsOf(state) {
  const { rows, pipeIds, squares, roots } = drawingOf(state);
  const { at, steps } = layoutRows(rows, { squares, roots });
  return new Map(pipeIds.map((id, i) => [id, { ...at[i], steps: steps[i] }]));
}

export const stepOf = (direction) => STEPS[direction];

/**
 * After a change to a hand-placed drawing: every component that is new, or that was turned round, starts where its first
 * pipe was drawn (or, for pipes that are new, where it is drawn now), and that place is kept, so nothing else moves.
 * @param {State} before @param {State} after @param {Set<string>} [turned] ids of pieces that were reversed
 */
export function settle(before, after, turned = new Set()) {
  if (!after.placed) return after;
  let was = null;
  let now = null;
  const roots = {};
  for (const piece of after.pieces) {
    if (piece.from) continue;
    const kept = after.placed.roots[piece.id];
    if (kept && !turned.has(piece.id) && pieceOf(before, piece.id)?.from === null) roots[piece.id] = kept;
    else {
      was ??= positionsOf(before);
      const at = was.get(piece.pipes[0].id);
      if (at) roots[piece.id] = turned.has(piece.id) ? at.end : at.start;
      else {
        now ??= positionsOf(after);
        roots[piece.id] = now.get(piece.pipes[0].id).start;
      }
    }
  }
  return { ...after, placed: { ...after.placed, roots } };
}

/** Without the hidden ids, moved labels and ends of the table that name what is gone. */
function pruned(state) {
  const there = new Set(['none', ...state.floors.map((f) => f.id), ...state.pieces.map((p) => p.id)]);
  const hidden = state.hidden.every((id) => there.has(id)) ? state.hidden : state.hidden.filter((id) => there.has(id));
  let { path } = state;
  if (path) {
    const pipes = pipeIndex(state);
    const kept = pipes.has(path.from.pipe) && pipes.has(path.to.pipe) && pointOf(state, path.from) !== pointOf(state, path.to);
    if (!kept) path = null;
  }
  const keys = Object.keys(state.labels);
  const pipes = keys.length ? pipeIndex(state) : null;
  const left = keys.filter((key) => pipes.has(key.split(':')[0]));
  const labels = left.length === keys.length ? state.labels : Object.fromEntries(left.map((key) => [key, state.labels[key]]));
  return { ...state, hidden, path, labels };
}

/**
 * The end of every action that changes what hangs on what: tees written, what names something gone dropped, roots
 * placed.
 */
export function done(before, after, turned) {
  const there = new Set(after.pieces.map((p) => p.id));
  const notes = after.notes.filter((n) => n.piece === null || there.has(n.piece));
  return settle(before, tidyTees(pruned({ ...after, notes })), turned);
}
