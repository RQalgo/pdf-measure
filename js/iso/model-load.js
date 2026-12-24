// Pipe-list rows -> pieces and floors of a state (docs/ISOMETRIC.md section 2). Pure.

import { ids, keepKinds, routeName, settle } from './model-base.js';
import { isRiser, pathsOf } from './paths.js';
import { endKinds } from './pipe-list.js';
import { nameApart } from './route-names.js';

const vertical = (direction) => direction === 'Up' || direction === 'Down';
const same = (a, b) => a.toLowerCase() === b.toLowerCase();

/** The floor a row names; none for a blank one, for what PDF Measure writes ("Page 3") and for a level pipe of "Riser". */
function floorName(row) {
  const name = row.floor.trim();
  return !name || isRiser(row) || /^page \d+$/i.test(name) ? null : name;
}

/**
 * Cuts the rows into pieces where the row is or isn't a riser, the floor changes or the route name changes, and where a
 * branch starts. A floor change without a riser row gets a riser of unknown length.
 */
function cut(rows, source, take) {
  const { parent } = pathsOf(rows);
  const pieces = [];
  const pieceAt = []; // row -> { piece, pipe, group, route }
  const added = []; // risers put in: { piece, below, above, pipe, row }
  rows.forEach((row, i) => {
    const up = parent[i] === null ? null : pieceAt[parent[i]];
    const riser = isRiser(row) && vertical(row.direction);
    const floor = riser ? null : floorName(row);
    const route = row.route || (up ? up.route : '');
    const direct = up && !riser && up.piece.kind === 'route';
    const newFloor = Boolean(direct && floor && up.group.floor && !same(floor, up.group.floor));
    const renamed = Boolean(direct && up.route && route && up.route !== route);
    const goesOn = up && row.from === '' && riser === (up.piece.kind === 'riser') && !newFloor && !renamed;
    const pipe = {
      id: take('p'), direction: row.direction, length: row.length, dn: row.dn, end: row.end, branch: row.branch, squares: null,
    };
    let piece = up?.piece;
    let group = up?.group;
    if (!goesOn) {
      let from = up ? { pipe: up.pipe.id } : null;
      group = direct && !newFloor ? up.group : { floor: null };
      if (newFloor) {
        const link = { id: take('p'), direction: 'Up', length: null, dn: up.pipe.dn, end: '', branch: '', squares: null };
        const made = { id: take('r'), kind: 'riser', name: '', floor: null, source, start: 'Start', from, pipes: [link] };
        pieces.push(made);
        added.push({ piece: made, below: up.group, above: group, pipe: up.pipe, row });
        from = { pipe: link.id };
      }
      const start = !up && (row.from === 'Pump' || row.from === 'Tank') ? row.from : 'Start';
      piece = { id: take('r'), kind: riser ? 'riser' : 'route', name: '', floor: null, source, start, from, pipes: [] };
      pieces.push(piece);
    }
    if (floor) group.floor ??= floor;
    if (piece.kind === 'route' && route) piece.name ||= route;
    piece.pipes.push(pipe);
    pieceAt.push({ piece, pipe, group, route });
  });
  return { pieces, pieceAt, added };
}

/** Pairs of floor names, [lower, upper], that the riser rows of the list speak of. */
function ordersOf(pieces, groupOf, added) {
  const real = new Set(pieces.filter((p) => p.kind === 'riser' && !added.some((a) => a.piece === p)));
  const owner = new Map(pieces.flatMap((p) => p.pipes.map((pipe) => [pipe.id, p])));
  const out = [];
  for (const riser of real) {
    const before = riser.from ? owner.get(riser.from.pipe) : null;
    const onIt = riser.pipes.flatMap((pipe) => pieces.filter((p) => p.kind === 'route' && p.from?.pipe === pipe.id));
    const names = [before?.kind === 'route' ? before : null, ...onIt].filter(Boolean).map((p) => groupOf.get(p).floor).filter(Boolean);
    const up = riser.pipes[0].direction === 'Up';
    for (let i = 1; i < names.length; i++) {
      if (!same(names[i - 1], names[i])) out.push(up ? [names[i - 1], names[i]] : [names[i], names[i - 1]]);
    }
  }
  return out;
}

/** The floors with the new names put in: right above or below the floor a riser joins them to, else on top. */
function addFloors(floors, names, orders, take) {
  const out = [...floors];
  const at = (name) => out.findIndex((f) => same(f.name, name));
  const waiting = names.filter((name, i) => at(name) < 0 && names.findIndex((n) => same(n, name)) === i);
  const put = (name, index) => {
    out.splice(index, 0, { id: take('f'), name, ffl: null });
    waiting.splice(waiting.findIndex((n) => same(n, name)), 1);
  };
  while (waiting.length) {
    const link = orders.find(([low, high]) => (at(low) < 0) !== (at(high) < 0));
    if (!link) put(waiting[0], out.length);
    else if (at(link[0]) >= 0) put(waiting.find((n) => same(n, link[1])), at(link[0]) + 1);
    else put(waiting.find((n) => same(n, link[0])), at(link[1]));
  }
  return out;
}

/**
 * Adds a pipe list to the sheet, as pieces of their own.
 * @param {import('./model-base.js').State} state
 * @param {import('./pipe-list.js').PipeRow[]} rows as `readPipeList` or `pipeRows` give them
 * @param {string} source where they came from, for a tooltip and for grouping
 * @param {string[]} [messages] what else there is to tell about them
 * @returns {import('./model-base.js').State}
 */
export function addRows(state, rows, source, messages = []) {
  const made = ids(state);
  const { pieces, pieceAt, added } = cut(rows, source, made.take);
  const groupOf = new Map(pieceAt.map((x) => [x.piece, x.group]));
  const names = pieceAt.map((x) => x.group.floor).filter(Boolean);
  // The empty floor of a new sheet gives way to a list that has floors of its own.
  const spare = names.length && untouched(state);
  const floors = addFloors(spare ? [] : state.floors, names, ordersOf(pieces, groupOf, added), made.take);
  const hidden = spare ? state.hidden.filter((id) => id !== spare.id) : state.hidden;
  const floorId = (name) => floors.find((f) => name && same(f.name, name))?.id ?? null;
  for (const piece of pieces) {
    if (piece.kind !== 'route') continue;
    piece.floor = floorId(groupOf.get(piece).floor);
    piece.name ||= routeName(pieces);
  }
  const named = nameApart(state.pieces, pieces, source);
  const at = (name) => floors.findIndex((f) => same(f.name, name));
  const notes = messages.map((text) => ({ text, piece: null }));
  for (const { piece, below, above, row } of added) {
    if (at(above.floor) < at(below.floor)) piece.pipes[0].direction = 'Down';
    const line = row.line ?? row.no;
    notes.push({ text: `Row ${line}: ${above.floor} follows ${below.floor} without a riser, so one without a length was added`, piece: piece.id });
  }
  const out = { ...state, floors, hidden, pieces: named, notes: [...state.notes, ...notes], nextId: made.next };

  // Each end counts what it counted in the list, except where a riser was put in next to it.
  const beside = new Set(added.map((a) => a.pipe));
  const counted = endKinds(rows);
  const wanted = new Map();
  pieceAt.forEach(({ pipe }, i) => {
    if (!beside.has(pipe) || (pipe.end !== '' && pipe.end !== 'Tee')) wanted.set(pipe.id, counted[i]);
  });
  // In a hand-placed drawing the new parts get places of their own, so that later edits don't move them about.
  return settle(state, keepKinds(out, wanted));
}

/** The only floor of the sheet when it is still as a new sheet has it: "Floor 1", no level, no routes. */
function untouched({ floors, pieces }) {
  const [floor] = floors;
  const spare = floors.length === 1 && floor.name === 'Floor 1' && floor.ffl === null && !pieces.some((p) => p.floor === floor.id);
  return spare ? floor : null;
}
