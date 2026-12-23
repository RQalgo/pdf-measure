// What is worth a look on a sheet (docs/ISOMETRIC.md section 2). Pure.

import { riserHeights } from './heights.js';
import { childMap, levelAt, overshoot, pipeIndex, riserSpans, rootOf, rowsOf, upOrDown } from './model-base.js';
import { viewOf } from './model-view.js';
import { endKinds, endMarks } from './pipe-list.js';
import { tableRows } from './table-rows.js';

/**
 * @param {import('./model-base.js').State} state
 * @returns {{ text: string, piece: string|null, pipe?: string }[]} short sentences with what they are about
 */
export function checks(state) {
  const out = [];
  const pipes = pipeIndex(state);
  const children = childMap(state);
  const floorName = (id) => state.floors.find((f) => f.id === id).name;
  const nameOf = (piece) => (piece.kind === 'riser' ? 'A riser' : piece.name);

  const automatic = riserHeights(state).lengths;
  for (const piece of state.pieces) {
    const blank = piece.pipes.filter((p) => p.length === null && !automatic.has(p.id));
    if (!blank.length) continue;
    const what = blank.length > 1 ? `${blank.length} lengths are` : 'a length is';
    out.push({ text: `${nameOf(piece)}: ${what} blank.`, piece: piece.id, pipe: blank[0].id });
  }
  for (const piece of state.pieces) {
    if (piece.kind === 'route' && !piece.floor) out.push({ text: `${piece.name} has no floor.`, piece: piece.id });
  }
  const roots = [...new Set(state.pieces.map((p) => rootOf(state, p, pipes)))];
  if (roots.length > 1) out.push({ text: `${roots.length} parts of the sheet are not joined.`, piece: roots[1].id });
  const levelled = state.floors.filter((f) => f.ffl !== null);
  levelled.slice(1).forEach((upper, i) => {
    const lower = levelled[i];
    if (lower.ffl <= upper.ffl) return;
    const level = (f) => `${f.name} (FFL ${f.ffl.toFixed(2)})`;
    out.push({ text: `${level(lower)} is below ${level(upper)} in the list.`, piece: null });
  });
  for (const riser of state.pieces.filter((p) => p.kind === 'riser')) {
    const spans = riserSpans(state, riser, pipes, children);
    const level = spans.find((s) => s.from && s.from === s.to);
    if (level) out.push({ text: `A riser joins two routes of ${floorName(level.from)}.`, piece: riser.id });
    let past = null;
    for (let i = 0; i < riser.pipes.length - 1 && !past; i++) {
      const here = levelAt(state, riser.pipes[i].id, pipes, children);
      if (here) past = overshoot(state.floors, riser, spans, i, here);
    }
    // A floor the riser already joins twice is said above.
    if (past && past.past !== past.to) {
      out.push({ text: `A riser goes past ${floorName(past.past)} to reach ${floorName(past.to)}.`, piece: riser.id });
      continue;
    }
    const wrong = spans.find((s, i) => {
      const way = upOrDown(state.floors, s.from, s.to);
      return way && riser.pipes[i].direction !== way;
    });
    if (wrong) out.push({ text: `A riser goes against the order of ${floorName(wrong.from)} and ${floorName(wrong.to)}.`, piece: riser.id });
  }
  for (const [pipeId, leaving] of children) {
    const { piece } = pipes.get(pipeId);
    const there = [piece, ...leaving].filter((p) => p.kind === 'route' && p.floor);
    const other = there.find((p) => p.floor !== there[0].floor);
    if (!other) continue;
    const text = `Routes of ${floorName(there[0].floor)} and ${floorName(other.floor)} meet without a riser.`;
    out.push({ text, piece: other.id, pipe: other.pipes[0].id });
  }
  const { rows, pipeIds } = rowsOf(state);
  endMarks(rows).forEach((mark, i) => {
    if (!mark) return;
    const { piece } = pipes.get(pipeIds[i]);
    out.push({ text: `${nameOf(piece)}: ${mark}`, piece: piece.id, pipe: pipeIds[i] });
  });
  const { problem } = tableRows(rows, endKinds(rows), viewOf(state, pipeIds));
  if (problem === 'unjoined') out.push({ text: 'The start and end of the table are no longer joined.', piece: null });
  if (problem === 'hidden') out.push({ text: 'The table runs through something hidden.', piece: null });
  return [...out, ...state.notes];
}
