// The points and sections of a pipe list (docs/ISOMETRIC.md sections 3 and 4). Pure.
//
// The rows come as runs (table-rows.js): each a stretch with the places at its start and at the end of every row.

import { isRiser } from './paths.js';
import { endKinds } from './pipe-list.js';
import { rowOfPlace, tableRows } from './table-rows.js';

/**
 * @typedef {{ count90: number, count45: number, teesStraight: number, teesBranch: number }} Counts
 * @typedef {{ name: string, floor: string, dn: number|null, riser: boolean, distance: number|null, incomplete: boolean,
 *   counts: Counts }} Section  `distance` in metres is the known part, null when nothing is known
 * @typedef {import('./table-rows.js').Run} Run
 */

const COUNT_OF = { 90: 'count90', 45: 'count45', 'tee-straight': 'teesStraight', 'tee-branch': 'teesBranch' };
const noCounts = () => ({ count90: 0, count45: 0, teesStraight: 0, teesBranch: 0 });
const anyCounts = (c) => Object.values(c).some(Boolean);
const addCounts = (into, c) => { for (const key of Object.keys(into)) into[key] += c[key]; };

const floorOf = (row) => (isRiser(row) ? 'riser' : row.floor.trim());
/** A section ends between these two rows of a run. */
const changes = (a, b) => floorOf(a) !== floorOf(b) || a.dn !== b.dn;
const isItem = (end) => end === 'Pump' || end === 'Tank';

/** The names that places have without a number. */
function fixedNames(rows, runs) {
  const names = new Map();
  const of = (word, route) => (route ? `${word} of ${route}` : word);
  for (const run of runs) {
    const last = run.rows.at(-1);
    if (run.from === null) names.set(run.places[0], run.start === 'Start' ? of('Start', rows[run.rows[0]].route) : run.start);
    for (const i of run.rows) if (isItem(rows[i].end)) names.set(i, rows[i].end);
    if (!names.has(last)) names.set(last, rows[last].end === 'Fitting' ? 'Fitting' : of('End', rows[last].route));
  }
  return names;
}

/** Which places get a number, in order along the first run and then each other one. */
function numberPoints(rows, runs, tees, named) {
  const wanted = new Set(tees);
  for (const run of runs) {
    run.rows.slice(0, -1).forEach((i, k) => {
      if (changes(rows[i], rows[run.rows[k + 1]])) wanted.add(i);
    });
  }
  // A tee with a drawn branch at the end of a run is a point, not "End of ...".
  for (const i of tees) named.delete(i);
  for (const i of named.keys()) wanted.delete(i);

  const numbers = new Map(); // place -> number
  for (const run of runs) {
    for (const place of run.places) if (wanted.has(place) && !numbers.has(place)) numbers.set(place, numbers.size + 1);
  }
  return numbers;
}

/**
 * The elbow where a run goes into a riser counts in the riser's section, so its row shows the bend at its foot as well as
 * the one at its head. `sections` are those of one run.
 */
function footElbows(rows, run, kinds, sections) {
  run.rows.slice(0, -1).forEach((i, k) => {
    const next = run.rows[k + 1];
    if ((kinds[i] !== '90' && kinds[i] !== '45') || isRiser(rows[i]) || !isRiser(rows[next])) return;
    const holding = (row) => sections.find((s) => s.rows.includes(row)).counts;
    holding(i)[COUNT_OF[kinds[i]]] -= 1;
    holding(next)[COUNT_OF[kinds[i]]] += 1;
  });
  return sections;
}

/**
 * A set of pumps where a run starts or ends counts as one fitting of the section there: a branch tee when the route joins
 * the manifold in the middle, a 90 degree bend at one end of it.
 */
function countSets(rows, run, sections) {
  for (const [place, section] of [[run.places[0], sections[0]], [run.places.at(-1), sections.at(-1)]]) {
    const set = place >= 0 ? rows[place].set : rows[rowOfPlace(place)].startSet;
    if (set) section.counts[set.join === 'Centre' ? 'teesBranch' : 'count90'] += 1;
  }
  return sections;
}

/** Sections as the rows make them, each with the run it is on and the places it goes between. */
function cutSections(rows, runs, kinds, showRisers) {
  return runs.flatMap((run, p) => {
    const groups = [];
    run.rows.forEach((i, k) => {
      if (k && !changes(rows[run.rows[k - 1]], rows[i])) groups.at(-1).rows.push(i);
      else groups.push({ rows: [i], from: run.places[k], to: null });
      groups.at(-1).to = run.places[k + 1];
    });
    const sections = groups.map((g) => {
      const counts = noCounts();
      for (const i of g.rows) if (kinds[i]) counts[COUNT_OF[kinds[i]]] += 1;
      const known = g.rows.filter((i) => rows[i].length !== null);
      const first = rows[g.rows[0]];
      // A section whose only rows are fittings without pipe, next to blank lengths, knows nothing.
      const measured = known.length === g.rows.length || known.some((i) => rows[i].length > 0);
      return {
        ...g, run: p, counts, riser: isRiser(first), floor: isRiser(first) ? 'Riser' : first.floor.trim(), dn: first.dn,
        distance: measured ? known.reduce((sum, i) => sum + rows[i].length, 0) : null,
        incomplete: known.length < g.rows.length,
      };
    });
    // Without riser rows the bend stays with the pipe that it ends.
    if (showRisers) footElbows(rows, run, kinds, sections);
    return countSets(rows, run, sections);
  });
}

/**
 * Without riser lengths: what a riser's ends count goes to the next section of its run, or the one before; a run that is
 * all riser hands it to the section it leaves. A riser that has nowhere to hand it to keeps a row, without a distance.
 */
function hideRisers(sections, runs) {
  const holding = (row) => sections.find((s) => s.rows.includes(row));
  const home = (s) => {
    if (!s.riser) return s;
    const mine = sections.filter((x) => x.run === s.run);
    const k = mine.indexOf(s);
    return mine.slice(k + 1).find((x) => !x.riser) ?? mine.slice(0, k).findLast((x) => !x.riser)
      ?? (runs[s.run].from === null ? null : home(holding(runs[s.run].from)));
  };
  const out = sections.map((s) => ({ ...s, counts: { ...s.counts } }));
  sections.forEach((s, k) => {
    if (!s.riser) return;
    const to = home(s);
    if (to) addCounts(out[sections.indexOf(to)].counts, s.counts);
    else Object.assign(out[k], { distance: null, incomplete: false, kept: anyCounts(s.counts) });
  });
  return out.filter((s) => !s.riser || s.kept);
}

/**
 * On a path the points are its ends and what lies between its sections, numbered in order. A pump or tank keeps its
 * name, and so does a fitting at an end of the path.
 */
function namePath(rows, runs, sections) {
  const ends = [runs[0]?.places[0], runs.at(-1)?.places.at(-1)];
  const item = (place) => {
    const row = rows[rowOfPlace(place)];
    const word = place >= 0 ? row.end : row.from;
    return isItem(word) || (word === 'Fitting' && ends.includes(place)) ? word : null;
  };
  const numbers = new Map();
  const named = new Map();
  sections.forEach((s, k) => {
    // Where a section without anything in it was left out, the one after goes on from the point before it.
    const before = sections[k - 1];
    if (before?.run === s.run) s.from = before.to;
    for (const place of [s.from, s.to]) {
      if (item(place)) named.set(place, item(place));
      else if (!numbers.has(place)) numbers.set(place, numbers.size + 1);
    }
  });
  return { numbers, named };
}

/**
 * The table of a list.
 * @param {import('./pipe-list.js').PipeRow[]} rows
 * @param {{ showRisers?: boolean, showFloor?: boolean, names?: Record<number, string>, hidden?: boolean[],
 *   path?: { from: import('./table-rows.js').RowPlace, to: import('./table-rows.js').RowPlace }|null }} [options]
 *   `names` replaces "Point n" by point number; `hidden` rows are left out; with a `path` only its pipes are listed
 * @returns {{ sections: Section[], points: { number: number, name: string, places: number[] }[],
 *   ends: { place: number, name: string }[], riserNote: boolean, incompleteNote: boolean }}
 *   a place is the end of row i (i) or the start of row i (-1 - i)
 */
export function tableOf(rows, { showRisers = true, showFloor = true, names = {}, hidden, path } = {}) {
  const { runs, kinds, along } = tableRows(rows, endKinds(rows), { hidden, path });
  // Fittings with no pipe and nothing to count make no section.
  let sections = cutSections(rows, runs, kinds, showRisers).filter((s) => anyCounts(s.counts) || s.rows.some((i) => rows[i].length !== 0));

  let named;
  let numbers;
  if (along) ({ named, numbers } = namePath(rows, runs, sections));
  else {
    const tees = new Set(runs.map((r) => r.from).filter((i) => i !== null));
    named = fixedNames(rows, runs);
    numbers = numberPoints(rows, runs, tees, named);
  }
  const pointName = (n) => names[n]?.trim() || `Point ${n}`;
  const nameOf = (place) => (numbers.has(place) ? pointName(numbers.get(place)) : named.get(place));

  if (!showRisers) sections = hideRisers(sections, runs);
  const clean = sections.map(({ from, to, floor, dn, riser, distance, incomplete, counts }) => ({
    // Without the Floor column nothing else says which rows are risers.
    name: `${nameOf(from)} to ${nameOf(to)}${riser && !showFloor ? ' (riser)' : ''}`, floor, dn, riser, distance, incomplete, counts,
  }));

  return {
    sections: clean,
    points: [...numbers].map(([place, n]) => ({ number: n, name: pointName(n), places: [place] })).sort((a, b) => a.number - b.number),
    ends: [...named].filter(([place]) => !numbers.has(place)).map(([place, name]) => ({ place, name })),
    riserNote: !showRisers && runs.some((r) => r.rows.some((i) => isRiser(rows[i]))),
    incompleteNote: clean.some((s) => s.incomplete),
  };
}
