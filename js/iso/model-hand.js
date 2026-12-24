// The drawing laid out by hand, and the sheet of a state (docs/ISOMETRIC.md section 3). Pure.
//
// `placed` null is the automatic layout. The first drag freezes the picture: every pipe gets the length it is drawn
// with (`squares`, in grid steps of its direction), and `placed` keeps the lattice point each component starts at, by
// its root piece, with the square size and the origin of the sheet.

import { COS30, MARGIN, STEPS, bounds, extentOf, layoutRows, perUnit } from './layout.js';
import { childMap, componentOf, drawingOf, findPipe, floorGroup, pieceOf, pipeIndex, positionsOf, rootOf, rowsOf, setPipe, withPieces } from './model-base.js';
import { hiddenPieces, viewOf } from './model-view.js';
import { buildSheet } from './sheet.js';

/** A riser between floors is not made shorter than this by dragging. */
const RISER_LEAST = 2;

/**
 * The sheet of a state, and where its things are on it.
 * @param {import('./model-base.js').State} state
 * @param {{ follow?: ReturnType<typeof buildSheet>|null }} [options] with the sheet of before a drag, the labels only move
 *   along with what they belong to, which is far quicker
 * @returns {{ sheet: ReturnType<typeof buildSheet>,
 *   pipes: { id: string, piece: string, a: number[], b: number[] }[],
 *   pieces: { id: string, kind: string, start: { point: number[], free: boolean }, end: { point: number[], free: boolean } }[],
 *   tees: { pipe: string, piece: string, point: number[] }[], grid: { x: number, y: number } }}
 *   `pieces` give both ends of every piece, `free` where nothing is joined. `grid` is the sheet distance of one lattice
 *   step each way, which `dragPiece` counts in. What is hidden is in none of the lists.
 */
export function sheetOf(state, { follow = null } = {}) {
  const { rows, pipeIds, squares, roots } = drawingOf(state);
  const view = viewOf(state, pipeIds);
  const sheet = buildSheet(rows, { ...state.settings, ...view, squares, roots, placed: state.placed, follow, keys: pipeIds, moved: state.labels });
  const index = pipeIndex(state);
  const children = childMap(state);
  const pipes = pipeIds.map((id, i) => ({ id, piece: index.get(id).piece.id, ...sheet.ends[i] })).filter((_, i) => !view.hidden[i]);
  const at = new Map(pipes.map((p) => [p.id, p]));
  const pieces = state.pieces.filter((piece) => at.has(piece.pipes[0].id)).map((piece) => ({
    id: piece.id,
    kind: piece.kind,
    start: { point: at.get(piece.pipes[0].id).a, free: !piece.from },
    end: { point: at.get(piece.pipes.at(-1).id).b, free: !children.has(piece.pipes.at(-1).id) },
  }));
  const tees = pipes.filter((p) => index.get(p.id).pipe.end.startsWith('Tee')).map((p) => ({ pipe: p.id, piece: p.piece, point: p.b }));
  return { sheet, pipes, pieces, tees, grid: { x: sheet.square * COS30, y: sheet.square / 2 } };
}

/** No labels: enough to find the square, origin and places, which don't depend on them. */
const NO_LABELS = { labels: [], ends: [] };

/** The state with the square and origin that the sheet is drawn with now. */
export function fitted(state) {
  const { sheet } = sheetOf(state, { follow: NO_LABELS });
  return { ...state, placed: { ...state.placed, square: sheet.square, origin: sheet.origin } };
}

/**
 * The picture as it is, as a hand-placed one. A drag does this once at its start and then moves from there.
 * @param {import('./model-base.js').State} state
 * @param {ReturnType<typeof buildSheet>} [sheet] the sheet of the state, when it is at hand already: laying out a large
 *   automatic drawing again takes long enough to be felt
 * @returns {import('./model-base.js').State}
 */
export function freeze(state, sheet = sheetOf(state, { follow: NO_LABELS }).sheet) {
  if (state.placed) return state;
  const { square, origin: [ox, oy], ends } = sheet;
  // Back from the sheet to the lattice, row by row.
  const lattice = ([x, y]) => [Math.round((x - ox) / (square * COS30)), Math.round((y - oy) / (square / 2))];
  const at = new Map(rowsOf(state).pipeIds.map((id, i) => [id, { start: lattice(ends[i].a), end: lattice(ends[i].b) }]));
  const squaresOf = (pipe) => {
    const { start, end } = at.get(pipe.id);
    const steps = (end[1] - start[1]) / STEPS[pipe.direction][1];
    return steps ? steps / perUnit(pipe.direction) : null;
  };
  const frozen = withPieces(state, (piece) => ({ ...piece, pipes: piece.pipes.map((p) => ({ ...p, squares: squaresOf(p) })) }));
  // A part of which nothing shows has no place in the picture; it gets one when it is next needed.
  const off = hiddenPieces(state);
  const shows = (root) => componentOf(state, root).some((p) => !off.has(p.id));
  const roots = Object.fromEntries(state.pieces.filter((p) => !p.from && shows(p)).map((p) => [p.id, at.get(p.pipes[0].id).start]));
  return { ...frozen, placed: { square, origin: [ox, oy], roots } };
}

/**
 * Moving a floor group up or down by `rel` squares against the rest: each riser pipe with one end on the group and one
 * off it gets longer or shorter, and none shorter than it may be.
 */
function riserChanges(state, group, rel) {
  // A point is named by the pipe that ends there, or by the root piece that starts there.
  const startOf = (piece) => piece.from?.pipe ?? `root ${piece.id}`;
  const moved = new Set(group.flatMap((p) => [startOf(p), ...p.pipes.map((pipe) => pipe.id)]));
  const at = positionsOf(state);
  const changes = [];
  let [low, high] = [-Infinity, Infinity];
  for (const riser of componentOf(state, group[0]).filter((p) => p.kind === 'riser')) {
    riser.pipes.forEach((pipe, i) => {
      const k = moved.has(pipe.id) - moved.has(i ? riser.pipes[i - 1].id : startOf(riser));
      if (!k) return;
      const sign = pipe.direction === 'Up' ? -k : k;
      const now = pipe.squares ?? at.get(pipe.id).steps;
      const spare = Math.max(0, now - RISER_LEAST);
      if (sign > 0) low = Math.max(low, -spare);
      else high = Math.min(high, spare);
      changes.push({ id: pipe.id, now, sign });
    });
  }
  const by = Math.max(low, Math.min(high, rel)) || 0;
  // A riser of no length stays one that takes its length from the list: 0 is not a drawn length.
  return { by, changes: changes.map((c) => ({ id: c.id, squares: c.now + c.sign * by || null })) };
}

/** Whole lattice steps that lead from a grid vertex to a grid vertex. */
function evenSteps(dx, dy) {
  const x = Math.round(dx);
  let y = Math.round(dy);
  if ((x + y) % 2) y += y > 0 ? 1 : -1;
  return [x, y];
}

/**
 * Drag a piece by whole grid vertices: `dx` and `dy` count lattice steps (see `sheetOf().grid`), and their sum is even.
 * Sideways the whole component moves. Up and down only the floor group moves, and the risers to it give; a group without
 * risers, and a riser, move the whole component.
 * @returns {import('./model-base.js').State} the given state when nothing moves
 */
export function dragPiece(state, pieceId, [dx, dy]) {
  const [x, y] = evenSteps(dx, dy);
  if (!x && !y) return state;
  let out = freeze(state);
  const piece = pieceOf(out, pieceId);
  const root = rootOf(out, piece);
  const group = piece.kind === 'route' ? floorGroup(out, piece) : null;
  const risers = group && componentOf(out, piece).some((p) => p.kind === 'riser');
  let [mineY, restY] = [y, y];
  if (risers) {
    // Sideways by an odd number, the rest has to go a step up or down too, to stay on the grid.
    restY = x % 2 ? Math.sign(y) || 1 : 0;
    const { by, changes } = riserChanges(out, group, (y - restY) / 2);
    mineY = restY + 2 * by;
    for (const change of changes) out = setPipe(out, change.id, { squares: change.squares });
  }
  const lift = group?.some((p) => p.id === root.id) ? mineY : restY;
  const [px, py] = out.placed.roots[root.id] ?? positionsOf(out).get(root.pipes[0].id).start;
  return fitted({ ...out, placed: { ...out.placed, roots: { ...out.placed.roots, [root.id]: [px + x, py + lift] } } });
}

/**
 * In a hand-placed drawing, moves the whole component of a piece by whole grid vertices (lattice steps, as `dragPiece`
 * counts them).
 */
export function movePart(state, pieceId, [dx, dy]) {
  const [x, y] = evenSteps(dx, dy);
  const root = rootOf(state, pieceOf(state, pieceId));
  const [px, py] = state.placed.roots[root.id] ?? positionsOf(state).get(root.pipes[0].id).start;
  return fitted({ ...state, placed: { ...state.placed, roots: { ...state.placed.roots, [root.id]: [px + x, py + y] } } });
}

/** The box of the drawn pipes, tanks and pump sets of the floor group of a piece, in squares; null for a riser. */
function groupBox(state, piece, { pipeIds, layout }) {
  if (piece.kind !== 'route') return null;
  const mine = new Set(floorGroup(state, piece).flatMap((p) => p.pipes.map((pipe) => pipe.id)));
  const points = pipeIds.flatMap((id, i) => (mine.has(id) ? [layout.at[i].start, layout.at[i].end,
    ...layout.symbols.filter((s) => s.row === i).flatMap(extentOf)] : []));
  return bounds(points, MARGIN);
}

/** Every pipe's place in the drawing as it is, with the tanks. */
function drawn(state) {
  const { rows, pipeIds, squares, roots } = drawingOf(state);
  return { pipeIds, layout: layoutRows(rows, { squares, roots }) };
}

/**
 * In a hand-placed drawing, gives the riser pipes between the pieces of `side` and the rest the lengths that keep the two
 * floors of each apart, moving `side` up or down as little as that takes. `rest` doesn't move against itself.
 * @param {State} state a hand-placed one @param {Set<string>} side ids of pieces @param {string[]} riserPipes
 * @returns {{ state: State, up: number }} `up` is how far `side` went up against the rest, in squares; where the drawing is
 *   anchored is left to the caller
 */
export function partRisers(state, side, riserPipes) {
  const now = drawn(state);
  const pipes = pipeIndex(state);
  const onSide = new Set(state.pieces.filter((p) => side.has(p.id)).flatMap((p) => p.pipes.map((pipe) => pipe.id)));
  let [low, high] = [-Infinity, Infinity];
  const changes = riserPipes.map((id) => {
    const { piece, index, pipe } = pipes.get(id);
    const before = index ? piece.pipes[index - 1].id : piece.from?.pipe;
    const atEnd = side.has(piece.id) || state.pieces.some((p) => p.from?.pipe === id && side.has(p.id));
    const above = atEnd === (pipe.direction === 'Up');
    const length = now.layout.steps[now.pipeIds.indexOf(id)];
    // The routes on each side of this pipe.
    const ends = [before && pipes.get(before).piece, state.pieces.find((p) => p.kind === 'route' && p.from?.pipe === id) ?? piece];
    const mine = ends.find((p) => p && onSide.has(p.pipes[0].id));
    const other = ends.find((p) => p && !onSide.has(p.pipes[0].id));
    const [a, b] = [mine && groupBox(state, mine, now), other && groupBox(state, other, now)];
    const clash = a && b && a.left < b.right && b.left < a.right;
    if (above) {
      low = Math.max(low, RISER_LEAST - length);
      if (clash) low = Math.max(low, Math.ceil(a.bottom - b.top - 1e-9));
    } else {
      high = Math.min(high, length - RISER_LEAST);
      if (clash) high = Math.min(high, Math.floor(a.top - b.bottom + 1e-9));
    }
    return { id, length, sign: above ? 1 : -1 };
  });
  const up = (low > 0 ? low : Math.min(0, Math.max(high, low))) || 0;
  let out = state;
  for (const c of changes) out = setPipe(out, c.id, { squares: Math.max(1, c.length + c.sign * up) });
  return { state: out, up };
}

/** The most squares a pipe can be drawn by hand, far more than a sheet shows. */
export const MAX_SQUARES = 600;

/** Sets the drawn length of one pipe, from 1 to MAX_SQUARES. */
export function setSquares(state, pipeId, n) {
  return findPipe(state, pipeId) && Number.isFinite(n)
    ? setPipe(state, pipeId, { squares: Math.min(MAX_SQUARES, Math.max(1, Math.round(n))) }) : state;
}

/**
 * The drawing placed by hand, with every drawn length written down. A pipe made after the first drag has none yet, and
 * what it takes would change with its neighbours.
 */
export function pinned(state) {
  const out = freeze(state);
  if (out.pieces.every((p) => p.pipes.every((pipe) => pipe.squares !== null))) return out;
  const at = positionsOf(out);
  const squared = (pipe) => (pipe.squares === null && at.get(pipe.id).steps ? { ...pipe, squares: at.get(pipe.id).steps / perUnit(pipe.direction) } : pipe);
  return { ...out, pieces: out.pieces.map((p) => ({ ...p, pipes: p.pipes.map(squared) })) };
}

/**
 * Sets the drawn length of one pipe and leaves every other as it is drawn: a drawing not yet placed by hand is placed
 * first. The same state when the pipe is drawn that long already.
 */
export function setDrawn(state, pipeId, n) {
  const base = pinned(state);
  const out = setSquares(base, pipeId, n);
  return out === base || findPipe(out, pipeId).pipe.squares === findPipe(base, pipeId).pipe.squares ? state : fitted(out);
}

/** Back to the automatic drawing, the labels with it. */
export function tidy(state) {
  const out = withPieces(state, (piece) => (piece.pipes.every((p) => p.squares === null) ? piece
    : { ...piece, pipes: piece.pipes.map(({ over, ...p }) => ({ ...p, squares: null })) }));
  return { ...out, placed: null, labels: {} };
}
