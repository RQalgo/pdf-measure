// What is worth a look on a sheet (docs/ISOMETRIC.md section 2). Pure.

import { childMap, pipeIndex, riserFloors, rootOf, rowsOf, upOrDown } from './model-base.js';
import { endMarks } from './pipe-list.js';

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

  for (const piece of state.pieces) {
    const blank = piece.pipes.filter((p) => p.length === null);
    if (!blank.length) continue;
    const what = blank.length > 1 ? `${blank.length} lengths are` : 'a length is';
    out.push({ text: `${nameOf(piece)}: ${what} blank.`, piece: piece.id, pipe: blank[0].id });
  }
  for (const piece of state.pieces) {
    if (piece.kind === 'route' && !piece.floor) out.push({ text: `${piece.name} has no floor.`, piece: piece.id });
  }
  const roots = [...new Set(state.pieces.map((p) => rootOf(state, p, pipes)))];
  if (roots.length > 1) out.push({ text: `${roots.length} parts of the sheet are not joined.`, piece: roots[1].id });
  for (const riser of state.pieces.filter((p) => p.kind === 'riser')) {
    const { from, to } = riserFloors(state, riser, pipes, children);
    if (from && from === to) out.push({ text: `A riser joins two routes of ${floorName(from)}.`, piece: riser.id });
    const way = upOrDown(state.floors, from, to);
    if (way && riser.pipes.some((p) => p.direction !== way)) {
      out.push({ text: `A riser goes against the order of ${floorName(from)} and ${floorName(to)}.`, piece: riser.id });
    }
  }
  const { rows, pipeIds } = rowsOf(state);
  endMarks(rows).forEach((mark, i) => {
    if (!mark) return;
    const { piece } = pipes.get(pipeIds[i]);
    out.push({ text: `${nameOf(piece)}: ${mark}`, piece: piece.id, pipe: pipeIds[i] });
  });
  return [...out, ...state.notes];
}
