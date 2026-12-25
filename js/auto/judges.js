// Auto-trace: do two pieces of pipe belong together? 'yes', 'doubt' (only the bold setting takes it) or 'no'. Lines of a drawing are judged by
// what touches, lines read from a picture by their shape. See joints.js. Pure.

import { buildIndex } from '../snap/grid.js';
import { createNear, distanceTo } from './ink.js';
import { inPlace } from './places.js';

const HAIR_PT = 0.5; // ink this close touches
const HAIR_BOLD_PT = 1.6;
const LEAST_SYMBOL_PT = 1.5;

/**
 * A dashed and a solid line are two services, or a pipe that goes on out of sight: never sure, and between greys, where little else tells
 * lines apart, never joined. A short solid piece at a dashed line may be a dash of its own.
 */
export function mindDashes(pipes, coloured, judge) {
  const differ = (p, q) => (p.dash > 0) !== (q.dash > 0) && (p.dash ? q : p).length > 1.5 * Math.max(p.dash, q.dash);
  return (link) => {
    const verdict = judge(link);
    if (verdict === 'no' || !differ(pipes[link.a], pipes[link.b])) return verdict;
    return coloured ? 'doubt' : 'no';
  };
}

const PAPER_PT = 1.5;

/**
 * On a picture: a bend or a branch with paper between its pieces is not sure, unless they are dashes or walls with paper inside.
 * @param {(x: number, y: number) => boolean} onInk
 */
export function mindPaper(pipes, onInk, judge) {
  const paper = (x0, y0, x1, y1) => {
    const l = Math.hypot(x1 - x0, y1 - y0), n = Math.ceil(l / 0.25);
    let sum = 0;
    for (let i = 0; i < n; i++) if (!onInk(x0 + ((x1 - x0) * (i + 0.5)) / n, y0 + ((y1 - y0) * (i + 0.5)) / n)) sum += l / n;
    return sum;
  };
  const end = (i, e) => (e ? [pipes[i].x1, pipes[i].y1] : [pipes[i].x0, pipes[i].y0]);
  return (link) => {
    const verdict = judge(link);
    const p = pipes[link.a], q = pipes[link.b];
    if (verdict !== 'yes' || link.type === 'straight' || p.dash || q.dash || p.form === 'walls' || q.form === 'walls') return verdict;
    // The inside of a bend lies off the corner: only what exceeds the pipe's own width counts.
    const most = PAPER_PT + 0.5 * Math.max(p.width, q.width);
    const sum = paper(...end(link.a, link.ea), link.at.x, link.at.y) + (link.eb === undefined ? 0 : paper(...end(link.b, link.eb), link.at.x, link.at.y));
    return sum > most ? 'doubt' : 'yes';
  };
}

/** By shape: near enough for their size, whatever lies between. */
export function judgeByReach(pipes) {
  const within = (link, loose) => {
    const p = pipes[link.a], q = pipes[link.b];
    const wide = Math.max(p.width, q.width);
    const dash = 1.2 * Math.max(p.gap, q.gap);
    if (link.type === 'straight') {
      const alike = Math.abs(p.width - q.width) <= 0.15 * wide + 0.1;
      return link.blank <= Math.max(dash, loose ? 8 * wide + (alike ? 22 : 10) : 4 * wide + (alike ? 14 : 5));
    }
    return link.blank <= Math.max(dash, loose ? 4 * wide + 5 : 2.5 * wide + 1.5);
  };
  return (link) => (within(link, false) ? 'yes' : within(link, true) ? 'doubt' : 'no');
}

/**
 * By ink: the pieces touch, or one figure in the same ink (a fitting, a valve) touches both. Straight on, a symbol in other ink that fills
 * the gap will do as well; over paper it is worth a guess.
 * @param {Pipe[]} pipes
 * @param {{ seg: Float32Array, near: Function }} ink
 * @param {(x0: number, y0: number, x1: number, y1: number) => boolean} [symbolAt] is there a symbol from one point to the other?
 */
export function judgeByTouch(pipes, ink, symbolAt) {
  const touching = contacts(pipes, ink);
  const careful = touching(HAIR_PT), loose = touching(HAIR_BOLD_PT);
  const reach = judgeByReach(pipes);
  const end = (i, e) => (e ? [pipes[i].x1, pipes[i].y1] : [pipes[i].x0, pipes[i].y0]);
  return (link) => {
    if (careful(link)) return 'yes';
    if (link.type === 'straight' && reach(link) === 'yes') return symbolAt?.(...end(link.a, link.ea), ...end(link.b, link.eb)) ? 'yes' : 'doubt';
    return loose(link) ? 'doubt' : 'no';
  };
}

/**
 * Valves and the like, in any colour: a figure of short lines that reaches from one end of a gap to the other and lies on both sides of its
 * axis. Boxes and circles are left out: they may be a pump, a tank or a riser, where the pipe ends.
 * @param {{ seg: Float32Array, style: Uint16Array, width: number, height: number, places: import('./places.js').Place[] }} drawing
 */
export function symbolsOf(drawing) {
  const { seg, width, height, places } = drawing;
  drawing.near ??= createNear(buildIndex(seg, width, height));
  return (x0, y0, x1, y1) => {
    const gap = Math.hypot(x1 - x0, y1 - y0);
    if (gap < LEAST_SYMBOL_PT || places.some((c) => inPlace(c, (x0 + x1) / 2, (y0 + y1) / 2))) return false;
    const ux = (x1 - x0) / gap, uy = (y1 - y0) / gap;
    const spans = [];
    let left = 0, right = 0;
    drawing.near((x0 + x1) / 2, (y0 + y1) / 2, gap / 2 + HAIR_PT, (i) => {
      const [ax, ay, bx, by] = seg.subarray(4 * i, 4 * i + 4);
      const ta = (ax - x0) * ux + (ay - y0) * uy, tb = (bx - x0) * ux + (by - y0) * uy;
      const va = (ay - y0) * ux - (ax - x0) * uy, vb = (by - y0) * ux - (bx - x0) * uy;
      if (Math.min(ta, tb) < -HAIR_PT || Math.max(ta, tb) > gap + HAIR_PT || Math.max(Math.abs(va), Math.abs(vb)) > gap) return;
      spans.push([Math.min(ta, tb), Math.max(ta, tb)]);
      left = Math.max(left, va, vb);
      right = Math.max(right, -va, -vb);
    });
    let far = 0;
    for (const [lo, hi] of spans.sort((a, b) => a[0] - b[0])) if (lo <= far + HAIR_PT) far = Math.max(far, hi);
    return far >= gap - HAIR_PT && Math.min(left, right) >= 0.15 * gap;
  };
}

/** Gives, for how close counts as touching, a function that says whether the two pieces of a link are joined by ink. */
function contacts(pipes, { seg, near }) {
  const n = seg.length / 4;
  // Ink that is not the body of a pipe, put together in figures of touching lines.
  const body = new Uint8Array(n);
  const reachOf = (p) => p.width / 2 + 0.2;
  const along = (p, step, fn) => {
    for (let t = 0; t <= p.length + step; t += step) fn(p.x0 + p.ux * Math.min(t, p.length), p.y0 + p.uy * Math.min(t, p.length));
  };
  const STEP = 8;
  for (const p of pipes) {
    const r = reachOf(p);
    along(p, STEP, (x, y) => near(x, y, STEP / 2 + r, (i) => {
      if (body[i]) return;
      for (const e of [0, 2]) {
        const dx = seg[4 * i + e] - p.x0, dy = seg[4 * i + e + 1] - p.y0;
        const t = dx * p.ux + dy * p.uy;
        if (Math.abs(dy * p.ux - dx * p.uy) > r || t < -0.25 || t > p.length + 0.25) return;
      }
      body[i] = 1;
    }));
  }
  const parent = new Int32Array(n);
  for (let i = 0; i < n; i++) parent[i] = i;
  const root = (i) => {
    while (parent[i] !== i) i = parent[i] = parent[parent[i]];
    return i;
  };
  const S = (i) => [seg[4 * i], seg[4 * i + 1], seg[4 * i + 2], seg[4 * i + 3]];
  const apart = (a, b) => {
    const d1 = side(b, a[0], a[1]), d2 = side(b, a[2], a[3]), d3 = side(a, b[0], b[1]), d4 = side(a, b[2], b[3]);
    if (d1 * d2 < 0 && d3 * d4 < 0) return 0;
    return Math.min(distanceTo({ x: a[0], y: a[1] }, ...b), distanceTo({ x: a[2], y: a[3] }, ...b), distanceTo({ x: b[0], y: b[1] }, ...a), distanceTo({ x: b[2], y: b[3] }, ...a));
  };
  for (let i = 0; i < n; i++) {
    if (body[i]) continue;
    const a = S(i);
    const half = Math.hypot(a[2] - a[0], a[3] - a[1]) / 2;
    near((a[0] + a[2]) / 2, (a[1] + a[3]) / 2, half + 0.3, (j) => {
      if (j <= i || body[j] || root(i) === root(j)) return;
      if (apart(a, S(j)) <= 0.3) parent[root(j)] = root(i);
    });
  }
  return (hair) => {
    /** Figures that touch the line across a pipe at a point, `r` either side of it. */
    const at = (x, y, ux, uy, r) => {
      const face = [x - uy * r, y + ux * r, x + uy * r, y - ux * r];
      const found = new Set();
      near(x, y, r + hair, (i) => {
        if (!body[i] && !found.has(root(i)) && apart(face, S(i)) <= hair) found.add(root(i));
      });
      return found;
    };
    const faces = new Map();
    const faceOf = (i, e) => {
      const key = 2 * i + e;
      if (!faces.has(key)) {
        const p = pipes[i];
        faces.set(key, at(e ? p.x1 : p.x0, e ? p.y1 : p.y0, p.ux, p.uy, p.width / 2));
      }
      return faces.get(key);
    };
    const share = (a, b) => {
      for (const k of a) if (b.has(k)) return true;
      return false;
    };
    return (link) => {
      const p = pipes[link.a], q = pipes[link.b];
      const dash = 1.2 * Math.max(p.gap, q.gap);
      if (link.blank <= Math.max(hair + 0.15 * Math.min(p.width, q.width), dash)) return true;
      const mine = faceOf(link.a, link.ea);
      if (!mine.size) return false;
      if (link.eb !== undefined) return share(mine, faceOf(link.b, link.eb));
      // A tee: the figure must touch the other pipe's side near where the two meet.
      const reach = 1.5 * q.width + p.width + 3;
      const s = (link.at.x - q.x0) * q.ux + (link.at.y - q.y0) * q.uy;
      for (let t = Math.max(0, s - reach); t <= Math.min(q.length, s + reach); t += 1) {
        if (share(mine, at(q.x0 + q.ux * t, q.y0 + q.uy * t, q.ux, q.uy, q.width / 2))) return true;
      }
      return false;
    };
  };
}

const side = (s, x, y) => (s[2] - s[0]) * (y - s[1]) - (s[3] - s[1]) * (x - s[0]);
