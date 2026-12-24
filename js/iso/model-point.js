// A corner, tee, joint or end moved freely on its level (docs/ISOMETRIC.md section 2). Pure. Only the drawing changes:
// pipes are drawn longer or shorter, or turn round; metres, ends, fittings and joins stay.

import { componentOf, findPipe, kindsByPipe, pointOf, positionsOf, withPieces } from './model-base.js';
import { MAX_SQUARES, fitted, pinned } from './model-hand.js';
import { placeOf } from './model-pull.js';
import { OPPOSITE } from './pipe-list.js';

/** The pipes that take up a part of a move: which part (0 north, 1 east) and which way they count it. */
const TAKES = { N: [0, 1], S: [0, -1], E: [1, 1], W: [1, -1] };

/** Every point of one joined part -> the pipes that meet there. A pipe runs from the point `from` to the point `to`. */
function meetings(pieces) {
  const at = new Map();
  for (const piece of pieces) {
    piece.pipes.forEach((pipe, i) => {
      const from = i ? piece.pipes[i - 1].id : piece.from?.pipe ?? `start ${pipe.id}`;
      const run = { pipe, from, to: pipe.id };
      for (const point of [run.from, run.to]) at.set(point, [...(at.get(point) ?? []), run]);
    });
  }
  return at;
}

/** The way a pipe leaves a point, going as `direction`. */
const leaving = (run, point, direction) => (run.from === point ? direction : OPPOSITE[direction]);

/**
 * Walks the tree from the moved point. A pipe along north takes up the north part of the move and passes the east part
 * on, one along east the other way round; every other pipe passes all of it on. Where nothing is passed on the walk ends.
 * @returns {null|{ moved: Map<string, number[]>, changed: Map<string, {direction: string, squares: number}> }} `moved` is
 *   point -> [north, east]; null when a pipe would be left with no length, or with too much
 */
function walk(meet, start, delta) {
  const moved = new Map([[start, delta]]);
  const changed = new Map();
  const passed = new Set();
  const todo = [start];
  while (todo.length) {
    const point = todo.pop();
    for (const run of meet.get(point)) {
      const { pipe } = run;
      if (passed.has(pipe.id)) continue;
      passed.add(pipe.id);
      const on = [...moved.get(point)];
      const [part, sign] = (pipe.squares && TAKES[pipe.direction]) || [];
      if (part !== undefined && on[part]) {
        // The pipe's far end less its near end, along this part.
        const length = sign * pipe.squares + (run.from === point ? -on[part] : on[part]);
        if (!length || Math.abs(length) > MAX_SQUARES) return null;
        changed.set(pipe.id, { direction: Math.sign(length) === sign ? pipe.direction : OPPOSITE[pipe.direction], squares: Math.abs(length) });
        on[part] = 0;
      }
      if (!on[0] && !on[1]) continue;
      const other = run.from === point ? run.to : run.from;
      moved.set(other, on);
      todo.push(other);
    }
  }
  return { moved, changed };
}

/**
 * The tee words of the points where pipes turn round, or null when a turned pipe would lie on another pipe, or on a branch
 * that a tee has but no pipe draws. A Branch word that names a drawn pipe turns with it.
 */
function turnedOnto(meet, turned) {
  const branches = new Map(); // pipe id of the tee -> its Branch word
  for (const run of turned.values()) {
    for (const point of [run.from, run.to]) {
      const here = meet.get(point);
      const tee = here.find((r) => r.to === point && r.pipe.end.startsWith('Tee'));
      const word = tee?.pipe.branch;
      const way = leaving(run, point, run.direction);
      const others = here.filter((r) => r.pipe !== run.pipe).map((r) => leaving(r, point, turned.get(r.pipe.id)?.direction ?? r.pipe.direction));
      if (others.includes(way)) return null;
      if (!word) continue;
      if (word === leaving(run, point, run.pipe.direction)) branches.set(tee.pipe.id, way);
      else if (word === way && !here.some((r) => leaving(r, point, r.pipe.direction) === word)) return null;
    }
  }
  return branches;
}

const sameKinds = (a, b) => [...a].every(([id, kind]) => b.get(id) === kind);

/**
 * Moves a corner, tee, joint or end by `[n, e]` whole squares north and east, never up or down. Everything joined to it
 * stretches, without new bends; a pipe that would get a negative length turns round.
 * @returns {{ state: object, ok: boolean }} the given state, and `ok` false, where that can't be done: a pipe left without
 *   a length or drawn too long, turned onto another, or an elbow or tee that would then count differently
 */
export function movePoint(state, place, [n, e]) {
  const no = { state, ok: false };
  const at = placeOf(state, place);
  if (!at || typeof at.at === 'number') return no;
  if (!n && !e) return { state, ok: true };
  const base = pinned(state);
  const pieces = componentOf(base, findPipe(base, at.pipe).piece);
  const meet = meetings(pieces);
  const found = walk(meet, pointOf(base, at), [n, e]);
  if (!found) return no;
  const turned = new Map();
  for (const runs of meet.values()) {
    for (const run of runs) {
      const next = found.changed.get(run.pipe.id);
      if (next && next.direction !== run.pipe.direction) turned.set(run.pipe.id, { ...run, direction: next.direction });
    }
  }
  const branches = turnedOnto(meet, turned);
  if (!branches) return no;
  const change = (pipe) => {
    const next = found.changed.get(pipe.id);
    const branch = branches.get(pipe.id);
    return next || branch ? { ...pipe, ...next, ...(branch && { branch }) } : pipe;
  };
  let out = withPieces(base, (piece) => (piece.pipes.some((p) => found.changed.has(p.id) || branches.has(p.id))
    ? { ...piece, pipes: piece.pipes.map(change) } : piece));
  // A turn beside a 45 degree pipe would make a 90 degree bend of a 45 degree one.
  if (turned.size && !sameKinds(kindsByPipe(base), kindsByPipe(out))) return no;
  const root = pieces.find((p) => !p.from);
  // A part that is hidden has no place yet; it gets one, so that it doesn't move with what else is drawn.
  const [north, east] = found.moved.get(`start ${root.pipes[0].id}`) ?? [0, 0];
  const [x, y] = base.placed.roots[root.id] ?? positionsOf(base).get(root.pipes[0].id).start;
  out = { ...out, placed: { ...out.placed, roots: { ...out.placed.roots, [root.id]: [x + north + east, y + east - north] } } };
  return { state: fitted(out), ok: true };
}
