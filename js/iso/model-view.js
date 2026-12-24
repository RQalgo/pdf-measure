// What shows, and what the table lists: the hidden floors and routes, and the two ends picked for the table
// (docs/ISOMETRIC.md sections 2 and 4). Pure.

import { childMap, findPipe, pieceOf, pipeIndex, pointOf, rootOf } from './model-base.js';

/** Hides or shows a floor, a route, or ('none') the routes without a floor. */
export function setHidden(state, id, on) {
  const known = id === 'none' || state.floors.some((f) => f.id === id) || pieceOf(state, id)?.kind === 'route';
  if (!known || state.hidden.includes(id) === on) return state;
  return { ...state, hidden: on ? [...state.hidden, id] : state.hidden.filter((x) => x !== id) };
}

/**
 * The ids of the pieces that don't show. A route is hidden by itself or by its floor. A riser is hidden when at one of its
 * two ends routes are joined and all of them are hidden.
 */
export function hiddenPieces(state) {
  const off = new Set(state.hidden);
  const out = new Set();
  if (!off.size) return out;
  for (const p of state.pieces) if (p.kind === 'route' && (off.has(p.id) || off.has(p.floor ?? 'none'))) out.add(p.id);
  const pipes = pipeIndex(state);
  const children = childMap(state);
  const routesAt = (pipeId) => (pipeId ? [pipes.get(pipeId).piece, ...children.get(pipeId) ?? []].filter((p) => p.kind === 'route') : []);
  for (const riser of state.pieces.filter((p) => p.kind === 'riser')) {
    const ends = [routesAt(riser.from?.pipe), routesAt(riser.pipes.at(-1).id)];
    if (ends.some((routes) => routes.length && routes.every((p) => out.has(p.id)))) out.add(riser.id);
  }
  return out;
}

/** Puts a label where it was dragged: `offset` from what it belongs to, in grid squares (see `State.labels`). */
export function moveLabel(state, key, offset) {
  if (!findPipe(state, key.split(':')[0]) || String(state.labels[key]) === String(offset)) return state;
  return { ...state, labels: { ...state.labels, [key]: [...offset] } };
}

/** Said when an end of the table's path went with what was changed. */
export const PATH_LOST = 'The table shows the whole sheet again: its end point is gone.';

/**
 * Lists only the pipes of the way from one point to another in the table. A place is an end of a pipe.
 * @returns {{ state: object, message: string|null }}
 */
export function setPath(state, from, to) {
  if (pointOf(state, from) === pointOf(state, to)) return { state, message: 'Pick two different points.' };
  const [a, b] = [from, to].map((place) => rootOf(state, findPipe(state, place.pipe).piece));
  if (a !== b) return { state, message: 'These two points are not joined.' };
  return { state: { ...state, path: { from: { ...from }, to: { ...to } } }, message: null };
}

/** The table of the whole sheet again. */
export const clearPath = (state) => (state.path ? { ...state, path: null } : state);

/** The state's hidden pipes and path in terms of the rows of the list, as the sheet and the table take them. */
export function viewOf(state, pipeIds) {
  const off = hiddenPieces(state);
  const pipes = pipeIndex(state);
  const place = ({ pipe, at }) => ({ row: pipeIds.indexOf(pipe), at });
  return {
    hidden: pipeIds.map((id) => off.has(pipes.get(id).piece.id)),
    path: state.path && { from: place(state.path.from), to: place(state.path.to) },
  };
}
