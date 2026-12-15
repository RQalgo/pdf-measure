import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { buildIndex } from '../../js/snap/grid.js';
import { createQuery } from '../../js/snap/query.js';

/** Builds a query function over segments given as [x1, y1, x2, y2] rows. */
function setup(rows, { width = 1000, height = 1000 } = {}) {
  const index = buildIndex(Float32Array.from(rows.flat()), width, height);
  return createQuery(index);
}
const near = (actual, expected, tol = 1e-3) => assert.ok(Math.abs(actual - expected) <= tol, `${actual} is not within ${tol} of ${expected}`);

describe('snap kinds', () => {
  test('line: nearest point on a line under the cursor', () => {
    const q = setup([[100, 100, 400, 100]]);
    const hit = q(250, 102, 5);
    assert.equal(hit.kind, 'line');
    near(hit.x, 250);
    near(hit.y, 100);
  });

  test('nothing within the radius gives null', () => {
    const q = setup([[100, 100, 400, 100]]);
    assert.equal(q(250, 120, 5), null);
    assert.equal(setup([])(10, 10, 5), null);
  });

  test('end: a free segment end', () => {
    const q = setup([[100, 100, 400, 100]]);
    const hit = q(402, 103, 5);
    assert.deepEqual([hit.kind, hit.x, hit.y], ['end', 400, 100]);
  });

  test('end: a path corner of two long lines', () => {
    const q = setup([[100, 100, 400, 100], [400, 100, 400, 400]]);
    const hit = q(398, 102, 5);
    assert.deepEqual([hit.kind, hit.x, hit.y], ['end', 400, 100]);
  });

  test('end: a 45 degree corner still counts as a corner', () => {
    const q = setup([[100, 100, 400, 100], [400, 100, 600, 300]]);
    assert.equal(q(399, 102, 5).kind, 'end');
  });

  test('a smooth joint of two lines is not offered as an end, the line is', () => {
    const q = setup([[100, 100, 250, 100], [250, 100, 400, 100.5]]);
    const hit = q(250, 101, 5);
    assert.equal(hit.kind, 'line');
  });

  test('cross: two lines crossing, cursor off the point', () => {
    const q = setup([[100, 100, 400, 100], [250, 50, 250, 300]]);
    const hit = q(253, 97, 5);
    assert.deepEqual([hit.kind, hit.x, hit.y], ['cross', 250, 100]);
  });

  test('cross: a tee, where a line end touches another line', () => {
    const q = setup([[100, 100, 400, 100], [250, 100, 250, 300]]);
    const hit = q(251, 101.5, 5);
    assert.deepEqual([hit.kind, hit.x, hit.y], ['cross', 250, 100]);
  });

  test('cross: a line that stops just short or just past another still forms a tee', () => {
    const q = setup([[100, 100, 400, 100], [250, 100.2, 250, 300]]);
    const hit = q(251, 101.5, 5);
    assert.equal(hit.kind, 'cross');
    near(hit.y, 100, 0.01);
  });

  test('parallel lines never cross', () => {
    const q = setup([[100, 100, 400, 100], [100, 100.5, 400, 100.5]]);
    assert.notEqual(q(250, 100.2, 5).kind, 'cross');
  });
});

describe('snap priority', () => {
  test('a far end does not beat a line right under the cursor', () => {
    const q = setup([[100, 100, 400, 100]]);
    const hit = q(395.5, 100.1, 5); // the end is 4.5 away (0.9 radius), the line is 0.1 away
    assert.equal(hit.kind, 'line');
    near(hit.x, 395.5);
  });

  test('a near end beats a line when both are close', () => {
    const q = setup([[100, 100, 400, 100]]);
    assert.equal(q(399.5, 101, 5).kind, 'end');
    assert.equal(q(396.8, 100, 5).kind, 'end', 'even with the cursor exactly on the line, 0.64 radius from the end');
  });

  test('a corner is easier to catch than a free end', () => {
    const corner = setup([[100, 100, 400, 100], [400, 100, 400, 400]]);
    assert.equal(corner(396, 100, 5).kind, 'end'); // 0.8 radius away, exactly on the line
    const free = setup([[100, 100, 400, 100]]);
    assert.equal(free(396, 100, 5).kind, 'line');
  });

  test('the same behaviour at any scale (everything is judged against the radius)', () => {
    for (const k of [0.01, 1, 40]) {
      const q = setup([[100 * k, 100 * k, 400 * k, 100 * k], [250 * k, 100 * k, 250 * k, 300 * k]], { width: 1000 * k, height: 1000 * k });
      const hit = q(251 * k, 101.5 * k, 5 * k);
      assert.equal(hit.kind, 'cross');
      near(hit.x, 250 * k, 1e-3 * k);
    }
  });

  test('very short segments do not swamp a useful line', () => {
    // A hatch of 1 pt strokes around the cursor and one long line a bit further away.
    const rows = [[100, 100, 600, 100]];
    for (let i = 0; i < 20; i++) rows.push([200 + i * 0.4, 102.2, 200.6 + i * 0.4, 102.8]);
    const q = setup(rows);
    const hit = q(204, 102.4, 5);
    assert.equal(hit.kind, 'line');
    near(hit.y, 100);
  });

  test('a short segment is still found when nothing else is near', () => {
    const q = setup([[200, 100, 201, 100.5]]);
    assert.notEqual(q(200.5, 100.4, 5), null);
  });
});

describe('midlines', () => {
  const pipe = [[100, 100, 400, 100], [100, 103, 400, 103]];

  test('mid: between two near-parallel lines, no drawn centreline needed', () => {
    const q = setup(pipe);
    for (const dy of [-0.7, 0.4, 0.7]) {
      const hit = q(250, 101.5 + dy, 5);
      assert.equal(hit.kind, 'mid', `cursor offset ${dy}`);
      near(hit.x, 250);
      near(hit.y, 101.5);
    }
  });

  test('mid: a cursor right on a wall still takes the wall', () => {
    const q = setup(pipe);
    const hit = q(250, 100.05, 5);
    assert.equal(hit.kind, 'line');
    near(hit.y, 100);
  });

  test('mid follows slightly converging lines at the cursor position', () => {
    const q = setup([[100, 100, 400, 100], [100, 104, 400, 102]]);
    const hit = q(300, 102, 5); // the second line is at y = 104 - 2 * (300 - 100) / 300 = 102.67 there
    assert.equal(hit.kind, 'mid');
    near(hit.y, 101.33, 0.01);
  });

  test('no mid when the lines are too far apart for the radius, or nearly on top of each other', () => {
    assert.notEqual(setup([[100, 100, 400, 100], [100, 130, 400, 130]])(250, 115, 5)?.kind, 'mid');
    assert.notEqual(setup([[100, 100, 400, 100], [100, 100.3, 400, 100.3]])(250, 100.1, 5)?.kind, 'mid');
  });

  test('the spacing range follows the radius, not a fixed pipe size', () => {
    for (const [gap, R] of [[3, 5], [30, 50], [0.3, 0.5]]) {
      const q = setup([[100, 100, 400, 100], [100, 100 + gap, 400, 100 + gap]]);
      assert.equal(q(250, 100 + gap / 2 + gap * 0.2, R)?.kind, 'mid', `gap ${gap} radius ${R}`);
    }
  });

  test('no mid without overlap along the lines', () => {
    const q = setup([[100, 100, 200, 100], [300, 103, 400, 103]]);
    assert.notEqual(q(250, 101.5, 5)?.kind, 'mid');
  });

  test('a drawn centreline between two walls wins over the walls and over the computed midline', () => {
    const q = setup([[100, 100, 400, 100], [100, 103, 400, 103], [100, 101.5, 400, 101.5]]);
    for (const dy of [-0.8, 0, 0.9]) {
      const hit = q(250, 101.5 + dy, 5);
      assert.equal(hit.kind, 'line', `cursor offset ${dy}`);
      near(hit.y, 101.5);
    }
  });

  test('the centreline wins at its own end, not the wall corners', () => {
    const q = setup([[100, 100, 400, 100], [100, 103, 400, 103], [100, 101.5, 400, 101.5], [400, 100, 400, 103]]);
    const hit = q(401.5, 101.8, 5);
    near(hit.x, 400);
    near(hit.y, 101.5);
  });

  test('the corner of a double-line pipe without a centreline snaps to where the midlines meet', () => {
    // Horizontal pipe 100..400 at y 100..103 turning down at x 400..403.
    const q = setup([
      [100, 100, 403, 100], [100, 103, 400, 103],
      [403, 100, 403, 400], [400, 103, 400, 400],
    ]);
    const hit = q(401, 102, 5);
    assert.equal(hit.kind, 'cross');
    near(hit.x, 401.5, 0.05);
    near(hit.y, 101.5, 0.05);
  });
});

describe('the line under a hit', () => {
  test("'line' hits carry the segment, 'mid' hits the midline, other kinds none", () => {
    const q = setup([[100, 100, 400, 100], [100, 103, 400, 103], [250, 50, 250, 60]]);
    const mid = q(300, 101.6, 5);
    assert.equal(mid.kind, 'mid');
    near(mid.line.y1, 101.5);
    near(mid.line.y2, 101.5);
    near(mid.line.x1, 100, 0.01);
    near(mid.line.x2, 400, 0.01);
    const line = setup([[100, 100, 400, 100]])(250, 100.2, 5);
    assert.deepEqual(line.line, { x1: 100, y1: 100, x2: 400, y2: 100 });
    const end = setup([[100, 100, 400, 100]])(401, 100.5, 5);
    assert.equal(end.kind, 'end');
    assert.equal(end.line, undefined);
  });
});

describe('index', () => {
  test('lines far outside the page do not break the grid', () => {
    const q = setup([[-1e6, 500, 1e6, 500], [500, -1e6, 500, 1e6]]);
    const hit = q(502, 498, 5);
    assert.deepEqual([hit.kind, hit.x, hit.y], ['cross', 500, 500]);
  });

  test('lines that run along cell borders are found', () => {
    // A single segment gives 64 pt cells starting at -4, so y = 60 and x = 124 are cell borders.
    const q = setup([[0, 60, 900, 60], [124, 0, 124, 900]]);
    for (let x = 10; x < 900; x += 97) assert.ok(q(x, 61.5, 2), `x = ${x}`);
    for (let y = 10; y < 900; y += 97) assert.ok(q(125.5, y, 2), `y = ${y}`);
  });

  test('repeated queries give the same answer', () => {
    const q = setup([[100, 100, 400, 100], [250, 50, 250, 300]]);
    const a = q(253, 97, 5);
    for (let i = 0; i < 5; i++) assert.deepEqual(q(253, 97, 5), a);
  });
});

describe('a snap must never mislead', () => {
  const kinds = (hit) => hit && hit.kind;

  test('two separate pipes side by side: the empty gap gives no midline, the nearest wall wins', () => {
    // Walls of pipe 1 at y = 500 and 503, pipe 2 at 515 and 518 (the lines 500 and 515 are 15 apart and have nothing between).
    const q = setup([[100, 500, 1100, 500], [100, 515, 1100, 515]], { width: 2000, height: 2000 });
    const hit = q(600, 502, 10);
    assert.equal(hit.kind, 'line');
    near(hit.y, 500);
    const other = q(600, 513, 10);
    assert.equal(other.kind, 'line');
    near(other.y, 515);
    assert.equal(q(600, 507.5, 10).kind, 'mid', 'a pair this close, with ends lined up, is one pipe');
  });

  test('walls of different pipes, with a third line between them, never give a midline', () => {
    const q = setup([[100, 500, 1100, 500], [100, 530, 1100, 530], [100, 512, 1100, 512]]);
    for (const y of [505, 515, 520, 525]) assert.notEqual(kinds(q(600, y, 20)), 'mid', `y = ${y}`);
  });

  test('a cursor outside the two lines, or nearer to one line than to the midline, gets the line', () => {
    const q = setup([[100, 100, 400, 100], [100, 110, 400, 110]]);
    assert.equal(q(250, 96, 8).kind, 'line');
    assert.equal(q(250, 102, 8).kind, 'line'); // 2 from a wall, 3 from the midline
    assert.equal(q(250, 105, 8).kind, 'mid');
  });

  test('two lines that do not line up and are not joined to anything are not one pipe', () => {
    const q = setup([[100, 100, 400, 100], [180, 110, 330, 110]]);
    assert.notEqual(kinds(q(250, 105, 8)), 'mid');
  });

  test('walls joined at a corner (a mitred bend) are one pipe even when their ends do not line up', () => {
    // Outer walls y = 100 and x = 400; inner walls y = 110 and x = 390.
    const q = setup([[100, 100, 400, 100], [400, 100, 400, 400], [100, 110, 390, 110], [390, 110, 390, 400], [100, 100, 100, 110], [390, 400, 400, 400]]);
    const hit = q(250, 105.5, 8);
    assert.equal(hit.kind, 'mid');
    near(hit.y, 105);
    near(q(395.5, 250, 8).x, 395);
  });

  test('widely spaced repeated symbols are not a pipe', () => {
    // Small squares, 6 pt wide, in a column 30 pt apart: their edges are parallel and aligned, and far apart for their length.
    const rows = [];
    for (let k = 0; k < 8; k++) {
      const y = 100 + k * 30;
      rows.push([100, y, 106, y], [106, y, 106, y + 6], [106, y + 6, 100, y + 6], [100, y + 6, 100, y]);
    }
    const q = setup(rows);
    for (let k = 0; k < 7; k++) assert.notEqual(kinds(q(103, 100 + k * 30 + 18, 8)), 'mid', `gap ${k}`);
  });

  test('a short mark between the walls (text, a tick) also cancels the midline', () => {
    const q = setup([[100, 100, 400, 100], [100, 110, 400, 110], [260, 104, 260.4, 104.6]]);
    assert.notEqual(kinds(q(260, 105.3, 8)), 'mid');
    assert.equal(setup([[100, 100, 400, 100], [100, 110, 400, 110]])(260, 105.3, 8).kind, 'mid');
  });

  test('a wide pipe with a drawn centreline snaps to the centreline at any zoom, including 40 px walls', () => {
    for (const [width, R] of [[8, 5], [40, 10], [90, 10], [400, 100]]) {
      const q = setup([[100, 100, 900, 100], [100, 100 + width, 900, 100 + width], [100, 100 + width / 2, 900, 100 + width / 2]]);
      for (const f of [-0.15, 0, 0.12]) {
        const hit = q(500, 100 + width / 2 + f * R, R);
        assert.equal(hit.kind, 'line', `width ${width}, offset ${f}`);
        near(hit.y, 100 + width / 2, 1e-3);
      }
    }
  });

  test('a wide pipe without a centreline gives its midline from the far wall too', () => {
    const q = setup([[100, 100, 900, 100], [100, 134, 900, 134]]);
    const hit = q(500, 118, 10); // walls 18 and 16 away: the far wall is beyond one and a half radii
    assert.equal(hit.kind, 'mid');
    near(hit.y, 117);
  });
});

describe('work per query', () => {
  test('a very dense area far zoomed out is answered from a bounded number of segments', () => {
    const rows = [];
    for (let i = 0; i < 500000; i++) {
      const x = (i * 37) % 900, y = Math.floor(i / 550) % 900;
      rows.push([x, y, x + 3, y + ((i * 7) % 5)]);
    }
    rows.push([100, 500, 900, 500]);
    const q = setup(rows);
    const start = performance.now();
    for (let i = 0; i < 200; i++) q(100 + i * 3, 500 + (i % 7), 140);
    const per = (performance.now() - start) / 200;
    assert.ok(per < 2, `${per} ms per query`);
  });

  test('the nearest line is still found when the budget is used up far away', () => {
    const rows = [];
    for (let i = 0; i < 40000; i++) rows.push([300 + (i % 400), 300 + Math.floor(i / 400) * 2, 303 + (i % 400), 301 + Math.floor(i / 400) * 2]);
    rows.push([10, 10, 600, 10]);
    const q = setup(rows);
    const hit = q(300, 12, 140);
    assert.ok(hit);
    assert.equal(hit.kind, 'line');
    near(hit.y, 10);
  });
});

describe('a tee at a corner', () => {
  test('where a line ends on another line at a corner, the point is called an end, from every side', () => {
    // A long line, and a path that turns at a point on it: both chords end there.
    const q = setup([[500, 0, 500, 900], [440, 400, 500, 300], [500, 300, 500, 200], [400, 100, 600, 100], [400, 110, 600, 110], [400, 105, 600, 105]]);
    for (const [dx, dy] of [[-4, 4], [4, -4], [-4, -4], [4, 4]]) {
      const hit = q(500 + dx, 300 + dy, 10);
      assert.deepEqual([hit.kind, hit.x, hit.y], ['end', 500, 300], `cursor ${dx},${dy}`);
    }
  });
});
