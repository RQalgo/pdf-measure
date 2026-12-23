// Positions on the isometric grid.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { crosses } from '../../js/iso/labels.js';
import { STEPS, bounds, layoutRows, share, squaresFor, tankCorners, toSquares } from '../../js/iso/layout.js';
import { ORDINARY, listOf, randomLists } from './iso-helpers.mjs';

const steps = (layout) => layout.at.map((p, i) => [p.end[0] - p.start[0], p.end[1] - p.start[1], i]);
const onVertex = ([x, y]) => Number.isInteger(x) && Number.isInteger(y) && (x + y) % 2 === 0;

/** The box of the pipes and tanks of each floor, in squares. */
function floorBoxes(rows, layout) {
  const floors = new Map();
  rows.forEach((row, i) => {
    if (row.floor === 'Riser') return;
    const points = floors.get(row.floor) ?? [];
    points.push(layout.at[i].start, layout.at[i].end, ...layout.symbols.filter((s) => s.row === i && s.box).flatMap((s) => tankCorners(s.box)));
    floors.set(row.floor, points);
  });
  return [...floors].map(([floor, points]) => ({ floor, ...bounds(points) }));
}
const overlapping = (boxes) => boxes.flatMap((a, i) => boxes.slice(i + 1)
  .filter((b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom).map((b) => `${a.floor} and ${b.floor}`));

test('a straight pipe is as long as the root of its metres, shared among its rows by length', () => {
  assert.deepEqual([0.1, 1, 4, 9, 25].map(squaresFor), [1, 2, 3, 5, 8]);
  assert.deepEqual(share(8, [6, 1, 1]), [6, 1, 1]);
  assert.deepEqual(share(3, [100, 0.1, 0.1]), [1, 1, 1], 'at least one each');
  // 3 + 0 + 6 = 9 m is 5 squares: 2 and 3; the row of length 0 takes none.
  const rows = listOf('1,A,,E,3,100,Tee,S,', '2,A,,E,0,100,Tee,S,', '3,A,,E,6,100,,,');
  assert.deepEqual(layoutRows(rows).at.map((p) => p.end[0] - p.start[0]), [2, 0, 3]);
  // All blank: one square per row. A change of size starts another pipe.
  assert.deepEqual(layoutRows(listOf('1,A,,E,,100,,,', '2,A,,E,,100,,,', '3,A,,E,16,80,,,')).at.map((p) => p.end[0] - p.start[0]), [1, 1, 6]);
});

test('the directions on the grid, and every pipe ends on a vertex, also after diagonals', () => {
  for (const [name, [x, y]] of Object.entries(STEPS)) assert.equal((x + y) % 2 === 0, name !== 'NE' && name !== 'SW', name);
  const rows = ORDINARY.diagonals;
  const layout = layoutRows(rows);
  for (const p of layout.at) assert.ok(onVertex(p.start) && onVertex(p.end), JSON.stringify(p));
  for (const [dx, dy, i] of steps(layout)) {
    const [sx, sy] = STEPS[rows[i].direction];
    assert.ok(dx * sy === dy * sx && Math.sign(dx) === Math.sign(sx) && Math.sign(dy) === Math.sign(sy), rows[i].direction);
  }
  for (const list of randomLists(300)) for (const p of layoutRows(list).at) assert.ok(onVertex(p.start) && onVertex(p.end));
});

test('a riser is at least 4 squares and long enough for the floors not to overlap', () => {
  const up = listOf('1,B,,E,40,100,Elbow 90,,', '2,B,,S,40,100,Elbow 90,,', '3,Riser,,Up,3,100,Elbow 90,,', '4,L,,N,40,100,Elbow 90,,', '5,L,,W,40,100,,,');
  const down = up.map((r) => ({ ...r, direction: r.direction === 'Up' ? 'Down' : r.direction }));
  const three = [...up, ...listOf('6,Riser,,Up,3,100,Elbow 90,,', '7,R,,E,60,100,,,').map((r, i) => ({ ...r, from: i ? r.from : '' }))];
  for (const rows of [up, down, three, ORDINARY.tank, ORDINARY.booster, ORDINARY.floors]) {
    const layout = layoutRows(rows);
    assert.deepEqual(overlapping(floorBoxes(rows, layout)), []);
    for (const pipe of layout.pipes.filter((p) => p.riser)) assert.ok(Math.abs(pipe.end[1] - pipe.start[1]) >= 8);
  }
  // Two small floors need no more than the 4 squares.
  const small = layoutRows(listOf('1,B,,E,1,100,Elbow 90,,', '2,Riser,,Up,30,100,Elbow 90,,', '3,L,,E,1,100,,,'));
  assert.equal(small.at[1].start[1] - small.at[1].end[1], 8);
});

test('pieces that are not joined lie one below another, on the same grid', () => {
  const rows = ORDINARY.pieces;
  const layout = layoutRows(rows);
  const box = (from, to) => bounds(layout.at.slice(from, to).flatMap((p) => [p.start, p.end]));
  const [a, b, c] = [box(0, 2), box(2, 5), box(5, 8)];
  assert.ok(a.bottom < b.top && b.bottom < c.top, JSON.stringify([a, b, c]));
  for (const p of layout.at) assert.ok(onVertex(p.start));
  // A From that names a row which isn't there starts a new piece.
  const lone = layoutRows([{ ...rows[0], from: 'Start' }, { ...rows[1], no: 9, from: 77 }]);
  assert.deepEqual(lone.structure.parent, [null, null]);
});

test('a branch starts at its tee; a tee without a drawn branch gets a stub, or a dot along the pipe', () => {
  const rows = listOf('1,A,,E,4,100,Tee,N,', '2,A,,E,4,100,Tee,E,', '3,A,,E,4,100,Tee,,', '4,A,,S,4,100,,,1');
  const layout = layoutRows(rows);
  assert.deepEqual(layout.at[3].start, layout.at[0].end);
  assert.deepEqual(layout.symbols.map((s) => [s.type, s.row]), [['dot', 1], ['dot', 2]]);
  assert.deepEqual(layoutRows(rows.slice(0, 3)).symbols.map((s) => [s.type, s.row, s.direction]), [['stub', 0, 'N'], ['dot', 1, 'E'], ['dot', 2, 'E']]);
});

test('a fitting that would lie on another pipe is moved off it', () => {
  // East then south from a riser ends right on the riser in an isometric view.
  const rows = listOf('1,Riser,,Up,20,100,Tee,E,', '2,Riser,,Up,4,100,,,', '3,L,,E,4,50,Elbow 90,,1', '4,L,,S,4,50,Fitting,,');
  const layout = layoutRows(rows);
  const [x, y] = layout.at[3].end;
  assert.ok(x !== 0 || y < layout.at[1].end[1] || y > 0, `the fitting is at ${x},${y}, the riser at x 0`);
});

test('a tank stands off a side that can\u2019t be seen', () => {
  const tank = (line) => layoutRows(listOf(line)).symbols.find((s) => s.type === 'tank');
  // Leaving a tank northwards: the face met is the north one, so the box is 1.5 squares further south than face to face.
  const corners = tankCorners(tank('1,A,,N,5,100,,,Tank').box);
  assert.equal(Math.max(...corners.map((c) => c[0])), 1);
});

test('no pipe of another part runs across a tank', () => {
  const rows = ORDINARY.tank;
  const layout = layoutRows(rows);
  const tank = layout.symbols.find((s) => s.type === 'tank');
  const box = bounds(tankCorners(tank.box), -0.3);
  for (const pipe of layout.pipes.filter((p) => !p.rows.includes(tank.row))) {
    assert.ok(!crosses(toSquares(pipe.start), toSquares(pipe.end), box), `rows ${pipe.rows}`);
  }
});

test('rows that are not joined are laid out each as they would be alone', () => {
  const shape = (layout, from, to) => layout.at.slice(from, to).map((p) => [p.end[0] - p.start[0], p.end[1] - p.start[1]]);
  const lists = randomLists(60);
  for (let i = 0; i + 1 < lists.length; i += 2) {
    const [a, b] = [lists[i], lists[i + 1]];
    // The second list behind the first, its row numbers counted on.
    const after = b.map((row, k) => ({ ...row, no: a.length + k + 1, from: typeof row.from === 'number' ? row.from + a.length : row.from }));
    const both = layoutRows([...a.map((row, k) => ({ ...row, no: k + 1 })), ...after]);
    assert.deepEqual(shape(both, 0, a.length), shape(layoutRows(a), 0, a.length));
    assert.deepEqual(shape(both, a.length), shape(layoutRows(b), 0, b.length));
  }
});

test('a large tangled part is tidied only as far as a fixed amount of work goes, the same way every time', () => {
  const dirs = ['N', 'E', 'S', 'W', 'Up', 'N', 'E', 'Down'];
  let seed = 7;
  const next = (n) => { seed = (seed * 1103515245 + 12345) % 2147483648; return Math.floor((seed / 2147483648) * n); };
  const rows = Array.from({ length: 160 }, (_, i) => ({ no: i + 1, floor: 'A', route: 'R', direction: dirs[next(8)], length: 1 + next(4), dn: 100, end: '', branch: '', from: i ? '' : 'Start' }));
  const started = performance.now();
  const first = layoutRows(rows).steps;
  assert.ok(performance.now() - started < 600, 'tried for too long');
  // Drawn again from nothing: a row in another floor makes it another list to remember.
  assert.deepEqual(layoutRows(rows.map((r) => ({ ...r, floor: 'B' }))).steps, first);
});
