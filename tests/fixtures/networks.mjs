// Invented pipe networks for the auto-trace tests: the same main with branches drawn as single lines or, as seen from above, with two walls.
// The centrelines are known, so a trace can be scored.

import { createSheet } from './pipework.mjs';

/** Numbers that look random and are the same every time. */
export function numbers(seed) {
  let s = seed * 7919;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

/**
 * A main that may turn at its end, with two to four branches of which some turn as well.
 * @returns {{ points: [number, number][], width: number }[]}
 */
export function network(random, x0, y0, wide, high, width) {
  const y = y0 + high * (0.35 + 0.3 * random()), x1 = x0 + wide;
  const turns = random() < 0.6;
  const end = turns ? y0 + (random() < 0.5 ? 0 : high) : y;
  const pipes = [{ points: turns ? [[x0, y], [x1, y], [x1, end]] : [[x0, y], [x1, y]], width }];
  const count = 2 + Math.floor(random() * 3);
  const apart = wide / (count + 0.5);
  for (let k = 0; k < count; k++) {
    const x = x0 + apart * (k + 0.6);
    const way = turns ? (end < y ? 1 : -1) : random() < 0.5 ? 1 : -1;
    const its = Math.max(2, width * (random() < 0.5 ? 1 : 0.6));
    const tip = y + way * Math.max(3.2 * width, high * (0.2 + 0.2 * random()));
    const points = [[x, y], [x, tip]];
    if (random() < 0.5) points.push([x + apart * 0.45 * (random() < 0.5 ? 1 : -1), tip]);
    pipes.push({ points, width: its });
  }
  return pipes;
}

const segmentsOf = ({ points, width }) => points.slice(1).map((b, i) => ({ a: points[i], b, h: width / 2, first: i === 0, last: i === points.length - 2 }));

/** The rectangle a straight piece covers; at a bend it goes on to the outside of the corner. */
function rectOf({ a, b, h, first, last }) {
  const level = a[1] === b[1], k = level ? 0 : 1;
  const [from, to] = a[k] < b[k] ? [first ? 0 : h, last ? 0 : h] : [last ? 0 : h, first ? 0 : h];
  const lo = Math.min(a[k], b[k]) - from, hi = Math.max(a[k], b[k]) + to;
  return level ? { level, x0: lo, x1: hi, y0: a[1] - h, y1: a[1] + h } : { level, x0: a[0] - h, x1: a[0] + h, y0: lo, y1: hi };
}

/**
 * Draws a network with walls: the outline of all its pieces together, so that a wall is open where a branch joins.
 * @param {{ color?: string, pen?: number, dashes?: number[], caps?: boolean, joints?: boolean, middle?: 'thin'|'dashed'|'same' }} opts `caps`:
 *   closed ends; `joints`: lines across near the ends of each piece; `middle`: a centreline
 */
export function drawWalls(sheet, pipes, { caps = false, joints = false, middle, ...look }) {
  const rects = pipes.flatMap(segmentsOf).map(rectOf);
  /** The parts of a line that are not inside another piece. */
  const open = (level, at, lo, hi, own) => rects.reduce((parts, r) => {
    const [n0, n1, l0, l1] = level ? [r.y0, r.y1, r.x0, r.x1] : [r.x0, r.x1, r.y0, r.y1];
    if (r === own || at <= n0 + 1e-6 || at >= n1 - 1e-6) return parts;
    return parts.flatMap(([l, h]) => (l0 >= h || l1 <= l ? [[l, h]] : [[l, Math.min(h, l0)], [Math.max(l, l1), h]].filter(([p, q]) => q - p > 0.05)));
  }, [[lo, hi]]);
  const drawn = new Set();
  for (const r of rects) {
    for (const [level, at, lo, hi] of [[true, r.y0, r.x0, r.x1], [true, r.y1, r.x0, r.x1], [false, r.x0, r.y0, r.y1], [false, r.x1, r.y0, r.y1]]) {
      for (const [p, q] of open(level, at, lo, hi, r)) {
        if (level !== r.level && !caps && Math.abs(q - p - (hi - lo)) < 0.01) continue; // the end of a pipe
        const line = level ? [[p, at], [q, at]] : [[at, p], [at, q]];
        if (drawn.has(String(line))) continue;
        drawn.add(String(line));
        sheet.add(line, look);
      }
    }
  }
  for (const pipe of pipes) {
    if (middle) sheet.add(pipe.points, { ...look, pen: look.pen * (middle === 'same' ? 1 : 0.5), dashes: middle === 'dashed' ? [8, 2, 1.5, 2] : null });
    if (!joints) continue;
    for (const { a, b, h } of segmentsOf(pipe)) {
      const l = Math.hypot(b[0] - a[0], b[1] - a[1]), ux = (b[0] - a[0]) / l, uy = (b[1] - a[1]) / l;
      for (const t of [2.4 * h, l - 2.4 * h]) if (l > 2.4 * h) sheet.add([[a[0] + ux * t - uy * h, a[1] + uy * t + ux * h], [a[0] + ux * t + uy * h, a[1] + uy * t - ux * h]], look);
    }
  }
  return sheet;
}

/** Two networks and a pipe that stands by itself, on one sheet with thin lines of a building. */
export function networkSheet(seed, width, look) {
  const random = numbers(seed);
  const systems = [network(random, 60, 60, 360 + 80 * random(), 240, width || 1), network(random, 90, 330, 700, 240, width || 1), [{ points: [[840, 40], [840, 600]], width: width || 1 }]];
  const sheet = createSheet(900, 640);
  for (const pipes of systems) {
    if (width) drawWalls(sheet, pipes, look);
    else for (const { points } of pipes) sheet.add(points, look);
  }
  for (let y = 30; y < 640; y += 110.5) sheet.add([[20, y], [880, y]], { color: '#000000', pen: 0.13 });
  return { sheet, systems };
}

/** Two or three pipes side by side, each drawn as one line and with branches of its own; `turns`: they turn a corner together. */
export function neighbours(seed, { count, apart, turns = false, look }) {
  const random = numbers(seed);
  const systems = Array.from({ length: count }, (_, k) => {
    const y = 250 + k * apart;
    const end = turns ? 760 - k * apart : 760 - 30 * random();
    const pipes = [[[60 + 30 * random(), y], [end, y]]];
    if (turns) pipes[0].push([end, 560]);
    const branches = 2 + Math.floor(random() * 3);
    for (let i = 0; i < branches; i++) {
      const x = 120 + ((i + 0.2 + 0.6 * random()) * 560) / branches;
      const long = 60 + 90 * random();
      const tip = turns || k < count / 2 ? 250 - long : 250 + (count - 1) * apart + long;
      pipes.push(random() < 0.5 ? [[x, y], [x, tip], [x + 14, tip]] : [[x, y], [x, tip]]);
    }
    return pipes;
  });
  const sheet = createSheet(900, 640);
  for (const pipes of systems) for (const p of pipes) sheet.add(p, look);
  return { sheet, systems };
}
