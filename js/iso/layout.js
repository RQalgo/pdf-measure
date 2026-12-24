// Where every pipe of a list goes on the isometric grid (docs/ISOMETRIC.md section 3). Pure.
//
// Positions are lattice points [X, Y]: X in units of cos 30 of a grid square, Y in halves of a square, y down. A grid
// vertex has X + Y even, and every pipe ends on one. In "square units" a point is at (X cos 30, Y / 2).

import { TANK } from './ends.js';
import { crosses } from './labels.js';
import { isRiser, pathsOf } from './paths.js';
import { OPPOSITE } from './pipe-list.js';

export const COS30 = Math.sqrt(3) / 2;

/** One step in each direction. The 45 degree ones lie off the grid lines, so that they don't look like risers. */
export const STEPS = {
  N: [1, -1], NE: [2, -1], E: [1, 1], SE: [-1, 3], S: [-1, 1], SW: [-2, 1], W: [-1, -1], NW: [1, -3], Up: [0, -2], Down: [0, 2],
};
/**
 * What the length of a straight pipe is counted in: squares per unit, and grid steps per unit. A step along NE or SW ends
 * between two vertices, so those go two at a time.
 */
const UNIT = { NE: [3.5, 2], SW: [3.5, 2], SE: [1.75, 1], NW: [1.75, 1] };
/** The squares that one unit of length is drawn with, and the grid steps it takes. */
export const sizeOf = (direction) => UNIT[direction]?.[0] ?? 1;
export const perUnit = (direction) => UNIT[direction]?.[1] ?? 1;
const RISER_SQUARES = 4;
/** Room kept round a floor's pipes for symbols and labels, in square units: two floors end up 1.5 squares apart. */
export const MARGIN = 0.75;
/** Between two pieces that are not joined. */
const PIECE_GAP = 1;

export const toSquares = ([x, y]) => [x * COS30, y / 2];
const add = ([x, y], [dx, dy], times = 1) => [x + dx * times, y + dy * times];

/** The squares a straight pipe of so many metres is drawn with. */
export const squaresFor = (metres) => Math.max(1, Math.round(1.6 * Math.sqrt(metres)));

/** `total` whole parts shared by weight, at least one each (largest remainder). */
export function share(total, weights) {
  const sum = weights.reduce((a, b) => a + b, 0);
  const quota = weights.map((w) => (sum > 0 ? (total * w) / sum : total / weights.length));
  const out = quota.map((q) => Math.max(1, Math.floor(q)));
  let left = total - out.reduce((a, b) => a + b, 0);
  const best = (sign) => out.reduce((at, n, i) => {
    if (sign < 0 && n <= 1) return at;
    return at < 0 || sign * (quota[i] - n) > sign * (quota[at] - out[at]) ? i : at;
  }, -1);
  for (; left > 0; left--) out[best(1)] += 1;
  for (; left < 0 && best(-1) >= 0; left++) out[best(-1)] -= 1;
  return out;
}

/** Runs of rows of one path with one direction, size and floor: what is drawn and labelled as one straight pipe. */
function straightPipes(rows, paths) {
  return paths.flatMap((path, p) => {
    const pipes = [];
    for (const i of path.rows) {
      const last = pipes.at(-1);
      const first = last && rows[last.rows[0]];
      if (first && first.direction === rows[i].direction && first.dn === rows[i].dn && first.floor === rows[i].floor) last.rows.push(i);
      else pipes.push({ path: p, rows: [i], direction: rows[i].direction, riser: isRiser(rows[i]) && STEPS[rows[i].direction][0] === 0 });
    }
    return pipes;
  });
}

/** The stretches of the rows that are not hidden. */
function shownParts(list, hidden) {
  const out = [];
  list.forEach((i, k) => {
    if (hidden[i]) return;
    if (k && !hidden[list[k - 1]]) out.at(-1).push(i);
    else out.push([i]);
  });
  return out;
}

/** The grid steps of every row, before risers are made longer. A row of length 0 takes none. */
function stepsOf(rows, pipes) {
  const steps = rows.map(() => 0);
  for (const pipe of pipes) {
    const drawn = pipe.rows.filter((i) => rows[i].length !== 0);
    if (!drawn.length) continue;
    const blank = drawn.filter((i) => rows[i].length === null);
    const known = drawn.filter((i) => rows[i].length !== null);
    const metres = known.reduce((sum, i) => sum + rows[i].length, 0);
    const size = sizeOf(pipe.direction);
    const unit = perUnit(pipe.direction);
    // A blank length takes one unit of its own.
    const squares = pipe.riser ? RISER_SQUARES : known.length ? squaresFor(metres) : 0;
    const units = Math.max(drawn.length, Math.round(squares / size) + (pipe.riser ? 0 : blank.length));
    const spare = units - blank.length;
    const parts = known.length ? share(spare, known.map((i) => rows[i].length)) : [];
    blank.forEach((i) => { steps[i] = unit * (known.length ? 1 : Math.max(1, Math.floor(units / blank.length))); });
    known.forEach((i, k) => { steps[i] = unit * parts[k]; });
  }
  return steps;
}

/** The start and end of every row. A new piece starts at [0, 0]. */
function positions(rows, parent, steps) {
  const at = [];
  rows.forEach((row, i) => {
    const start = parent[i] === null ? [0, 0] : at[parent[i]].end;
    at.push({ start, end: add(start, STEPS[row.direction], steps[i]) });
  });
  return at;
}

// ------------------------------------------------------------------ symbols

const AXIS = { N: ['n', 1], NE: ['n', 1], S: ['n', -1], SW: ['n', -1], E: ['e', 1], SE: ['e', 1], W: ['e', -1], NW: ['e', -1], Up: ['u', 1], Down: ['u', -1] };
/** A tank joined at the top or bottom has the pipe this far from its middle, as a share of half its height. */
const JOIN_AT = { Top: -0.72, Middle: 0, Bottom: 0.72 };
/** The lattice point `n` north, `e` east and `u` up of `at`, in squares. */
const offset = ([x, y], n, e, u) => [x + n + e, y - n + e - 2 * u];

/**
 * How far a box has to stand off from the end of a pipe that meets a side it can't show, so that the end is on its
 * outline. `top` is how far its lid is above that end.
 */
function standOff(axis, half, top, round) {
  if (!round) return Math.min(...[['n', half.n], ['e', half.e], ['u', top]].filter(([k]) => k !== axis).map(([, v]) => v));
  const r = half.e;
  if (axis === 'u') return r / Math.SQRT2;
  return (top < r / Math.SQRT2 ? top + Math.sqrt(r * r - top * top) : r * Math.SQRT2) - r;
}

/**
 * A tank on the end of a pipe that runs in `direction`: beyond the point when the pipe goes into it, behind the point when
 * the pipe comes out of it. The point is on a side (towards the top or bottom as the tank says), or the middle of the lid
 * for a pipe going down into it. Where that side can't be seen (north, west, bottom) the tank stands off far enough for
 * the point to be on its outline, so no pipe disappears behind it.
 * @returns {{ corner: (n: number, e: number, u: number) => number[], round: boolean, radius: number, points: number[][],
 *   half: {n: number, e: number, u: number}, centre: {n: number, e: number, u: number} }} `corner` takes -1 to 1 each way
 *   and gives a lattice point (not always a whole one); `points` are the outermost ones
 */
export function tankBox(at, direction, into, tank = TANK) {
  const [axis, sign] = AXIS[direction];
  const out = into ? sign : -sign; // which way along the axis the middle of the box lies from the point
  const round = tank.shape === 'Round';
  const half = { n: (round ? tank.length : tank.width) / 2, e: tank.length / 2, u: tank.height / 2 };
  // Seen from the south-east and above, so the top, the south face and the east face show.
  const face = -out;
  const seen = (axis === 'u' && face === 1) || (axis === 'e' && face === 1) || (axis === 'n' && face === -1);
  const centre = { n: 0, e: 0, u: axis === 'u' ? 0 : JOIN_AT[tank.join] * half.u };
  centre[axis] = out * (half[axis] + (seen ? 0 : standOff(axis, half, centre.u + half.u, round)));
  const corner = (n, e, u) => offset(at, centre.n + n * half.n, centre.e + e * half.e, centre.u + u * half.u);
  // A circle seen at this angle reaches as far as the square root of 2 times its radius, in lattice units.
  const reach = half.e * Math.SQRT2;
  const points = round
    ? [-1, 1].flatMap((u) => [[-reach, 0], [reach, 0], [0, -reach], [0, reach]].map(([dx, dy]) => add(corner(0, 0, u), [dx, dy])))
    : [-1, 1].flatMap((n) => [-1, 1].flatMap((e) => [-1, 1].map((u) => corner(n, e, u))));
  return { corner, round, radius: half.e, half, centre, points };
}

/** Between two pumps on a manifold, and from the manifold to each pump, in squares. */
export const SET_GAP = 2;

/**
 * A set of pumps on a manifold across the pipe that runs in `direction`: behind the point where the pipe comes out of it,
 * beyond the point where the pipe goes into it. The manifold lies in the plan, across the nearest axis; for a pipe going
 * up or down it runs east to west.
 * @returns {{ direction: string, header: number[][], pumps: { at: number[], on: number[] }[], points: number[][] }}
 *   `direction` is the way of the flow through the pumps, `header` the ends of the manifold, and each pump has where it is
 *   and where its short pipe meets the manifold
 */
export function pumpSet(at, direction, into, { pumps, join }) {
  const [axis, sign] = AXIS[direction];
  const along = { n: 0, e: 0, u: 0, [axis]: sign };
  // To the right of somebody who looks along the flow; east for a pipe going up or down.
  const right = axis === 'u' ? { n: 0, e: 1 } : { n: -along.e, e: along.n };
  const first = { Left: 0, Centre: -((pumps - 1) * SET_GAP) / 2, Right: -(pumps - 1) * SET_GAP }[join];
  const stub = (into ? 1 : -1) * SET_GAP;
  const list = Array.from({ length: pumps }, (_, i) => {
    const across = first + i * SET_GAP;
    const on = offset(at, across * right.n, across * right.e, 0);
    return { on, at: offset(on, stub * along.n, stub * along.e, stub * along.u) };
  });
  // A pump's circle is about this far to each side and above and below, in lattice units.
  const around = ([x, y]) => [[x - 0.75, y], [x + 0.75, y], [x, y - 1.3], [x, y + 1.3]];
  const toward = { n: { 1: 'N', [-1]: 'S' }, e: { 1: 'E', [-1]: 'W' }, u: { 1: 'Up', [-1]: 'Down' } };
  return {
    direction: toward[axis][sign], header: [list[0].on, list.at(-1).on], pumps: list,
    points: [...list.flatMap((p) => around(p.at)), list[0].on, list.at(-1).on],
  };
}

/**
 * The symbols of a list: pumps, tanks, fittings, and at a tee whose branch isn't drawn a stub or a dot.
 * @returns {{ type: 'pump'|'tank'|'fitting'|'stub'|'dot', row: number, at: number[], direction: string, large?: boolean,
 *   box?: ReturnType<typeof tankBox> }[]} `row` is the row the symbol belongs to. A hidden row has none, and a tee whose
 *   branches are all hidden looks like one whose branch is not in the list
 */
function symbolsOf(rows, structure, at, hidden = []) {
  const { paths } = structure;
  const out = [];
  const tee = new Set(paths.filter((p) => !hidden[p.rows[0]]).map((p) => p.from).filter((i) => i !== null));
  const unseen = (i) => paths.find((p) => p.from === i)?.rows[0];
  const symbol = (type, row, point, direction, into, item) => {
    const s = { type: type.toLowerCase(), row, at: point, direction };
    if (s.type === 'tank') s.box = tankBox(point, direction, into, item);
    if (s.type === 'pump' && item) {
      s.set = pumpSet(point, direction, into, item);
      s.direction = s.set.direction;
    }
    out.push(s);
    return s;
  };
  paths.forEach((path, p) => {
    const first = path.rows[0];
    if (path.from === null && path.start !== 'Start') {
      const item = path.start === 'Tank' ? rows[first].startTank : rows[first].startSet;
      symbol(path.start, first, at[first].start, rows[first].direction, false, item);
    }
    for (const [k, i] of path.rows.entries()) {
      const { end, direction } = rows[i];
      const branch = rows[i].branch || rows[unseen(i)]?.direction;
      if (end === 'Pump' || end === 'Tank') symbol(end, i, at[i].end, direction, true, end === 'Tank' ? rows[i].tank : rows[i].set);
      else if (end === 'Fitting') symbol(end, i, at[i].end, direction).large = p === 0 && i === path.rows.at(-1);
      else if (end.startsWith('Tee') && !tee.has(i)) {
        // A dot only where a pipe is there already: back along this one, or the way the path goes on. Where it turns, and
        // at its free end, straight on is an opening of its own.
        const taken = !branch || branch === OPPOSITE[direction] || branch === rows[path.rows[k + 1]]?.direction;
        symbol(taken ? 'dot' : 'stub', i, at[i].end, taken ? direction : branch);
      }
    }
  });
  return out.filter((s) => !hidden[s.row]);
}

// ------------------------------------------------------------------ floors

/** The outermost points of what a symbol takes up beyond its own point: those of a tank or a set of pumps. */
export const extentOf = (symbol) => symbol.box?.points ?? symbol.set?.points ?? [];

/** The box of lattice points, in square units. */
export function bounds(points, margin = 0) {
  const xs = points.map((p) => p[0] * COS30);
  const ys = points.map((p) => p[1] / 2);
  return { left: Math.min(...xs) - margin, right: Math.max(...xs) + margin, top: Math.min(...ys) - margin, bottom: Math.max(...ys) + margin };
}

const overlap = (a, b) => a.left < b.right - 1e-9 && b.left < a.right - 1e-9 && a.top < b.bottom - 1e-9 && b.top < a.bottom - 1e-9;

/** The points a row takes up: its ends, its tanks and its sets of pumps. */
const pointsOf = (i, at, symbols) => [at[i].start, at[i].end, ...symbols.filter((s) => s.row === i).flatMap(extentOf)];

/** The floors: the groups of rows that are joined without a riser between them. */
function clustersOf(rows, parent, riser) {
  const of = [];
  const clusters = [];
  rows.forEach((row, i) => {
    if (riser[i]) return of.push(null);
    const up = parent[i];
    if (up !== null && !riser[up]) of.push(of[up]);
    else of.push(clusters.push([]) - 1);
    clusters[of[i]].push(i);
    return null;
  });
  return clusters;
}

/** The rows from `i` back to the start of its piece. */
function ancestors(parent, i) {
  const out = [];
  for (let k = i; k !== null; k = parent[k]) out.push(k);
  return out;
}

/**
 * The riser to make longer so that floor `b` moves away from floor `a`, and by how many squares: the last one on the way
 * from `a` to `b` whose length isn't set by hand. Null when there is none.
 */
function riserBetween(rows, parent, riser, fixed, a, b, boxA, boxB) {
  const upA = ancestors(parent, a[0]);
  const upB = ancestors(parent, b[0]);
  const between = [...upB.filter((i) => !upA.includes(i)).map((i) => ({ row: i, moves: 'b' })),
    ...upA.filter((i) => !upB.includes(i)).reverse().map((i) => ({ row: i, moves: 'a' }))];
  const found = between.find((x) => riser[x.row] && !fixed[x.row]);
  if (!found) return null;
  const up = rows[found.row].direction === 'Up';
  const [moving, still] = found.moves === 'b' ? [boxB, boxA] : [boxA, boxB];
  const need = up ? moving.bottom - still.top : still.bottom - moving.top;
  return need > 1e-9 ? { row: found.row, squares: Math.ceil(need - 1e-9) } : null;
}

/** Makes risers longer until no two floors of a piece overlap, or no riser can part them. */
function partFloors(rows, structure, riser, fixed, steps) {
  const { parent } = structure;
  const clusters = clustersOf(rows, parent, riser);
  for (let round = 0; round < 200; round++) {
    const at = positions(rows, parent, steps);
    const symbols = symbolsOf(rows, structure, at);
    const boxes = clusters.map((c) => bounds(c.flatMap((i) => pointsOf(i, at, symbols)), MARGIN));
    let longer = null;
    for (let a = 0; a < clusters.length && !longer; a++) {
      for (let b = a + 1; b < clusters.length && !longer; b++) {
        if (ancestors(parent, clusters[a][0]).at(-1) !== ancestors(parent, clusters[b][0]).at(-1)) continue;
        if (overlap(boxes[a], boxes[b])) longer = riserBetween(rows, parent, riser, fixed, clusters[a], clusters[b], boxes[a], boxes[b]);
      }
    }
    if (!longer) return;
    steps[longer.row] += longer.squares;
  }
}

// ------------------------------------------------------------------ things lying on each other

/** How near, in squares, a corner or symbol may come to a pipe it isn't part of, or to another symbol. */
const CLEAR = 0.6;
const CLEAR_SYMBOL = 1.2;
/** The most lengths that are tried in one set of joined rows. */
const TRIES = 600;
/**
 * The most work spent on trying them, about 80 ms: one try costs about its rows times its pipes. Work is counted, not
 * time, so that the same list is always drawn the same way.
 */
const WORK = 1.3e6;

/** How far a point is from a segment; anything well clear of its box is just "far", which saves most of the work. */
function toSegment([px, py], [ax, ay], [bx, by]) {
  if ((px < ax - CLEAR && px < bx - CLEAR) || (px > ax + CLEAR && px > bx + CLEAR)) return Infinity;
  if ((py < ay - CLEAR && py < by - CLEAR) || (py > ay + CLEAR && py > by + CLEAR)) return Infinity;
  const [dx, dy] = [bx - ax, by - ay];
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(px - ax - t * dx, py - ay - t * dy);
}

/**
 * How often a corner, a tee or a symbol lies on a pipe it is no part of, two symbols on each other, or a pipe runs across a tank. Isometric views
 * do this easily: a pipe going east and then south can end right on the riser it left.
 */
function clutter(rows, structure, pipes, steps) {
  const { parent, pathOf } = structure;
  const at = positions(rows, parent, steps);
  // A row that takes no squares is at the same place as the one it starts at.
  const placeOf = (i) => {
    if (steps[i]) return i;
    return parent[i] === null ? -1 - pathOf[i] : placeOf(parent[i]);
  };
  const startOf = (i) => (parent[i] === null ? -1 - pathOf[i] : placeOf(parent[i]));
  const places = new Map();
  rows.forEach((_, i) => {
    places.set(startOf(i), toSquares(at[i].start));
    places.set(placeOf(i), toSquares(at[i].end));
  });
  const lines = pipes.filter((p) => p.rows.some((i) => steps[i])).map((p) => ({
    a: toSquares(at[p.rows[0]].start), b: toSquares(at[p.rows.at(-1)].end), mine: new Set([startOf(p.rows[0]), ...p.rows.map(placeOf)]), rows: p.rows,
  }));
  let count = 0;
  for (const [place, point] of places) for (const l of lines) if (!l.mine.has(place) && toSegment(point, l.a, l.b) < CLEAR) count += 1;
  const all = symbolsOf(rows, structure, at);
  const bigs = all.filter((s) => s.box || s.set).map((s) => ({ row: s.row, box: bounds(extentOf(s), -0.3) }));
  bigs.forEach((big, k) => {
    for (const l of lines) if (!l.rows.includes(big.row) && crosses(l.a, l.b, big.box)) count += 1;
    // Nor do two tanks or pump sets lie on each other.
    for (const other of bigs.slice(k + 1)) if (overlap(big.box, other.box)) count += 1;
  });
  // Each pump of a set is a symbol of its own; those of one set are as far apart as they should be.
  const symbols = all.filter((s) => s.type !== 'dot').flatMap((s) => (s.set ? s.set.pumps.map((p) => ({ ...s, at: p.at })) : [s])).map((s) => {
    const [x, y] = toSquares(s.at);
    if (s.type !== 'stub') return { at: [x, y], row: s.row };
    const [dx, dy] = toSquares(STEPS[s.direction]);
    const length = Math.hypot(dx, dy);
    return { at: [x + dx / length, y + dy / length], row: s.row, stub: true };
  });
  symbols.forEach((s, k) => {
    if (s.stub) for (const l of lines) if (!l.rows.includes(s.row) && toSegment(s.at, l.a, l.b) < CLEAR) count += 1;
    for (const other of symbols.slice(k + 1)) if (Math.hypot(s.at[0] - other.at[0], s.at[1] - other.at[1]) < CLEAR_SYMBOL) count += 1;
  });
  return count;
}

/** The drawing is not to scale, so a pipe is made a little longer or shorter where that takes things off each other. */
function unclutter(rows, structure, pipes, fixed, steps) {
  let score = clutter(rows, structure, pipes, steps);
  // A very large list is only partly tidied, so that drawing it stays quick.
  let tries = Math.min(TRIES, Math.floor(WORK / (rows.length * (pipes.length + 8))));
  for (let pass = 0; pass < 3 && score && tries > 0; pass++) {
    for (const pipe of pipes) {
      const drawn = pipe.rows.filter((i) => steps[i] && !fixed[i]);
      if (!drawn.length || !score) continue;
      const i = drawn.reduce((a, b) => (steps[b] > steps[a] ? b : a));
      const unit = perUnit(pipe.direction);
      // A riser keeps at least the length that parts its floors.
      for (const delta of pipe.riser ? [1, 2, 3] : [1, -1, 2, -2, 3]) {
        if (steps[i] + delta * unit < unit || tries <= 0) continue;
        tries -= 1;
        steps[i] += delta * unit;
        const now = clutter(rows, structure, pipes, steps);
        if (now < score) {
          score = now;
          break;
        }
        steps[i] -= delta * unit;
      }
    }
  }
}

/** The steps of an automatic drawing of one set of joined rows, where nothing else is to be kept clear of. */
function tidySteps(rows, squares) {
  const structure = pathsOf(rows);
  const pipes = straightPipes(rows, structure.paths);
  const steps = stepsOf(rows, pipes);
  const fixed = rows.map((_, i) => (squares[i] ?? null) !== null);
  rows.forEach((row, i) => { if (fixed[i]) steps[i] = squares[i] * perUnit(row.direction); });
  const riser = rows.map(() => false);
  for (const pipe of pipes) if (pipe.riser) for (const i of pipe.rows) riser[i] = true;
  partFloors(rows, structure, riser, fixed, steps);
  unclutter(rows, structure, pipes, fixed, steps);
  partFloors(rows, structure, riser, fixed, steps);
  return steps;
}

/** How many sets of joined rows are remembered; the oldest goes first. */
const REMEMBERED = 400;
const remembered = new Map();

/** `tidySteps`, worked out once for the same rows: after an edit only the part that changed is laid out again. */
function stepsFor(rows, squares) {
  const key = JSON.stringify(rows.map((r, i) => [r.direction, r.length, r.dn, r.floor, r.end, r.branch, r.from, r.tank, r.set, r.startTank, r.startSet, squares[i] ?? null]));
  let steps = remembered.get(key);
  if (steps) remembered.delete(key);
  else {
    steps = tidySteps(rows, squares);
    if (remembered.size >= REMEMBERED) remembered.delete(remembered.keys().next().value);
  }
  remembered.set(key, steps);
  return steps;
}

/**
 * The automatic steps of every row. Sets of rows that are not joined can't lie on each other (each gets its own place),
 * so each is laid out as a list of its own.
 */
function automaticSteps(rows, parent, squares) {
  const root = rows.map((_, i) => ancestors(parent, i).at(-1));
  const parts = new Map();
  root.forEach((r, i) => parts.set(r, [...(parts.get(r) ?? []), i]));
  const steps = rows.map(() => 0);
  for (const own of parts.values()) {
    const place = new Map(own.map((i, k) => [i, k]));
    // The same list with its row numbers counted from 1 in this part.
    const list = own.map((i, k) => {
      const tee = typeof rows[i].from === 'number' ? parent[i] : null;
      return { ...rows[i], no: k + 1, from: tee === null ? rows[i].from : place.get(tee) + 1 };
    });
    stepsFor(list, own.map((i) => squares[i] ?? null)).forEach((n, k) => { steps[own[k]] = n; });
  }
  return steps;
}

/**
 * Moves each unjoined piece to its place: where `roots` says (by its first row), else below the ones before it, centred
 * on the first, by whole grid vertices. A piece of which nothing shows takes no room.
 */
function stackPieces(rows, structure, at, symbols, roots, hidden) {
  const { parent } = structure;
  const root = rows.map((_, i) => ancestors(parent, i).at(-1));
  const starts = [...new Set(root.filter((_, i) => !hidden[i]))];
  const boxOf = (start) => bounds(rows.map((_, i) => i).filter((i) => root[i] === start).flatMap((i) => pointsOf(i, at, symbols)), MARGIN);
  const moved = new Map();
  let above = null;
  const under = (box, [x, y]) => {
    above = { centre: above?.centre ?? (box.left + box.right) / 2 + x * COS30, bottom: Math.max(above?.bottom ?? -Infinity, box.bottom + y / 2) };
  };
  for (const start of starts.filter((s) => roots?.has(s))) {
    moved.set(start, roots.get(start));
    under(boxOf(start), roots.get(start));
  }
  for (const start of starts.filter((s) => !moved.has(s))) {
    const box = boxOf(start);
    let by = [0, 0];
    if (above) {
      const x = Math.round((above.centre - (box.left + box.right) / 2) / COS30);
      let y = Math.ceil((above.bottom + PIECE_GAP - box.top) * 2 - 1e-9);
      if ((x + y) % 2 !== 0) y += 1;
      by = [x, y];
    }
    moved.set(start, by);
    under(box, by);
  }
  return at.map((p, i) => ({ start: add(p.start, moved.get(root[i]) ?? [0, 0]), end: add(p.end, moved.get(root[i]) ?? [0, 0]) }));
}

/**
 * Lay out a list.
 * @param {import('./pipe-list.js').PipeRow[]} rows
 * @param {{ squares?: (number|null)[], roots?: Map<number, number[]>|null, hidden?: boolean[] }} [options] `squares` are lengths set by hand, by
 *   row, in units of the row's direction. With `roots` the drawing is placed by hand: nothing is moved to keep things
 *   apart, and the piece that begins at row i starts at `roots.get(i)`, or below the others when it has no place.
 *   `hidden` rows keep their place among the rest, but have no pipes and symbols.
 * @returns {{ at: { start: number[], end: number[] }[], steps: number[], pipes: { path: number, rows: number[], direction: string,
 *   riser: boolean, start: number[], end: number[] }[], symbols: ReturnType<typeof symbolsOf>, structure: ReturnType<typeof pathsOf> }}
 */
export function layoutRows(rows, { squares = [], roots = null, hidden = [] } = {}) {
  const structure = pathsOf(rows);
  const pipes = straightPipes(rows, structure.paths);
  let steps;
  if (roots) {
    steps = stepsOf(rows, pipes);
    rows.forEach((row, i) => { if ((squares[i] ?? null) !== null) steps[i] = squares[i] * perUnit(row.direction); });
  } else steps = automaticSteps(rows, structure.parent, squares);
  const first = positions(rows, structure.parent, steps);
  const at = stackPieces(rows, structure, first, symbolsOf(rows, structure, first), roots, hidden);
  return {
    at, steps, structure, symbols: symbolsOf(rows, structure, at, hidden),
    // Where part of a straight pipe is hidden, what shows of it is drawn as pipes of their own.
    pipes: pipes.flatMap((p) => shownParts(p.rows, hidden).map((own) => ({ ...p, rows: own, start: at[own[0]].start, end: at[own.at(-1)].end }))),
  };
}
