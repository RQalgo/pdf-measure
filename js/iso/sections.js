// The points, sections and totals of a pipe list (docs/ISOMETRIC.md sections 3 and 4). Pure.
//
// A "place" is where something can be named: the end of row i (the number i), or the start of the unjoined piece that is
// path p (the number -1 - p). A branch starts at the place of its tee.

import { isRiser, pathsOf } from './paths.js';
import { endKinds } from './pipe-list.js';

/**
 * @typedef {{ count90: number, count45: number, teesStraight: number, teesBranch: number }} Counts
 * @typedef {{ distance: number|null, incomplete: boolean, counts: Counts }} Sum  `distance` in metres is the known part,
 *   null when nothing is known
 * @typedef {Sum & { name: string, floor: string, dn: number|null, route: string, riser: boolean }} Section
 */

const COUNT_OF = { 90: 'count90', 45: 'count45', 'tee-straight': 'teesStraight', 'tee-branch': 'teesBranch' };
const noCounts = () => ({ count90: 0, count45: 0, teesStraight: 0, teesBranch: 0 });
const anyCounts = (c) => Object.values(c).some(Boolean);
const addCounts = (into, c) => { for (const key of Object.keys(into)) into[key] += c[key]; };

const floorOf = (row) => (isRiser(row) ? 'riser' : row.floor.trim());
/** A section ends between these two rows of a path. */
const changes = (a, b) => floorOf(a) !== floorOf(b) || a.dn !== b.dn;
const isItem = (end) => end === 'Pump' || end === 'Tank';

/** The names that places have without a number. */
function fixedNames(rows, paths) {
  const names = new Map();
  const of = (word, route) => (route ? `${word} of ${route}` : word);
  paths.forEach((path, p) => {
    const last = path.rows.at(-1);
    if (path.from === null) names.set(-1 - p, path.start === 'Start' ? of('Start', rows[path.rows[0]].route) : path.start);
    for (const i of path.rows) if (isItem(rows[i].end)) names.set(i, rows[i].end);
    if (!names.has(last)) names.set(last, rows[last].end === 'Fitting' ? 'Fitting' : of('End', rows[last].route));
  });
  return names;
}

/** The places of a path in order. */
const placesOf = (path, p) => [path.from ?? -1 - p, ...path.rows];

/**
 * Which places get a number, in order along the first path and then each branch. A riser with no point inside it has one
 * number for both its ends.
 */
function numberPoints(rows, paths, tees, named) {
  const wanted = new Set(tees);
  for (const path of paths) {
    path.rows.slice(0, -1).forEach((i, k) => {
      if (changes(rows[i], rows[path.rows[k + 1]])) wanted.add(i);
    });
  }
  // A tee with a drawn branch at the end of a path is a point, not "End of ...".
  for (const i of tees) named.delete(i);
  for (const i of named.keys()) wanted.delete(i);

  const same = new Map();
  const classOf = (place) => (same.has(place) ? classOf(same.get(place)) : place);
  paths.forEach((path, p) => {
    const places = placesOf(path, p);
    for (let from = 0; from < path.rows.length; from++) {
      if (!isRiser(rows[path.rows[from]])) continue;
      let to = from;
      while (to + 1 < path.rows.length && isRiser(rows[path.rows[to + 1]])) to++;
      const inside = places.slice(from + 1, to + 1).some((place) => wanted.has(place));
      const [a, b] = [classOf(places[from]), classOf(places[to + 1])];
      if (!inside && a !== b && wanted.has(places[from]) && wanted.has(places[to + 1])) same.set(b, a);
      from = to;
    }
  });

  const numbers = new Map(); // place -> number
  const given = new Map(); // class -> number
  paths.forEach((path, p) => {
    for (const place of placesOf(path, p)) {
      if (!wanted.has(place)) continue;
      const key = classOf(place);
      if (!given.has(key)) given.set(key, given.size + 1);
      numbers.set(place, given.get(key));
    }
  });
  return numbers;
}

/** Sections as the rows make them, each with the path it is on. */
function cutSections(rows, paths, kinds, nameOf) {
  return paths.flatMap((path, p) => {
    const places = placesOf(path, p);
    const groups = [];
    path.rows.forEach((i, k) => {
      if (k && !changes(rows[path.rows[k - 1]], rows[i])) groups.at(-1).rows.push(i);
      else groups.push({ rows: [i], from: places[k] });
    });
    return groups.map((g) => {
      const counts = noCounts();
      for (const i of g.rows) if (kinds[i]) counts[COUNT_OF[kinds[i]]] += 1;
      const known = g.rows.filter((i) => rows[i].length !== null);
      const first = rows[g.rows[0]];
      const riser = isRiser(first);
      const [a, b] = [nameOf(g.from), nameOf(g.rows.at(-1))];
      // A section whose only rows are fittings without pipe, next to blank lengths, knows nothing.
      const measured = known.length === g.rows.length || known.some((i) => rows[i].length > 0);
      return {
        path: p, rows: g.rows, counts, riser, floor: riser ? 'Riser' : first.floor.trim(), dn: first.dn, route: first.route,
        name: riser && a === b ? `${a} (riser)` : `${a} to ${b}`,
        distance: measured ? known.reduce((sum, i) => sum + rows[i].length, 0) : null,
        incomplete: known.length < g.rows.length,
      };
    });
  });
}

/**
 * Without riser lengths: what a riser's ends count goes to the next section of its path, or the one before; a path that is
 * all riser hands it to the section it leaves. A riser that has nowhere to hand it to keeps a row, without a distance.
 */
function hideRisers(sections, paths) {
  const holding = (row) => sections.find((s) => s.rows.includes(row));
  const home = (s) => {
    if (!s.riser) return s;
    const mine = sections.filter((x) => x.path === s.path);
    const k = mine.indexOf(s);
    return mine.slice(k + 1).find((x) => !x.riser) ?? mine.slice(0, k).findLast((x) => !x.riser)
      ?? (paths[s.path].from === null ? null : home(holding(paths[s.path].from)));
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

function sum(sections) {
  const counts = noCounts();
  let distance = null;
  let incomplete = false;
  for (const s of sections) {
    addCounts(counts, s.counts);
    if (s.distance !== null) distance = (distance ?? 0) + s.distance;
    incomplete ||= s.incomplete;
  }
  return { distance, incomplete, counts };
}

/** Sections grouped by a key, in the order the keys first appear. */
function grouped(sections, keyOf, fieldsOf) {
  const groups = new Map();
  for (const s of sections) {
    const key = keyOf(s);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(s);
  }
  return [...groups.values()].map((list) => ({ ...fieldsOf(list[0]), ...sum(list) }));
}

/**
 * The table of a list.
 * @param {import('./pipe-list.js').PipeRow[]} rows
 * @param {{ showRisers?: boolean, names?: Record<number, string>, kinds?: import('./pipe-list.js').EndKind[] }} [options]
 *   `names` replaces "Point n" by point number. `kinds` is what each row's end counts, for a list that rows were left out
 *   of: `endKinds` of the whole list, filtered the same way.
 * @returns {{ sections: Section[], points: { number: number, name: string, places: number[] }[],
 *   ends: { place: number, name: string }[], riserNote: boolean, incompleteNote: boolean,
 *   totals: { byFloorDn: (Sum & { floor: string, dn: number|null })[], byRoute: (Sum & { route: string })[], overall: Sum } }}
 */
export function tableOf(rows, { showRisers = true, names = {}, kinds = endKinds(rows) } = {}) {
  const { paths } = pathsOf(rows);
  const tees = new Set(paths.map((p) => p.from).filter((i) => i !== null));
  const named = fixedNames(rows, paths);
  const numbers = numberPoints(rows, paths, tees, named);
  const pointName = (n) => names[n]?.trim() || `Point ${n}`;
  const nameOf = (place) => (numbers.has(place) ? pointName(numbers.get(place)) : named.get(place));

  let sections = cutSections(rows, paths, kinds, nameOf);
  // Fittings with no pipe and nothing to count make no section.
  sections = sections.filter((s) => anyCounts(s.counts) || s.rows.some((i) => rows[i].length !== 0));
  if (!showRisers) sections = hideRisers(sections, paths);
  const clean = sections.map(({ name, floor, dn, route, riser, distance, incomplete, counts }) => ({ name, floor, dn, route, riser, distance, incomplete, counts }));

  const points = [...new Set(numbers.values())].sort((a, b) => a - b)
    .map((n) => ({ number: n, name: pointName(n), places: [...numbers].filter(([, m]) => m === n).map(([place]) => place) }));
  return {
    sections: clean,
    points,
    ends: [...named].filter(([place]) => !numbers.has(place)).map(([place, name]) => ({ place, name })),
    riserNote: !showRisers && rows.some(isRiser),
    incompleteNote: clean.some((s) => s.incomplete),
    totals: {
      byFloorDn: grouped(clean, (s) => `${s.floor}\n${s.dn}`, (s) => ({ floor: s.floor, dn: s.dn })),
      byRoute: grouped(clean, (s) => s.route, (s) => ({ route: s.route })),
      overall: sum(clean),
    },
  };
}
