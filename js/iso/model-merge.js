// Making one route of routes that follow each other (docs/ISOMETRIC.md section 2). Pure.

import { childMap, done, findPipe, forgetEnd, keepKinds, kindsByPipe, pieceOf, withPieces } from './model-base.js';
import { fitEnd } from './ends.js';

/**
 * The routes in the order of their flow, when each goes on where the one before ends; else why they can't be one route.
 * @returns {{ chain: object[] }|{ why: string }}
 */
function chainOf(state, ids) {
  const routes = ids.map((id) => pieceOf(state, id));
  if (routes.some((p) => p?.kind !== 'route') || routes.length < 2) return { why: 'Select two or more routes' };
  if (new Set(routes.map((p) => p.floor)).size > 1) return { why: 'They are on different floors' };
  const owner = new Map(routes.flatMap((p) => p.pipes.map((pipe) => [pipe.id, p])));
  const children = childMap(state);
  const next = new Map(); // route -> the selected one that goes on from it
  for (const route of routes) {
    const parent = route.from && owner.get(route.from.pipe);
    if (!parent) continue;
    // Where two leave one end, the one listed first goes on.
    const taken = next.get(parent);
    const atEnd = route.from.pipe === parent.pipes.at(-1).id;
    if (!atEnd) return { why: `${route.name} is a branch of ${parent.name}` };
    if (taken) {
      const [, second] = children.get(route.from.pipe).filter((p) => p === taken || p === route);
      return { why: `${second.name} is a branch of ${parent.name}` };
    }
    next.set(parent, route);
  }
  const followers = new Set(next.values());
  const first = routes.filter((p) => !followers.has(p));
  if (first.length !== 1) return { why: 'Join them first' };
  const chain = [first[0]];
  while (next.has(chain.at(-1))) chain.push(next.get(chain.at(-1)));
  return { chain };
}

/** Why the routes can't be merged, or null. */
export const mergeProblem = (state, ids) => chainOf(state, ids).why ?? null;

/**
 * One route of routes on one floor that follow each other end to start, in whatever order they are named. The first in the
 * flow gives the name; lengths and DN stay with their pipes, and what else leaves them stays. Each former joint counts
 * what it counted, so the table's totals stay.
 * @returns {{ state: object, message: string|null, route: string|null }}
 */
export function merge(state, ids) {
  const { chain, why } = chainOf(state, ids);
  if (why) return { state, message: why, route: null };
  const [head, ...rest] = chain;
  const gone = new Set(rest.map((p) => p.id));
  const joints = new Set(chain.slice(0, -1).map((p) => p.pipes.at(-1).id));
  const children = childMap(state);
  const counted = kindsByPipe(state);
  const wanted = new Map();
  const pipes = chain.flatMap((route) => route.pipes).map((pipe) => {
    if (!joints.has(pipe.id)) return pipe;
    const others = children.get(pipe.id).length > 1;
    const kind = counted.get(pipe.id);
    // A tee keeps its kind; where nothing else leaves, one that was written stays, as for its undrawn branch.
    // Every joint counts afterwards what it counted before, also one that was set not to count.
    wanted.set(pipe.id, kind);
    const end = pipe.end === 'Pump' || pipe.end === 'Tank' || pipe.end.startsWith('Tee') ? pipe.end : others ? 'Tee' : '';
    return fitEnd({ ...forgetEnd(pipe), end, branch: end.startsWith('Tee') ? pipe.branch : '' });
  });
  const pieces = state.pieces.filter((p) => !gone.has(p.id)).map((p) => (p === head ? { ...head, pipes } : p));
  const moved = (id) => (gone.has(id) ? head.id : id);
  let out = {
    ...state,
    pieces,
    notes: state.notes.map((n) => (gone.has(n.piece) ? { ...n, piece: head.id } : n)),
    hidden: state.hidden.filter((id) => !gone.has(id)),
  };
  out = withPieces(out, (p) => (gone.has(p.madeFor) ? { ...p, madeFor: moved(p.madeFor) } : p));
  out = keepKinds(out, new Map([...wanted].filter(([id]) => findPipe(out, id))));
  return { state: done(state, out), message: null, route: head.id };
}
