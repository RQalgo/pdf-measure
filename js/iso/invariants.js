// What holds for every state of a sheet, however it came about: the reader of sheet files refuses what breaks a rule, and
// the random runs of the tests check the same rules after every action. Pure.

import { pieceOf, pipeIndex, pointOf } from './model-base.js';

/** The key of a moved label: a pipe id for a length, with ":start" or ":end" for the name of a point. */
export const LABEL_KEY = /^(p[1-9]\d*)(:start|:end)?$/;

/** @param {import('./model-base.js').State} state @returns {string|null} the first rule that is broken, in words */
export function brokenRule(state) {
  const all = [...state.floors, ...state.pieces, ...state.pieces.flatMap((p) => p.pipes)].map((x) => x.id);
  if (new Set(all).size !== all.length) return 'two things have the same id';
  if (all.some((id) => !(Number(id.slice(1)) < state.nextId))) return 'the next free id is already in use';
  const pipes = pipeIndex(state);
  const floors = new Set(state.floors.map((f) => f.id));
  const names = state.floors.map((f) => f.name.trim().toLowerCase());
  if (names.some((name) => !name || name === 'riser' || /^page \d+$/.test(name))) return 'a floor has a name that no floor can have';
  if (new Set(names).size !== names.length) return 'two floors have the same name';
  const clear = new Set(); // pieces from which the way back ends
  for (const piece of state.pieces) {
    if (!piece.pipes.length) return 'a route or riser has no pipes';
    if (piece.kind === 'riser' && piece.pipes.some((p) => p.direction !== 'Up' && p.direction !== 'Down')) return 'a riser has a pipe that is not Up or Down';
    if (piece.pipes.some((p) => (p.tank && p.end !== 'Tank') || (p.set && p.end !== 'Pump'))
      || (piece.startTank && piece.start !== 'Tank' && piece.startBefore !== 'Tank')
      || (piece.startSet && piece.start !== 'Pump' && piece.startBefore !== 'Pump')) return 'a tank or set of pumps is at an end that has none';
    if (piece.floor !== null && !floors.has(piece.floor)) return 'a route is on a floor that is not there';
    if (piece.from && !pipes.has(piece.from.pipe)) return 'something starts at a pipe that is not there';
    if (piece.madeFor !== undefined && (piece.kind !== 'riser' || piece.madeFor === piece.id)) return 'a riser was made for something it can\u2019t be';
  }
  for (const piece of state.pieces) {
    const seen = new Set();
    for (let at = piece; !clear.has(at); at = pipes.get(at.from.pipe).piece) {
      if (seen.has(at)) return 'the pipes go round in a circle';
      seen.add(at);
      if (!at.from) break;
    }
    for (const one of seen) clear.add(one);
  }
  if (state.notes.some((n) => n.piece !== null && !pieceOf(state, n.piece))) return 'a note is about something that is not there';
  if (state.hidden.some((id) => id !== 'none' && !floors.has(id) && !pieceOf(state, id))) return 'something hidden is not there';
  if (state.path) {
    const { from, to } = state.path;
    if (!pipes.has(from.pipe) || !pipes.has(to.pipe)) return 'an end of the table is on a pipe that is not there';
    if (pointOf(state, from) === pointOf(state, to)) return 'the table starts and ends at one point';
  }
  if (state.placed && Object.keys(state.placed.roots).some((id) => !pieceOf(state, id))) return 'a place is kept for something that is not there';
  if (Object.keys(state.labels).some((key) => !pipes.has(LABEL_KEY.exec(key)?.[1]))) return 'a moved label belongs to a pipe that is not there';
  return null;
}
