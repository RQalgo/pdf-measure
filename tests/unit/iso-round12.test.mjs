// Round 12: stubs at tees under reversing, letters for files in route names, a point moved freely and the placing of labels.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addRows, freeze, movePoint, newState, removePiece, renameRoute, reverse, rowsOf } from '../../js/iso/model.js';
import { fileLetters, namesItsPage, sourceText } from '../../js/iso/route-names.js';
import { layoutRows } from '../../js/iso/layout.js';
import { crosses, placeLabels } from '../../js/iso/labels.js';
import { buildSheet } from '../../js/iso/sheet.js';
import { drawingOf } from '../../js/iso/model-base.js';
import { readPipeList } from '../../js/iso/pipe-list.js';
import { writePipeList } from '../csv.mjs';
import { listOf, randomLists } from './iso-helpers.mjs';

const load = (...lines) => addRows(newState(), listOf(...lines), 'a.csv');

/** Every pipe as its two points, whichever way it runs: joined routes on a tee stay where they are. */
function pipesOf(state) {
  const { rows, squares, roots } = drawingOf(state);
  return layoutRows(rows, { squares, roots }).at.map(({ start, end }) => [String(start), String(end)].sort().join(' ')).sort();
}

/** The stubs and dots of a sheet, by where they are; a dot has no way. */
function marks(state) {
  const { rows, squares, roots } = drawingOf(state);
  return layoutRows(rows, { squares, roots }).symbols.filter((s) => s.type === 'stub' || s.type === 'dot')
    .map((s) => `${s.type} ${s.at}${s.type === 'stub' ? ` ${s.direction}` : ''}`).sort();
}

test('a branch straight on where the route turns at a tee is a stub, either way the flow goes', () => {
  const state = freeze(load('1,A,P,N,4,100,Tee,N,Start', '2,A,P,E,4,100,,,'));
  assert.equal(marks(state).length, 1);
  assert.match(marks(state)[0], /^stub .* N$/);
  assert.deepEqual(marks(reverse(state, state.pieces[0].id).state), marks(state));
});

test('a branch back along the pipe or the way the route goes on is a dot; at a free end straight on is a stub', () => {
  const type = (...lines) => marks(load(...lines))[0].split(' ')[0];
  assert.equal(type('1,A,P,N,4,100,Tee,S,Start', '2,A,P,E,4,100,,,'), 'dot');
  assert.equal(type('1,A,P,N,4,100,Tee,E,Start', '2,A,P,E,4,100,,,'), 'dot');
  assert.equal(type('1,A,P,N,4,100,Tee,,Start', '2,A,P,E,4,100,,,'), 'dot');
  assert.equal(type('1,A,P,N,4,100,Tee,N,Start'), 'stub');
});

test('reversing any route leaves the same stubs and dots at the same places', () => {
  let tried = 0;
  for (const list of randomLists(1200, 12)) {
    // One floor and one name, so that routes are long and have tees at their corners.
    const rows = list.map((row) => (row.floor === 'Riser' ? row : { ...row, floor: 'B1', route: '' }));
    if (readPipeList(writePipeList(rows)).errors.length) continue;
    const state = freeze(addRows(newState(), rows, 'a.csv'));
    for (const piece of state.pieces) {
      const out = reverse(state, piece.id);
      if (out.message || !marks(state).length) continue;
      tried += 1;
      assert.deepEqual(marks(out.state), marks(state), `${piece.id}\n${writePipeList(rowsOf(state).rows)}`);
      assert.deepEqual(pipesOf(out.state), pipesOf(state), piece.id);
    }
  }
  assert.ok(tried > 100, `only ${tried}`);
});

// ------------------------------------------------------------------ letters for files

const one = (name = 'Route 1') => listOf(`1,A,${name},N,2,50,,,Start`);
const add = (state, source, name) => addRows(state, one(name), source);
const names = (state) => state.pieces.map((p) => p.name);
const letters = (state) => [...fileLetters(state.pieces)].map(([file, letter]) => `${letter}=${file}`);

test('a file has one letter on the whole sheet, in the order in which the files came', () => {
  let state = add(newState(), 'x.csv', 'Route 2');
  state = add(state, 'y.csv');
  state = add(state, 'z.csv');
  assert.deepEqual(names(state), ['Route 2', 'Route 1 (A)', 'Route 1 (B)']);
  // x comes later into a clash, and takes the first letter that is free.
  state = add(state, 'x.csv', 'Route 1');
  assert.deepEqual(names(state), ['Route 2', 'Route 1 (A)', 'Route 1 (B)', 'Route 1 (C)']);
  // In another group a file keeps its letter.
  state = add(add(state, 'z.csv', 'Route 7'), 'y.csv', 'Route 7');
  assert.deepEqual(names(state).slice(-2), ['Route 7 (B)', 'Route 7 (A)']);
  assert.deepEqual(letters(state), ['A=y.csv', 'B=z.csv', 'C=x.csv']);
});

test('a file keeps its letter when others are removed, and no two files share one', () => {
  let state = add(add(add(newState(), 'x.csv'), 'y.csv'), 'z.csv');
  state = removePiece(state, state.pieces[0].id);
  state = add(state, 'w.csv');
  assert.deepEqual(names(state), ['Route 1 (B)', 'Route 1 (C)', 'Route 1 (A)']);
  assert.equal(new Set(fileLetters(state.pieces).values()).size, 3);
});

test('typed names give no letter', () => {
  let state = add(newState(), 'x.csv', 'Route 1 (A)');
  state = add(add(state, 'y.csv'), 'z.csv');
  assert.deepEqual(names(state), ['Route 1 (A)', 'Route 1 (A)', 'Route 1 (B)']);
  assert.deepEqual(letters(state), ['A=y.csv', 'B=z.csv']);
  state = renameRoute(state, state.pieces[1].id, 'Route 1 (Q)');
  assert.deepEqual(letters(state), ['B=z.csv']);
});

test('after Z comes AA', () => {
  let state = newState();
  for (let k = 0; k < 28; k++) state = add(state, `file ${k}.csv`);
  assert.deepEqual(names(state).slice(25), ['Route 1 (Z)', 'Route 1 (AA)', 'Route 1 (AB)']);
});

test('an older long name stays as loaded until its group is renamed by a load', () => {
  let state = add(add(newState(), 'Roof.csv'), 'GF.csv');
  const old = { ...state, pieces: state.pieces.map((p, i) => ({ ...p, name: ['Route 1 (Roof)', 'Route 1 (GF)'][i] })) };
  assert.deepEqual(letters(old), []);
  assert.deepEqual(names(add(old, 'Roof.csv', 'Route 5')), ['Route 1 (Roof)', 'Route 1 (GF)', 'Route 5']);
  assert.deepEqual(names(add(old, 'Plant.csv')), ['Route 1 (A)', 'Route 1 (B)', 'Route 1 (C)']);
});

test('the grey line says the file\u2019s letter; a name with the page says its source where there is one file', () => {
  const state = add(add(newState(), 'Plan.pdf, page 1'), 'Plant.pdf, page 2');
  assert.deepEqual(sourceText('Plan.pdf, page 1', fileLetters(state.pieces), (s) => s), { text: 'A: Plan.pdf, page 1', title: 'A: Plan.pdf, page 1' });
  const pages = add(add(newState(), 'Plan.pdf, page 1'), 'Plan.pdf, page 2');
  assert.deepEqual(pages.pieces.map(namesItsPage), [true, true]);
  assert.equal(namesItsPage(add(newState(), 'Plan.pdf, page 1').pieces[0]), false);
  assert.deepEqual(state.pieces.map(namesItsPage), [false, false]);
});

// ------------------------------------------------------------------ a point moved freely

/** A drawing placed by hand, every pipe with the squares given. */
function drawnBy(squares, ...lines) {
  const state = freeze(load(...lines));
  let k = 0;
  return { ...state, pieces: state.pieces.map((p) => ({ ...p, pipes: p.pipes.map((x) => ({ ...x, squares: squares[k++] })) })) };
}
const shape = (state) => state.pieces.flatMap((p) => p.pipes.map((x) => `${x.direction}${x.squares}`)).join(' ');
const end = (state, k) => ({ pipe: state.pieces.flatMap((p) => p.pipes)[k].id, at: 'end' });

test('pipes stretch, and the rest stays where nothing is passed on', () => {
  const state = drawnBy([4, 3, 5], '1,A,P,N,4,100,,,Start', '2,A,P,E,3,100,,,', '3,A,P,N,5,100,,,');
  const [x, y] = Object.values(state.placed.roots)[0];
  const moved = (out) => { const [a, b] = Object.values(out.state.placed.roots)[0]; return [a - x, b - y]; };
  // The first corner: the pipe before takes the north part, the one after the east part, and each passes the other on.
  const out = movePoint(state, end(state, 0), [2, 1]);
  assert.equal(out.ok, true);
  assert.equal(shape(out.state), 'N6 E2 N3');
  assert.deepEqual(moved(out), [1, 1]);
  // Straight up the sheet of the first pipe nothing reaches its start.
  assert.deepEqual(moved(movePoint(state, end(state, 0), [2, 0])), [0, 0]);
  const start = movePoint(state, { pipe: state.pieces[0].pipes[0].id, at: 'start' }, [1, 2]);
  assert.equal(shape(start.state), 'N3 E1 N5');
  assert.deepEqual(moved(start), [3, 1]);
});

test('a pipe turns round, but pushes what is beyond it where it would have no length or lie on another pipe or branch', () => {
  const line = drawnBy([4, 3], '1,A,P,N,4,100,,,Start', '2,A,P,E,3,100,,,');
  assert.equal(shape(movePoint(line, end(line, 0), [-6, 0]).state), 'S2 E3');
  assert.deepEqual(movePoint(line, end(line, 0), [700, 0]), { state: line, ok: false });
  // No length left: it stays one square long and its start goes along.
  const [[x, y]] = Object.values(line.placed.roots);
  const none = movePoint(line, end(line, 0), [-4, 0]);
  assert.equal(shape(none.state), 'N1 E3');
  assert.deepEqual(Object.values(none.state.placed.roots), [[x - 1, y + 1]]);
  // Turned round, the second pipe would lie on the first: the joint between them is a tee with a branch to the west.
  const back = drawnBy([4, 3], '1,A,P,E,4,100,Tee,,Start', '2,A,P,E,3,100,,,');
  assert.equal(shape(movePoint(back, end(back, 1), [0, -5]).state), 'E1 E1');
  const tee = drawnBy([4, 3], '1,A,P,N,4,100,Tee,W,Start', '2,A,P,E,3,100,,,');
  assert.equal(shape(movePoint(tee, end(tee, 1), [0, -5]).state), 'N4 E1');
  const other = drawnBy([4, 3], '1,A,P,N,4,100,Tee,N,Start', '2,A,P,E,3,100,,,');
  assert.equal(shape(movePoint(other, end(other, 1), [0, -5]).state), 'N4 W2');
});

test('a turn that would change what an elbow is, beside a 45 degree pipe, is not done', () => {
  const state = drawnBy([4, 2], '1,A,P,N,4,100,,,Start', '2,A,P,NE,3,100,,,');
  assert.equal(shape(movePoint(state, end(state, 0), [-6, 0]).state), 'N1 NE2');
  assert.equal(shape(movePoint(state, end(state, 0), [-2, 0]).state), 'N2 NE2');
});

test('a click where it was changes nothing, and a pipe drawn with no length passes the move on', () => {
  const state = load('1,A,P,N,4,100,,,Start', '2,A,P,E,0,100,,,');
  assert.equal(movePoint(state, end(state, 0), [0, 0]).state, state);
  const out = movePoint(state, end(state, 1), [0, 3]);
  assert.equal(out.ok, true);
  assert.equal(out.state.pieces[0].pipes[1].squares, null);
});

// ------------------------------------------------------------------ labels

const overlapArea = (a, b) => Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left)) * Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));

const boxAt = (x, y, w, h) => ({ left: x - w / 2, right: x + w / 2, top: y - h / 2, bottom: y + h / 2 });

/** Places to try beside a point, nearest first. */
function aroundPoint({ at: [x, y], w, h }) {
  const out = [];
  for (const gap of [6, 10, 15, 23, 33]) {
    for (const [dx, dy] of [[1, -1], [-1, -1], [1, 1], [-1, 1], [1, 0], [-1, 0], [0, -1], [0, 1]]) {
      out.push({ box: boxAt(x + dx * (w / 2 + gap * (dy ? 0.6 : 1)), y + dy * (h / 2 + gap * (dx ? 0.6 : 1)), w, h), far: gap });
    }
  }
  return out;
}

/** Places to try beside a pipe: along both sides, the middle first. */
function besidePipe({ a, b, w, h }) {
  const length = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  const normal = [-(b[1] - a[1]) / length, (b[0] - a[0]) / length];
  // Upright pipes are labelled on the right first, sloping ones above.
  const first = Math.abs(normal[1]) < 1e-6 ? Math.sign(normal[0]) : -Math.sign(normal[1]);
  const reach = (Math.abs(normal[0]) * w + Math.abs(normal[1]) * h) / 2;
  const out = [];
  for (const gap of [1.5, 5, 10, 18]) {
    for (const t of [0.5, 0.35, 0.65, 0.2, 0.8, 0.08, 0.92]) {
      for (const side of [first, -first]) {
        const d = side * (reach + gap);
        out.push({ box: boxAt(a[0] + (b[0] - a[0]) * t + normal[0] * d, a[1] + (b[1] - a[1]) * t + normal[1] * d, w, h), far: gap + Math.abs(t - 0.5) * 8 });
      }
    }
  }
  // For a pipe too crowded to be labelled beside itself (short, in a corner, by a tank): beyond its ends, on its line and
  // beside it, and further off. These cost more than every place above that is free.
  const along = [(b[0] - a[0]) / length, (b[1] - a[1]) / length];
  const half = (Math.abs(along[0]) * w + Math.abs(along[1]) * h) / 2;
  for (const past of [2, 10, 20, 32]) {
    for (const [end, way] of [[a, -1], [b, 1]]) {
      for (const d of [0, first * (reach + 2), -first * (reach + 2)]) {
        const d2 = way * (half + past);
        out.push({ box: boxAt(end[0] + along[0] * d2 + normal[0] * d, end[1] + along[1] * d2 + normal[1] * d, w, h), far: 22 + past + (d ? 1 : 0) });
      }
    }
  }
  for (const gap of [26, 36, 48]) {
    for (const t of [0.5, 0.2, 0.8]) {
      for (const side of [first, -first]) {
        const d = side * (reach + gap);
        out.push({ box: boxAt(a[0] + (b[0] - a[0]) * t + normal[0] * d, a[1] + (b[1] - a[1]) * t + normal[1] * d, w, h), far: 22 + gap });
      }
    }
  }
  return out;
}

/** `placeLabels` as it was before it looked only at what is near: the outcome has to stay exactly this. */
function placeAll(labels, { segments, boxes, area }) {
  const taken = labels.filter((l) => l.fixed).map((l) => l.fixed);
  // The box of each segment: most are nowhere near a label, and this says so without the exact test.
  const reach = segments.map(([p, q]) => ({
    p, q, left: Math.min(p[0], q[0]), right: Math.max(p[0], q[0]), top: Math.min(p[1], q[1]), bottom: Math.max(p[1], q[1]),
  }));
  return labels.map((label) => {
    if (label.fixed) return { box: label.fixed, clear: true };
    let best = null;
    for (const { box, far } of label.at ? aroundPoint(label) : besidePipe(label)) {
      // A place costs at least how far off it is.
      if (best && far >= best.cost - 1e-9) continue;
      const outside = label.w * label.h - overlapArea(box, area);
      let hits = 0;
      for (const s of reach) {
        if (s.right >= box.left && s.left <= box.right && s.bottom >= box.top && s.top <= box.bottom && crosses(s.p, s.q, box)) hits += 1;
      }
      let covered = 0;
      for (const other of boxes) covered += overlapArea(box, other);
      let onLabel = 0;
      // A little air between labels, so two lengths don't read as one.
      for (const other of taken) onLabel += overlapArea(box, { left: other.left - 3, right: other.right + 3, top: other.top - 1, bottom: other.bottom + 1 });
      const clash = (outside > 0.5 ? 1e6 + outside * 100 : 0) + (onLabel > 0.5 ? 2000 + onLabel * 10 : 0) + hits * 500 + (covered > 0.5 ? 300 + covered : 0);
      const cost = clash + far;
      if (!best || cost < best.cost - 1e-9) best = { box, cost, clear: clash === 0 };
    }
    taken.push(best.box);
    return { box: best.box, clear: best.clear };
  });
}

function random(seed) {
  let state = seed;
  return () => { state = (state * 1103515245 + 12345) % 2147483648; return state / 2147483648; };
}

test('labels are placed exactly as before, on the sheets of the random lists', () => {
  const rnd = random(3);
  let [placed, unclear] = [0, 0];
  for (const [n, rows] of randomLists(300, 5).entries()) {
    const sheet = buildSheet(rows);
    // Every third list is put together with others, so that there are crowded sheets too.
    const around = n % 3 ? [] : randomLists(3, n + 1).flatMap((more) => buildSheet(more).segments);
    const labels = sheet.labels.map((l) => {
      const [w, h] = [l.box.right - l.box.left, l.box.bottom - l.box.top];
      const [from, to, t] = l.anchor;
      const label = t === 0.5 ? { w, h, a: sheet.ends[from].a, b: sheet.ends[to].b } : { w, h, at: l.at };
      return rnd() < 0.05 ? { ...label, fixed: l.box } : label;
    });
    const spot = () => {
      const [x, y] = [rnd() * 560, rnd() * 700];
      return { left: x, top: y, right: x + rnd() * 40, bottom: y + rnd() * 40 };
    };
    const given = { segments: [...sheet.segments, ...around], boxes: Array.from({ length: Math.floor(rnd() * 30) }, spot), area: sheet.area };
    const now = placeLabels(labels, given);
    assert.deepEqual(now, placeAll(labels, given), `list ${n}`);
    placed += now.length;
    unclear += now.filter((p) => !p.clear).length;
  }
  assert.ok(placed > 2000 && unclear > 20, `${placed} ${unclear}`);
});
