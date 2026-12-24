// What the table is made from: the rows that show, or those of the way from one point to another (docs/ISOMETRIC.md
// section 4). Pure.
//
// A "place" is where something can be named: the end of row i (the number i), or the start of row i (the number -1 - i).

import { pathsOf } from './paths.js';
import { OPPOSITE, elbowFor, turnBetween } from './pipe-list.js';

export const rowOfPlace = (place) => (place >= 0 ? place : -1 - place);

/** The place where row i begins: the end of the row before it, or its own start. */
const startOf = (parent, i) => parent[i] ?? -1 - i;

/** From a place back to the start of its part. */
function back(parent, place) {
  const out = [place];
  while (out.at(-1) >= 0) out.push(startOf(parent, out.at(-1)));
  return out;
}

/**
 * The only way from one place to another, as the rows passed, `against` the flow or along it; null when they are not
 * joined.
 * @returns {{ row: number, against: boolean }[]|null}
 */
export function wayOf(parent, from, to) {
  const [up, down] = [back(parent, from), back(parent, to)];
  const met = up.find((place) => down.includes(place));
  if (met === undefined) return null;
  return [
    ...up.slice(0, up.indexOf(met)).map((row) => ({ row, against: true })),
    ...down.slice(0, down.indexOf(met)).reverse().map((row) => ({ row, against: false })),
  ];
}

const directionOf = (rows, step) => (step.against ? OPPOSITE[rows[step.row].direction] : rows[step.row].direction);

/** What counts at a place passed on the way, from the pipe that arrives to the one that leaves. */
function passing(rows, place, arrive, leave) {
  const { end } = rows[place];
  const angle = turnBetween(directionOf(rows, arrive), directionOf(rows, leave));
  if (end === '') return elbowFor(angle);
  if (end === 'Elbow 90' || end === 'Elbow 45') return end.slice(-2);
  if (!end.startsWith('Tee')) return null;
  // A tee written as one kind keeps it on the run it was written for: its pipe and the next one, either way.
  const run = [arrive.row, leave.row].includes(place) && [arrive.row, leave.row].includes(place + 1) && rows[place + 1]?.from === '';
  if (end !== 'Tee' && run) return end === 'Tee (straight)' ? 'tee-straight' : 'tee-branch';
  return angle === 0 ? 'tee-straight' : 'tee-branch';
}

/** The stretches of a list of things that are not left out. */
function shownRuns(list, out) {
  const runs = [];
  let open = false;
  for (const item of list) {
    if (out(item)) open = false;
    else if (open) runs.at(-1).push(item);
    else {
      runs.push([item]);
      open = true;
    }
  }
  return runs;
}

/**
 * @typedef {{ row: number, at: 'start'|'end' }} RowPlace
 * @typedef {{ rows: number[], places: number[], from: number|null, start: 'Start'|'Pump'|'Tank' }} Run  rows that follow
 *   each other; `places` are where it starts and the end of each row; `from` is the tee it leaves
 */

/**
 * @param {import('./pipe-list.js').PipeRow[]} rows all of them
 * @param {import('./pipe-list.js').EndKind[]} counted what each counts in the whole list
 * @param {{ hidden?: boolean[], path?: { from: RowPlace, to: RowPlace }|null }} [options] by row
 * @returns {{ runs: Run[], kinds: import('./pipe-list.js').EndKind[], along: boolean, problem: null|'unjoined'|'hidden' }}
 *   `along`: the runs are the way of the path, and `kinds` what counts at the far end of each of its rows. `problem` says
 *   why the path could not be followed, or not all of it
 */
export function tableRows(rows, counted, { hidden = [], path = null } = {}) {
  const { paths, parent } = pathsOf(rows);
  const placeOf = ({ row, at }) => (at === 'end' ? row : startOf(parent, row));
  const way = path && wayOf(parent, placeOf(path.from), placeOf(path.to));
  if (way?.length) {
    const kinds = rows.map(() => null);
    const reached = (step) => (step.against ? startOf(parent, step.row) : step.row);
    way.forEach((step, k) => {
      const place = reached(step);
      if (place >= 0) kinds[step.row] = k === way.length - 1 ? counted[place] : passing(rows, place, step, way[k + 1]);
    });
    const runs = shownRuns(way, (step) => hidden[step.row]).map((steps) => {
      const first = steps[0].against ? steps[0].row : startOf(parent, steps[0].row);
      return { rows: steps.map((s) => s.row), places: [first, ...steps.map(reached)], from: null, start: 'Start' };
    });
    return { runs, kinds, along: true, problem: way.some((s) => hidden[s.row]) ? 'hidden' : null };
  }

  // A branch whose main is left out starts as a piece of its own.
  const runs = paths.flatMap((p) => shownRuns(p.rows, (i) => hidden[i]).map((own) => {
    const whole = own[0] === p.rows[0];
    const from = whole && p.from !== null && !hidden[p.from] ? p.from : null;
    return { rows: own, places: [from ?? -1 - own[0], ...own], from, start: whole && p.from === null ? p.start : 'Start' };
  }));
  return { runs, kinds: counted, along: false, problem: path ? 'unjoined' : null };
}
