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
 * A pipe of `stiff` may not turn round: it gets no shorter than one square and pushes its other end along.
 * @param {Set<string>} stiff ids of pipes
 * @returns {null|{ moved: Map<string, number[]>, changed: Map<string, {direction: string, squares: number}>, none: string[] }}
 *   `moved` is point -> [north, east], and `none` are the pipes left with no length; null when one would be drawn too long
 */
function walk(meet, start, delta, stiff) {
  const moved = new Map([[start, delta]]);
  const changed = new Map();
  const none = [];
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
        const asked = sign * pipe.squares + (run.from === point ? -on[part] : on[part]);
        const length = stiff.has(pipe.id) && asked * sign < 1 ? sign : asked;
        if (Math.abs(length) > MAX_SQUARES) return null;
        if (!length) none.push(pipe.id);
        changed.set(pipe.id, { direction: Math.sign(length) === sign ? pipe.direction : OPPOSITE[pipe.direction], squares: Math.abs(length) });
        on[part] = run.from === point ? length - asked : asked - length;
      }
      if (!on[0] && !on[1]) continue;
      const other = run.from === point ? run.to : run.from;
      moved.set(other, on);
      todo.push(other);
    }
  }
  return { moved, changed, none };
}

/**
 * The tee words of the points where pipes turn round, and `clash`, the turned pipes that would lie on another pipe, or on a
 * branch that a tee has but no pipe draws. A Branch word that names a drawn pipe turns with it.
 * @returns {{ branches: Map<string, string>, clash: string[] }}
 */
function turnedOnto(meet, turned) {
  const branches = new Map(); // pipe id of the tee -> its Branch word
  const clash = [];
  for (const run of turned.values()) {
    for (const point of [run.from, run.to]) {
      const here = meet.get(point);
      const tee = here.find((r) => r.to === point && r.pipe.end.startsWith('Tee'));
      const word = tee?.pipe.branch;
      const way = leaving(run, point, run.direction);
      const others = here.filter((r) => r.pipe !== run.pipe).map((r) => leaving(r, point, turned.get(r.pipe.id)?.direction ?? r.pipe.direction));
      if (others.includes(way)) clash.push(run.pipe.id);
      if (!word) continue;
      if (word === leaving(run, point, run.pipe.direction)) branches.set(tee.pipe.id, way);
      else if (word === way && !here.some((r) => leaving(r, point, r.pipe.direction) === word)) clash.push(run.pipe.id);
    }
  }
  return { branches, clash };
}

const sameKinds = (a, b) => [...a].every(([id, kind]) => b.get(id) === kind);

/** The state with the pipes as the walk leaves them, and the pipes that may not turn as they did, which is all right when empty. */
function applied(base, meet, found) {
  const turned = new Map();
  for (const runs of meet.values()) {
    for (const run of runs) {
      const next = found.changed.get(run.pipe.id);
      if (next && next.direction !== run.pipe.direction) turned.set(run.pipe.id, { ...run, direction: next.direction });
    }
  }
  const { branches, clash } = turnedOnto(meet, turned);
  if (found.none.length || clash.length) return { state: null, wrong: [...found.none, ...clash] };
  const change = (pipe) => {
    const next = found.changed.get(pipe.id);
    const branch = branches.get(pipe.id);
    return next || branch ? { ...pipe, ...next, ...(branch && { branch }) } : pipe;
  };
  const state = withPieces(base, (piece) => (piece.pipes.some((p) => found.changed.has(p.id) || branches.has(p.id))
    ? { ...piece, pipes: piece.pipes.map(change) } : piece));
  // A turn beside a 45 degree pipe would make a 90 degree bend of a 45 degree one.
  return { state, wrong: turned.size && !sameKinds(kindsByPipe(base), kindsByPipe(state)) ? [...turned.keys()] : [] };
}

/**
 * Moves a corner, tee, joint or end by `[n, e]` whole squares north and east, never up or down. Everything joined to it
 * stretches, without new bends. A pipe that would get a negative length turns round; where it can't (it would lie on
 * another, or an elbow or tee would count differently) or would have no length, it stays one square long and pushes what is beyond it.
 * @returns {{ state: object, ok: boolean }} the given state, and `ok` false, where a pipe would be drawn too long
 */
export function movePoint(state, place, [n, e]) {
  const no = { state, ok: false };
  const at = placeOf(state, place);
  if (!at || typeof at.at === 'number') return no;
  if (!n && !e) return { state, ok: true };
  const base = pinned(state);
  const pieces = componentOf(base, findPipe(base, at.pipe).piece);
  const meet = meetings(pieces);
  const stiff = new Set();
  let found;
  let result;
  // Each round makes at least one more pipe stiff, and stiff ones are never wrong.
  do {
    found = walk(meet, pointOf(base, at), [n, e], stiff);
    if (!found) return no;
    result = applied(base, meet, found);
    for (const id of result.wrong) stiff.add(id);
  } while (result.wrong.length);
  const root = pieces.find((p) => !p.from);
  // A part that is hidden has no place yet; it gets one, so that it doesn't move with what else is drawn.
  const [north, east] = found.moved.get(`start ${root.pipes[0].id}`) ?? [0, 0];
  const [x, y] = base.placed.roots[root.id] ?? positionsOf(base).get(root.pipes[0].id).start;
  const { roots } = base.placed;
  const out = { ...result.state, placed: { ...base.placed, roots: { ...roots, [root.id]: [x + north + east, y + east - north] } } };
  return { state: fitted(out), ok: true };
}
