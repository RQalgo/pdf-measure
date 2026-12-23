// How the rows of a pipe list hang together, for the drawing (layout.js) and the table (sections.js). Pure.

/** A row of the pipe between floors: its floor is "Riser", in any case. @param {{ floor: string }} row */
export const isRiser = (row) => row.floor.trim().toLowerCase() === 'riser';

/**
 * A path is a row and the rows that follow it with a blank From. It is a new piece, or a branch that leaves the tee at
 * the end of an earlier row. A From that names a row which isn't in the list (a route left out) starts a new piece.
 * @param {import('./pipe-list.js').PipeRow[]} rows
 * @returns {{ paths: { rows: number[], from: number|null, start: 'Start'|'Pump'|'Tank' }[], pathOf: number[],
 *   parent: (number|null)[] }} rows are indexes; `parent` is the row each row starts at the end of
 */
export function pathsOf(rows) {
  const numbered = new Map();
  const paths = [];
  const pathOf = [];
  const parent = [];
  rows.forEach((row, i) => {
    const tee = typeof row.from === 'number' ? numbered.get(row.from) ?? null : null;
    if (row.from === '' && i > 0) {
      parent.push(i - 1);
      paths[pathOf[i - 1]].rows.push(i);
      pathOf.push(pathOf[i - 1]);
    } else {
      parent.push(tee);
      pathOf.push(paths.length);
      paths.push({ rows: [i], from: tee, start: row.from === 'Pump' || row.from === 'Tank' ? row.from : 'Start' });
    }
    if (row.no !== null) numbered.set(row.no, i);
  });
  return { paths, pathOf, parent };
}
