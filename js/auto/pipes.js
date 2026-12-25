// Auto-trace, second step: straight lines of ink -> straight pieces of pipe, each as its centreline and width.
//
// A pipe can be one line; a row of dashes (dash-dot, or broken by its letters, as well); two walls, with or without a drawn
// centreline or filling; or two walls that are dashed. All of them come out as one shape. What is left over (sides of valve
// symbols, hatching) comes out as single lines too: joining decides what belongs to the route. Pure.

import { createGrid } from './grid.js';
import { MAX_WIDTH_PT, SURE, wallPairs } from './walls.js';

/** @typedef {import('./ink.js').Line} Line */
/**
 * @typedef {Object} Pipe
 * @property {number} x0 @property {number} y0 @property {number} x1 @property {number} y1 centreline
 * @property {number} ux @property {number} uy @property {number} length
 * @property {number} width from wall to wall, or the line weight of a single line
 * @property {'walls'|'single'} form
 * @property {number} gap longest gap between its dashes, 0 for a pipe drawn without
 * @property {boolean} [whole] its two walls are surely the outer ones, not a wall and the centreline
 * @property {number} dash length of its longer dashes, 0 for a solid line (also where gaps are mere breaks in it)
 */

const MAX_DASH_GAP_PT = 26; // also room for letters in the line, as in "-- X -- X --"
const MAX_DASH_PT = 120;
const GAP_SPREAD = 0.35; // gaps of one row of dashes are this equal
const PLOTTED_DASH_PT = 6; // stands for the dashes of a line that has a dash pattern in the file
const REAL_GAP = 0.12; // of a dash: smaller gaps are breaks in a solid line
const ALONE_PT = 6;
const SHORT_PT = 10;
const NEARLY = 0.06; // radians
const ALONG = 0.02; // sine of the angle under which lines are parallel

/** Lines that lie on one straight line with regular gaps between them become one. */
export function joinDashes(lines) {
  const cell = 40;
  const grid = new Map();
  const put = (x, y, i) => {
    const k = `${Math.floor(x / cell)},${Math.floor(y / cell)}`;
    const list = grid.get(k);
    if (list) list.push(i);
    else grid.set(k, [i]);
  };
  lines.forEach((l, i) => {
    if (l.length > MAX_DASH_PT) return;
    put(l.x0, l.y0, i);
    put(l.x1, l.y1, i);
  });
  /** The nearest line straight ahead of end `e` of line i, and the gap to it. */
  const ahead = (i, dir) => {
    const l = lines[i];
    const x = dir > 0 ? l.x1 : l.x0, y = dir > 0 ? l.y1 : l.y0;
    const ux = l.ux * dir, uy = l.uy * dir;
    let best = -1, bestGap = MAX_DASH_GAP_PT;
    const cx = Math.floor(x / cell), cy = Math.floor(y / cell);
    for (let gx = cx - 1; gx <= cx + 1; gx++) {
      for (let gy = cy - 1; gy <= cy + 1; gy++) {
        for (const j of grid.get(`${gx},${gy}`) ?? []) {
          if (j === i) continue;
          const m = lines[j];
          if (Math.abs(m.ux * l.uy - m.uy * l.ux) > ALONG) continue;
          for (const [qx, qy] of [[m.x0, m.y0], [m.x1, m.y1]]) {
            const t = (qx - x) * ux + (qy - y) * uy;
            if (t < 0.25 || t >= bestGap || Math.abs((qy - y) * ux - (qx - x) * uy) > 0.25) continue;
            best = j;
            bestGap = t;
          }
        }
      }
    }
    return { next: best, gap: bestGap };
  };
  const used = new Uint8Array(lines.length);
  const out = [];
  const order = lines.map((_, i) => i).filter((i) => lines[i].length <= MAX_DASH_PT).sort((a, b) => lines[b].length - lines[a].length);
  for (const i of order) {
    if (used[i]) continue;
    // A row from line i, both ways, as long as the gaps stay the same.
    const row = [i];
    const gaps = [];
    for (const dir of [1, -1]) {
      let at = i, sign = dir;
      for (;;) {
        const { next, gap } = ahead(at, sign);
        if (next < 0 || used[next] || row.includes(next)) break;
        if (gaps.length) {
          const usual = median(gaps);
          if (Math.abs(gap - usual) > GAP_SPREAD * usual + 0.15) break;
        }
        gaps.push(gap);
        const turned = lines[next].ux * lines[at].ux + lines[next].uy * lines[at].uy < 0;
        if (dir > 0) row.push(next);
        else row.unshift(next);
        if (turned) sign = -sign;
        at = next;
      }
    }
    const longest = Math.max(...row.map((k) => lines[k].length));
    const drawn = row.reduce((sum, k) => sum + lines[k].length, 0);
    const blank = gaps.reduce((sum, g) => sum + g, 0);
    if (row.length < 3 || median(gaps) > 1.2 * longest || drawn < 0.4 * (drawn + blank) || !regular(row.map((k) => lines[k].length))) continue;
    for (const k of row) used[k] = 1;
    const l = lines[i];
    let lo = Infinity, hi = -Infinity;
    for (const k of row) {
      for (const [x, y] of [[lines[k].x0, lines[k].y0], [lines[k].x1, lines[k].y1]]) {
        const t = (x - l.x0) * l.ux + (y - l.y0) * l.uy;
        lo = Math.min(lo, t);
        hi = Math.max(hi, t);
      }
    }
    out.push({ ...l, x0: l.x0 + l.ux * lo, y0: l.y0 + l.uy * lo, x1: l.x0 + l.ux * hi, y1: l.y0 + l.uy * hi, length: hi - lo, gap: Math.max(...gaps), dash: median(gaps) >= REAL_GAP * longest ? longest : 0 });
  }
  lines.forEach((l, i) => {
    if (!used[i]) out.push({ ...l, gap: 0, dash: l.dashed ? PLOTTED_DASH_PT : 0 });
  });
  return out;
}

/** Dashes of one length, or of two in turn (dash-dot). The first and last may be cut short. Pieces of pipe between valves differ in length. */
function regular(lengths) {
  const inner = lengths.slice(1, -1);
  const like = (a, b) => Math.abs(a - b) <= 0.3 * Math.max(a, b) + 0.1;
  const long = Math.max(...inner);
  if (Math.max(lengths[0], lengths.at(-1)) > 1.3 * long + 0.1) return false;
  if (inner.length < 3) return inner.every((l) => like(l, long)) && (lengths.length >= 4 || like(lengths[0], long) && like(lengths.at(-1), long));
  const longs = inner.filter((l) => like(l, long));
  const rest = inner.filter((l) => !like(l, long));
  const short = rest.length ? median(rest) : 0;
  return longs.length >= 0.3 * inner.length && rest.filter((l) => like(l, short)).length >= 0.8 * rest.length;
}

const median = (list) => [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)];

/**
 * Pairs walls into pipes.
 * @param {(Line & { gap: number, dash: number })[]} lines
 * @param {Parameters<typeof wallPairs>[1]} [hints]
 * @returns {Pipe[]}
 */
export function pairWalls(lines, hints) {
  const strips = wallPairs(lines, hints);

  // Each line is a wall of one pipe, or a centreline between two strips of one width. A wall may face several shorter pieces:
  // the other wall is open where a branch joins.
  /** @type {Map<number, { d: number, side: number, spans: [number, number][] }[]>} */
  const taken = new Map();
  const offsetSide = (k, other) => {
    const l = lines[k], m = lines[other];
    return Math.sign(((m.y0 + m.y1) / 2 - l.y0) * l.ux - ((m.x0 + m.x1) / 2 - l.x0) * l.uy);
  };
  const spanOn = (k, s) => {
    const l = lines[k], base = lines[s.i];
    const at = (t) => (base.x0 + base.ux * t - l.x0) * l.ux + (base.y0 + base.uy * t - l.y0) * l.uy;
    const a = at(s.lo), b = at(s.hi);
    return [Math.min(a, b), Math.max(a, b)];
  };
  const free = (k, s, side) => {
    const [lo, hi] = spanOn(k, s);
    for (const use of taken.get(k) ?? []) {
      if (Math.min(hi, use.hi) - Math.max(lo, use.lo) < 0.2 * (hi - lo)) continue; // another stretch of this line
      if (!use.side || use.side === side) return false;
      if (Math.abs(use.d - s.d) > 0.12 * use.d + 0.1) return false;
    }
    return true;
  };
  const kept = [];
  const sure = new Set(); // walls of pipes that cannot lie inside a wider one
  for (const s of strips) {
    const si = offsetSide(s.i, s.j), sj = offsetSide(s.j, s.i);
    if (!free(s.i, s, si) || !free(s.j, s, sj) || s.inside.some((k) => sure.has(k))) continue;
    for (const [k, side] of [[s.i, si], [s.j, sj]]) {
      const [lo, hi] = spanOn(k, s);
      if (!taken.has(k)) taken.set(k, []);
      taken.get(k).push({ d: s.d, side, lo, hi, piece: kept.length });
    }
    for (const k of s.axes) {
      const [lo, hi] = spanOn(k, s);
      if (!taken.has(k)) taken.set(k, []);
      taken.get(k).push({ d: 0, side: 0, lo, hi, piece: -1 });
    }
    if (s.proof >= SURE) sure.add(s.i).add(s.j);
    kept.push(s);
  }

  const pieces = kept.map((s) => {
    const l = lines[s.i], m = lines[s.j];
    // Halfway between the two lines, from the mean of their ends where these nearly match.
    const nx = (-l.uy * s.side * s.d) / 2, ny = (l.ux * s.side * s.d) / 2;
    const near = 1.5 * s.d + 0.3;
    const lo = Math.abs(s.from) <= near ? s.from / 2 : s.lo, hi = Math.abs(s.to - l.length) <= near ? (s.to + l.length) / 2 : s.hi;
    const one = pipe(l.x0 + l.ux * lo + nx, l.y0 + l.uy * lo + ny, l.x0 + l.ux * hi + nx, l.y0 + l.uy * hi + ny, s.d, 'walls', Math.max(l.gap, m.gap), Math.min(l.dash, m.dash));
    one.whole = s.proof >= SURE;
    return one;
  });
  const pipes = alongOneWall(pieces, taken);
  const across = new Set(kept.flatMap((s) => s.across));
  lines.forEach((l, i) => {
    if (across.has(i)) return;
    const uses = (taken.get(i) ?? []).sort((a, b) => a.lo - b.lo);
    // A centreline may go on where the walls do not. A wall that goes on alone is no pipe.
    if (uses.some((u) => u.side)) return;
    let from = 0;
    for (const { lo, hi } of [...uses, { lo: l.length, hi: l.length }]) {
      if (lo - from > (uses.length ? ALONE_PT : 0)) pipes.push(pipe(l.x0 + l.ux * from, l.y0 + l.uy * from, l.x0 + l.ux * lo, l.y0 + l.uy * lo, l.pen, 'single', l.gap, l.dash));
      from = Math.max(from, hi);
    }
  });
  return tidy(pipes);
}

function pipe(x0, y0, x1, y1, width, form, gap, dash) {
  const length = Math.hypot(x1 - x0, y1 - y0);
  return { x0, y0, x1, y1, ux: (x1 - x0) / length, uy: (y1 - y0) / length, length, width, form, gap, dash };
}

/**
 * Pieces of pipe that share a wall are one pipe: the other wall is open between them, where a branch joins.
 * @param {Pipe[]} pieces @param {Map<number, { d: number, side: number, lo: number, hi: number, piece: number }[]>} taken by wall
 * @returns {Pipe[]}
 */
function alongOneWall(pieces, taken) {
  const all = [...pieces];
  const now = pieces.map((_, i) => i); // the number in `all` of the pipe that a piece is part of
  for (const uses of taken.values()) {
    const row = uses.filter((u) => u.side).sort((a, b) => a.side - b.side || a.lo - b.lo);
    for (let i = 1; i < row.length; i++) {
      const a = row[i - 1], b = row[i];
      if (a.side !== b.side || Math.abs(a.d - b.d) > 0.05 * a.d + 0.05 || b.lo - a.hi > MAX_WIDTH_PT || now[a.piece] === now[b.piece]) continue;
      const p = all[now[a.piece]], q = all[now[b.piece]];
      const ts = [0, p.length, (q.x0 - p.x0) * p.ux + (q.y0 - p.y0) * p.uy, (q.x1 - p.x0) * p.ux + (q.y1 - p.y0) * p.uy];
      const lo = Math.min(...ts), hi = Math.max(...ts);
      const one = pipe(p.x0 + p.ux * lo, p.y0 + p.uy * lo, p.x0 + p.ux * hi, p.y0 + p.uy * hi, p.width, 'walls', Math.max(p.gap, q.gap), Math.min(p.dash, q.dash));
      one.whole = p.whole || q.whole;
      const [old, gone] = [now[a.piece], now[b.piece]];
      const id = all.push(one) - 1;
      now.forEach((n, k) => (n === old || n === gone) && (now[k] = id));
    }
  }
  return [...new Set(now)].map((i) => all[i]);
}

/** Two half pipes either side of a centreline become one, and what lies inside a wider pipe goes. */
function tidy(pipes) {
  const cell = 24;
  const grid = new Map();
  const cells = (p, fn) => {
    const steps = Math.max(1, Math.ceil(p.length / cell));
    let last = '';
    for (let s = 0; s <= steps; s++) {
      const gx = Math.floor((p.x0 + ((p.x1 - p.x0) * s) / steps) / cell), gy = Math.floor((p.y0 + ((p.y1 - p.y0) * s) / steps) / cell);
      const k = `${gx},${gy}`;
      if (k !== last) fn(gx, gy, k);
      last = k;
    }
  };
  const around = (p) => {
    const found = new Set();
    cells(p, (gx, gy) => {
      for (let x = gx - 1; x <= gx + 1; x++) for (let y = gy - 1; y <= gy + 1; y++) for (const q of grid.get(`${x},${y}`) ?? []) found.add(q);
    });
    return found;
  };
  const add = (p) => cells(p, (gx, gy, k) => (grid.has(k) ? grid.get(k).add(p) : grid.set(k, new Set([p]))));
  const drop = (p) => cells(p, (gx, gy, k) => grid.get(k)?.delete(p));
  const kept = new Set();
  const place = (p, q) => {
    if (Math.abs(p.ux * q.uy - p.uy * q.ux) > 2 * ALONG) return null;
    const mx = (p.x0 + p.x1) / 2, my = (p.y0 + p.y1) / 2;
    const off = (my - q.y0) * q.ux - (mx - q.x0) * q.uy;
    const a = (p.x0 - q.x0) * q.ux + (p.y0 - q.y0) * q.uy, b = (p.x1 - q.x0) * q.ux + (p.y1 - q.y0) * q.uy;
    return { off, lo: Math.min(a, b), hi: Math.max(a, b) };
  };
  // Longest first. The half on one side may be in pieces: its wall is open where branches join.
  /** @type {Map<Pipe, { '-1': number, 1: number, lo: number, hi: number }>} how much of a half has its other half, either side */
  const halves = new Map();
  for (const p of [...pipes].sort((a, b) => b.length - a.length)) {
    let whole = null;
    if (p.form === 'walls' && !p.whole) {
      for (const q of around(p)) {
        if (q.form !== 'walls' || q.whole || Math.abs(p.width - q.width) > 0.12 * q.width + 0.1) continue;
        const at = place(p, q);
        if (!at || Math.abs(Math.abs(at.off) - q.width) > 0.15 * q.width + 0.1) continue;
        if (Math.min(at.hi, q.length) - Math.max(at.lo, 0) <= 0.7 * p.length) continue;
        const sums = halves.get(q) ?? { '-1': 0, 1: 0, lo: 0, hi: q.length };
        sums[Math.sign(at.off)] += p.length;
        // The two halves of a mitred end differ a little.
        if (at.lo < 0) sums.lo = Math.min(sums.lo, at.lo);
        if (at.hi > q.length) sums.hi = Math.max(sums.hi, at.hi);
        halves.set(q, sums);
        whole = q;
        break;
      }
    }
    if (whole) continue;
    kept.add(p);
    add(p);
  }
  for (const [q, sums] of halves) {
    const side = sums[1] >= sums[-1] ? 1 : -1;
    if (sums[side] < 0.35 * q.length) continue;
    const nx = (-q.uy * side * q.width) / 2, ny = (q.ux * side * q.width) / 2;
    const { lo, hi } = sums;
    const both = pipe(q.x0 + q.ux * lo + nx, q.y0 + q.uy * lo + ny, q.x0 + q.ux * hi + nx, q.y0 + q.uy * hi + ny, 2 * q.width, 'walls', q.gap, q.dash);
    kept.delete(q);
    drop(q);
    kept.add(both);
    add(both);
  }
  // Inside another: its centre is within the other's walls and it is no longer than the other.
  const result = [];
  for (const p of [...kept].sort((a, b) => a.width - b.width || a.length - b.length)) {
    let inside = false;
    for (const q of around(p)) {
      if (q === p || q.width < p.width || (q.width === p.width && q.length <= p.length)) continue;
      const at = place(p, q);
      const slack = 0.5 * q.width + 0.2;
      if (at && Math.abs(at.off) <= slack && at.lo >= -slack && at.hi <= q.length + slack) {
        inside = true;
        break;
      }
    }
    if (inside) drop(p);
    else result.push(p);
  }
  return overlapped(result, around, place, drop, add);
}

/** Pieces that partly lie over each other along one axis (their walls were broken at different places) are one pipe, as wide as the wider. */
function overlapped(pipes, around, place, drop, add) {
  const left = new Set(pipes);
  const queue = [...pipes].sort((a, b) => b.width - a.width || b.length - a.length);
  for (let i = 0; i < queue.length; i++) {
    let p = queue[i];
    if (!left.has(p)) continue;
    for (const q of around(p)) {
      if (q === p || !left.has(q)) continue;
      const at = place(q, p);
      if (!at || q.width > p.width || Math.abs(at.off) > 0.3 * p.width + 0.2) continue;
      if (Math.min(at.hi, p.length) - Math.max(at.lo, 0) < 0.5 * p.width + 0.5) continue;
      const lo = Math.min(at.lo, 0), hi = Math.max(at.hi, p.length);
      const one = pipe(p.x0 + p.ux * lo, p.y0 + p.uy * lo, p.x0 + p.ux * hi, p.y0 + p.uy * hi, p.width, p.form, Math.max(p.gap, q.gap), Math.min(p.dash, q.dash));
      for (const old of [p, q]) {
        left.delete(old);
        drop(old);
      }
      left.add(one);
      add(one);
      queue.push(one);
      break;
    }
  }
  return [...left];
}

/** The ends of a strip. A short one that is nearly level, upright or at 45 degrees is made so: where it was cut, its direction is off. */
function straightened({ x0, y0, x1, y1 }) {
  const l = Math.hypot(x1 - x0, y1 - y0), angle = Math.atan2(y1 - y0, x1 - x0);
  const nearest = Math.round(angle / (Math.PI / 4)) * (Math.PI / 4);
  if (l > SHORT_PT || Math.abs(angle - nearest) > NEARLY) return [x0, y0, x1, y1];
  const x = (x0 + x1) / 2, y = (y0 + y1) / 2, dx = (Math.cos(nearest) * l) / 2, dy = (Math.sin(nearest) * l) / 2;
  return [x - dx, y - dy, x + dx, y + dy];
}

/**
 * Pieces of pipe from filled shapes: halves put together, pieces of one pipe that overlap made one.
 * @param {import('./bodies.js').Body[]} strips
 * @returns {Pipe[]}
 */
export function pipesOfBodies(strips) {
  const all = strips.map((s) => pipe(...straightened(s), s.width, 'walls', 0, 0));
  // Flanges come out first: in a bundle those of pipes side by side would grow together.
  const long = tidy(all.filter((p) => p.length >= Math.max(8 * p.width, 4)));
  const near = createGrid(long);
  return tidy(all.filter((p) => {
    if (p.length >= Math.max(8 * p.width, 4)) return true;
    const mx = (p.x0 + p.x1) / 2, my = (p.y0 + p.y1) / 2;
    for (const i of near(mx, my, 6)) {
      const q = long[i];
      if (Math.abs(p.ux * q.ux + p.uy * q.uy) > 0.1 || p.width > 0.55 * q.width || p.length > 2.2 * q.width) continue;
      const t = (mx - q.x0) * q.ux + (my - q.y0) * q.uy;
      if (Math.max(-t, t - q.length) < 1.5 * q.width + 1 && Math.abs((my - q.y0) * q.ux - (mx - q.x0) * q.uy) < 1.1 * q.width) return false;
    }
    return true;
  }));
}

/** @param {Line[]} lines @param {Parameters<typeof wallPairs>[1]} [hints] */
export const pipesOf = (lines, hints) => pairWalls(joinDashes(lines), hints);
