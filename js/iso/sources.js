// The state behind the left column of Isometric gen (docs/ISOMETRIC.md section 2): the lists that were loaded, the
// floor names typed for them and the routes ticked off; and from those, the rows the sheet is made of. Pure: every
// change gives a new state.

import { endKinds, writePipeList } from './pipe-list.js';
import { isRiser, pathsOf } from './paths.js';

/**
 * @typedef {import('./pipe-list.js').PipeRow} PipeRow
 * @typedef {{ name: string, rows: PipeRow[], messages?: string[] }} Loaded  a file, or one page of PDF Measure
 * @typedef {Loaded & { id: number, floors: Record<string, string>, off: string[] }} Source
 *   `floors` holds the new name of each renamed Floor, `off` the keys of the routes that are not ticked
 * @typedef {{ sources: Source[], nextId: number }} State
 */

/** Nothing loaded. To replace what is loaded, add to this. @returns {State} */
export const noSources = () => ({ sources: [], nextId: 1 });

/** @param {State} state @param {Loaded[]} loaded @returns {State} */
export function addSources(state, loaded) {
  const added = loaded.map((source, i) => ({ ...source, id: state.nextId + i, floors: {}, off: [] }));
  return { sources: [...state.sources, ...added], nextId: state.nextId + added.length };
}

const change = (state, id, how) => ({ ...state, sources: state.sources.map((s) => (s.id === id ? { ...s, ...how(s) } : s)) });

/** The name boxes of a source: one for each Floor its rows have. @param {Source} source */
export function floorBoxes(source) {
  const floors = [...new Set(source.rows.filter((row) => !isRiser(row)).map((row) => row.floor))];
  return floors.map((floor) => ({ floor, name: source.floors[floor] ?? '' }));
}

/** Type a name in a Floor's box; an empty box keeps the Floor as it is. "Riser" would turn the floor into risers, so it does too. */
export function nameFloor(state, id, floor, name) {
  return change(state, id, (source) => {
    const floors = { ...source.floors };
    const typed = name.trim();
    if (typed && !isRiser({ floor: typed })) floors[floor] = typed;
    else delete floors[floor];
    return { floors };
  });
}

const keyOf = ({ floor, route }) => JSON.stringify([floor, route]);

/**
 * The route each row belongs to, as floor and name: a row with a blank Route belongs to the route above it in the path,
 * and a riser to the floor it comes from (at the start of a path, the floor it goes to). Null where there is no name.
 * @param {PipeRow[]} rows @returns {({ floor: string, route: string }|null)[]}
 */
function owners(rows) {
  const { parent, pathOf, paths } = pathsOf(rows);
  const floors = [];
  const routes = [];
  return rows.map((row, i) => {
    const above = parent[i];
    routes[i] = row.route || (above === null ? '' : routes[above]);
    if (!isRiser(row)) floors[i] = row.floor;
    else if (above !== null) floors[i] = floors[above];
    else floors[i] = paths[pathOf[i]].rows.map((k) => rows[k]).find((r) => !isRiser(r))?.floor ?? row.floor;
    return routes[i] ? { floor: floors[i], route: routes[i] } : null;
  });
}

/** The ticks of a source, in the order of its rows; none when it has no route names. @param {Source} source */
export function routeTicks(source) {
  const seen = new Map();
  for (const owner of owners(source.rows)) if (owner) seen.set(keyOf(owner), owner);
  return [...seen].map(([key, owner]) => ({ ...owner, on: !source.off.includes(key) }));
}

/** @param {State} state @param {number} id @param {{ floor: string, route: string }} route @param {boolean} on @returns {State} */
export function tickRoute(state, id, route, on) {
  const key = keyOf(route);
  return change(state, id, (source) => ({ off: on ? source.off.filter((k) => k !== key) : [...new Set([...source.off, key])] }));
}

/** Every row of every source as one list, with numbers that can't clash, and whether each is ticked. */
function wholeList(state) {
  const rows = [];
  const ticked = [];
  for (const source of state.sources) {
    const numbers = new Map();
    const start = rows.length;
    const owner = owners(source.rows);
    source.rows.forEach(({ line, ...row }, i) => {
      const no = rows.length + 1;
      let { from } = row;
      if (typeof from === 'number') from = numbers.get(from) ?? 'Start';
      else if (from === '' && rows.length === start) from = 'Start'; // never carries on from another source
      if (row.no !== null) numbers.set(row.no, no);
      rows.push({ ...row, no, from, floor: source.floors[row.floor] ?? row.floor });
      ticked.push(!owner[i] || !source.off.includes(keyOf(owner[i])));
    });
  }
  return { rows, ticked };
}

const END_OF = { 90: 'Elbow 90', 45: 'Elbow 45', 'tee-straight': 'Tee (straight)', 'tee-branch': 'Tee (branch)' };

/**
 * The rows for the sheet: the ticked ones, with the new floor names, numbered from 1. What follows a row that was left
 * out begins with Start. `kinds` is what each end counts in the whole list, so leaving a route out changes no count,
 * and a tee whose branch is left out stays a tee. Where the shorter list would read differently, End says it in words.
 * @param {State} state @returns {{ rows: PipeRow[], kinds: import('./pipe-list.js').EndKind[] }}
 */
export function current(state) {
  const whole = wholeList(state);
  const counted = endKinds(whole.rows);
  const newNo = new Map();
  const kinds = [];
  const rows = [];
  whole.rows.forEach((row, i) => {
    if (!whole.ticked[i]) return;
    let { from } = row;
    if (from === '') from = whole.ticked[i - 1] ? '' : 'Start';
    else if (typeof from === 'number') from = newNo.get(from) ?? 'Start';
    newNo.set(row.no, rows.length + 1);
    kinds.push(counted[i]);
    rows.push({ ...row, no: rows.length + 1, from });
  });
  // A tee that lost its branch keeps the way it went, for the stub.
  whole.rows.forEach((row, i) => {
    const tee = typeof row.from === 'number' ? newNo.get(row.from) : undefined;
    if (!whole.ticked[i] && tee !== undefined) rows[tee - 1].branch ||= row.direction;
  });
  endKinds(rows).forEach((kind, i) => {
    if (kind !== kinds[i]) rows[i].end = END_OF[kinds[i]] ?? 'None';
  });
  return { rows, kinds };
}

/** The text of "CSV out": the rows of the sheet as a pipe list. @param {State} state */
export const csvOut = (state) => writePipeList(current(state).rows);
