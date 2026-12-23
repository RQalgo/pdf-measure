// The state of an Isometric gen sheet, how its pieces hang together, and the rows of the pipe list made from it
// (docs/ISOMETRIC.md section 2). Pure. A state is never changed: every action gives a new one that shares what stayed.
// model.js is the door to all of it.

import { STEPS, layoutRows } from './layout.js';
import { OPPOSITE, endKinds } from './pipe-list.js';

/**
 * @typedef {import('./pipe-list.js').PipeRow} PipeRow
 * @typedef {{ id: string, name: string }} Floor
 * @typedef {{ id: string, direction: import('./pipe-list.js').Direction, length: number|null, dn: number|null,
 *   end: import('./pipe-list.js').End, branch: import('./pipe-list.js').Direction|'', squares: number|null,
 *   madeByJoin?: boolean }} Pipe  `squares` is the drawn length when set by hand; `madeByJoin` marks a tee that a join made
 * @typedef {{ id: string, kind: 'route'|'riser', name: string, floor: string|null, source: string,
 *   start: 'Start'|'Pump'|'Tank', from: null|{ pipe: string }, pipes: Pipe[] }} Piece
 *   `from` is the pipe at whose end the piece begins. `start` counts only for a piece whose `from` is null (a root).
 * @typedef {{ title: string, footer: string, detailed: boolean, showFloor: boolean, showDn: boolean, showRisers: boolean }} Settings
 * @typedef {{ square: number, origin: number[], roots: Record<string, number[]> }} Placed  see model-hand.js
 * @typedef {{ floors: Floor[], pieces: Piece[], settings: Settings, placed: Placed|null,
 *   notes: { text: string, piece: string|null }[], nextId: number }} State  `floors` go from the bottom to the top
 */

/** @returns {State} */
export const newState = () => ({
  floors: [], pieces: [], notes: [], placed: null, nextId: 1,
  settings: { title: '', footer: '', detailed: false, showFloor: true, showDn: true, showRisers: true },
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

/** The routes joined to this one directly, without a riser between them; a riser alone. */
export function floorGroup(state, piece) {
  if (piece.kind !== 'route') return [piece];
  const now = pieceOf(state, piece.id);
  const pipes = pipeIndex(state);
  const top = (p) => {
    let at = p;
    while (at.from && pipes.get(at.from.pipe).piece.kind === 'route') at = pipes.get(at.from.pipe).piece;
    return at;
  };
  const mine = top(now);
  return state.pieces.filter((p) => p.kind === 'route' && top(p) === mine);
}

export const withPieces = (state, change) => ({ ...state, pieces: state.pieces.map(change) });
export const setPiece = (state, id, how) => withPieces(state, (p) => (p.id === id ? { ...p, ...how } : p));

/** Changes one pipe; the other pieces stay the same objects. */
export const setPipe = (state, id, how) => withPieces(state, (piece) => (piece.pipes.some((p) => p.id === id)
  ? { ...piece, pipes: piece.pipes.map((p) => (p.id === id ? { ...p, ...how } : p)) } : piece));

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

/** A tee that a join made goes back to automatic once nothing leaves it. */
export function dropTee(state, pipeId) {
  const found = findPipe(state, pipeId);
  if (!found?.pipe.madeByJoin) return state;
  const { piece, index } = found;
  const n = state.pieces.filter((p) => p.from?.pipe === pipeId).length;
  if (n > (index === piece.pipes.length - 1 ? 1 : 0)) return state;
  return setPipe(state, pipeId, { end: '', branch: '', madeByJoin: false });
}

/** "Route n" with the first n that no route has. */
export function routeName(pieces) {
  const used = new Set(pieces.map((p) => p.name));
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
 * The pipe list of a state, for the layout, the table and the CSV: component by component; a piece, then what goes on
 * from its last pipe with a blank From (the first listed, if several leave there), then its branches in order along it.
 * @param {State} state @returns {{ rows: PipeRow[], pipeIds: string[] }} `pipeIds[i]` is the pipe of `rows[i]`
 */
export function rowsOf(state) {
  const children = childMap(state);
  const floors = new Map(state.floors.map((f) => [f.id, f.name]));
  const rows = [];
  const pipeIds = [];
  const noOf = new Map();
  const todo = roots(state).reverse().map((piece) => ({ piece, from: piece.start }));
  while (todo.length) {
    const { piece, from } = todo.pop();
    const riser = piece.kind === 'riser';
    piece.pipes.forEach((pipe, i) => {
      rows.push({
        no: rows.length + 1, floor: riser ? 'Riser' : floors.get(piece.floor) ?? '', route: riser ? '' : piece.name,
        direction: pipe.direction, length: pipe.length, dn: pipe.dn, end: pipe.end, branch: pipe.branch, from: i ? '' : from,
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
 * The floors a riser runs between, from and to, as ids; either is null when not known. It comes from the route below it
 * in the flow (or, for a riser that starts its component, the first route on it) and goes to the last route on it.
 */
export function riserFloors(state, riser, pipes = pipeIndex(state), children = childMap(state)) {
  let above = riser;
  while (above.from && above.kind === 'riser') above = pipes.get(above.from.pipe).piece;
  const onIt = (piece) => piece.pipes.flatMap((pipe) => (children.get(pipe.id) ?? [])
    .flatMap((child) => (child.kind === 'riser' ? onIt(child) : [child.floor])));
  const found = onIt(riser).filter(Boolean);
  const from = above.kind === 'route' ? above.floor : found.length > 1 ? found[0] : null;
  return { from, to: found.at(-1) ?? null };
}

/** The direction a riser has to have between these floors, or null when the floors don't say. */
export function upOrDown(floors, from, to) {
  if (!from || !to || from === to) return null;
  const at = (id) => floors.findIndex((f) => f.id === id);
  return at(to) > at(from) ? 'Up' : 'Down';
}

/** Risers between two different floors get the direction that fits the order of the floors, all their pipes with them. */
export function orientRisers(state) {
  const pipes = pipeIndex(state);
  const children = childMap(state);
  return withPieces(state, (piece) => {
    if (piece.kind !== 'riser') return piece;
    const { from, to } = riserFloors(state, piece, pipes, children);
    const direction = upOrDown(state.floors, from, to);
    if (!direction || piece.pipes.every((p) => p.direction === direction)) return piece;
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
 * pipe was drawn, so nothing else moves.
 * @param {State} before @param {State} after @param {Set<string>} [turned] ids of pieces that were reversed
 */
export function settle(before, after, turned = new Set()) {
  if (!after.placed) return after;
  let was = null;
  const roots = {};
  for (const piece of after.pieces) {
    if (piece.from) continue;
    const kept = after.placed.roots[piece.id];
    if (kept && !turned.has(piece.id) && pieceOf(before, piece.id)?.from === null) roots[piece.id] = kept;
    else {
      was ??= positionsOf(before);
      const at = was.get(piece.pipes[0].id);
      if (at) roots[piece.id] = turned.has(piece.id) ? at.end : at.start;
    }
  }
  return { ...after, placed: { ...after.placed, roots } };
}

/** The end of every action that changes what hangs on what: tees written, notes of what is gone dropped, roots placed. */
export function done(before, after, turned) {
  const there = new Set(after.pieces.map((p) => p.id));
  const notes = after.notes.filter((n) => n.piece === null || there.has(n.piece));
  return settle(before, tidyTees({ ...after, notes }), turned);
}
