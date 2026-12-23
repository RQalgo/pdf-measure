// Where two drawn pipes cross on the paper without meeting, and which of the two is behind: it gets a gap there
// (docs/ISOMETRIC.md section 5). Pure.

import { STEPS } from './layout.js';

/** Half the width of a gap, and how near a pipe's own end there is none, in points. */
const GAP = 3;
const END_CLEAR = 2;

/**
 * How near the viewer the two ends of every row are. The view is from the south-east and above, so east, south and up
 * are near. Each set of joined rows is counted from its own start.
 */
function depthsOf(rows, parent, steps) {
  const out = [];
  rows.forEach((row, i) => {
    const [x, y] = STEPS[row.direction];
    const start = parent[i] === null ? 0 : out[parent[i]].end;
    out.push({ start, end: start + (x ? y : -y / 2) * steps[i], root: parent[i] === null ? i : out[parent[i]].root });
  });
  return out;
}

/** The points that pipes can meet at: the ends of its rows, where a row without length is at the point it starts at. */
function jointsOf(pipe, parent, steps) {
  const place = (i) => (steps[i] ? i : startOf(i));
  const startOf = (i) => (parent[i] === null ? -1 - i : place(parent[i]));
  return new Set([startOf(pipe.rows[0]), ...pipe.rows.map(place)]);
}

/**
 * @param {{ rows: number[], a: number[], b: number[] }[]} pipes the straight pipes that are drawn, `a` to `b` on the sheet
 * @param {import('./pipe-list.js').PipeRow[]} rows
 * @param {(number|null)[]} parent the row each row goes on from
 * @param {number[]} steps grid steps of every row
 * @returns {{ gaps: number[][], over: number[][] }[]} for each pipe, stretches in points from `a`: where it is broken
 *   for passing behind, and where it passes in front of a break
 */
export function crossingsOf(pipes, rows, parent, steps) {
  const depths = depthsOf(rows, parent, steps);
  const lines = pipes.map((p, i) => {
    const [dx, dy] = [p.b[0] - p.a[0], p.b[1] - p.a[1]];
    return {
      i, a: p.a, dx, dy, joints: jointsOf(p, parent, steps), length: Math.hypot(dx, dy), from: depths[p.rows[0]].start, to: depths[p.rows.at(-1)].end, root: depths[p.rows[0]].root,
      left: Math.min(p.a[0], p.b[0]), right: Math.max(p.a[0], p.b[0]), top: Math.min(p.a[1], p.b[1]), bottom: Math.max(p.a[1], p.b[1]),
    };
  }).sort((p, q) => p.left - q.left);
  const out = pipes.map(() => ({ gaps: [], over: [] }));
  const clear = (line, t) => t * line.length > END_CLEAR && (1 - t) * line.length > END_CLEAR;
  const reaches = (line, t) => t * line.length > -0.05 && (1 - t) * line.length > -0.05;
  const around = (line, t) => [Math.max(END_CLEAR, t * line.length - GAP), Math.min(line.length - END_CLEAR, t * line.length + GAP)];
  // From left to right, so each pipe is only tried against those that reach as far as where it starts.
  for (let k = 0; k < lines.length; k++) {
    const p = lines[k];
    for (let m = k + 1; m < lines.length && lines[m].left <= p.right; m++) {
      const q = lines[m];
      if (q.top > p.bottom || q.bottom < p.top) continue;
      const cross = p.dx * q.dy - p.dy * q.dx;
      // Along each other, they don't cross.
      if (Math.abs(cross) < 1e-6 * p.length * q.length) continue;
      // Two straight pipes with a point in common meet there and nowhere else.
      if ([...p.joints].some((joint) => q.joints.has(joint))) continue;
      const [ex, ey] = [q.a[0] - p.a[0], q.a[1] - p.a[1]];
      const t = (ex * q.dy - ey * q.dx) / cross;
      const u = (ex * p.dy - ey * p.dx) / cross;
      if (!reaches(p, t) || !reaches(q, u)) continue;
      // Parts that are not joined have no depth in common: the later one is in front, as it is where both are as near.
      let nearer = q.root === p.root ? (q.from + (q.to - q.from) * u) - (p.from + (p.to - p.from) * t) : q.root - p.root;
      if (Math.abs(nearer) < 1e-6) nearer = q.i - p.i;
      const [behind, at, front, where] = nearer > 0 ? [p, t, q, u] : [q, u, p, t];
      // The one in front may have a corner or joint of its own right there; only the one behind has to be clear of its ends.
      if (!clear(behind, at)) continue;
      out[behind.i].gaps.push(around(behind, at));
      out[front.i].over.push(around(front, where));
    }
  }
  return out;
}

/** The stretches of the pipe from `a` to `b` that are left to draw beside its gaps, as pairs of points. */
export function broken(a, b, gaps) {
  if (!gaps.length) return [[a, b]];
  const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const at = (d) => [a[0] + ((b[0] - a[0]) * d) / length, a[1] + ((b[1] - a[1]) * d) / length];
  const out = [];
  let from = 0;
  for (const [start, end] of [...gaps].sort((x, y) => x[0] - y[0])) {
    if (start > from) out.push([at(from), at(start)]);
    from = Math.max(from, end);
  }
  if (from < length) out.push([at(from), b]);
  return out;
}
