// Auto-trace: pipes drawn as filled shapes (exports of 3D models). The fill says exactly where a pipe is, also in a tight bundle, and it is
// cut where something lies over it. So the shapes give the pieces of pipe, and what covers a gap says whether a pipe goes on under another
// one or through a fitting. Pure.

import { createNear, distanceTo, isChromatic } from './ink.js';
import { buildIndex } from '../snap/grid.js';

const CELL_PT = 8;
const THICK_PT = 24; // a shape thicker than this is an area, not a pipe or fitting
const FULL = 0.72; // share of its box that a straight piece fills (part of it may be hidden)
const EDGE_PT = 0.1;
const OUTLINE_SHARE = 0.25;
const ON_AXIS_PT = 0.08;

/**
 * @typedef {Object} Body a straight filled piece, or half of one: many are drawn in two halves along the centreline
 * @property {number} x0 @property {number} y0 @property {number} x1 @property {number} y1 centreline @property {number} width
 * @property {string} color of the fill
 */

/**
 * The filled shapes of a page.
 *   strips       the straight ones
 *   covered(x, y, color?)   is there a fill at a point (of a colour)? White doesn't count
 *   colorAt(x, y)           the colour of a fill there, '' for none or a grey
 *   drawnAt(x, y, r, color) is there a line of a colour within r of a point?
 *   outlinesOf(pipe)        the colours of the lines along its walls, real colours before greys: a neighbour's wall or a line of the building
 *                           may run there too
 *   centrelines(pipes, colors)   see there
 * @param {import('../pdf/lines.js').StyledLines & { width: number, height: number }} drawing
 */
export function bodiesOf(drawing) {
  const { seg, style, shape, styles, width, height } = drawing;
  const shapes = [];
  const strips = [];
  const n = style.length;
  for (let i = 0; i < n;) {
    let j = i + 1;
    while (j < n && shape[j] === shape[i] && style[j] === style[i]) j += 1;
    const look = styles[style[i]];
    if (look.kind === 'fill' && look.color && look.color !== '#ffffff') {
      const pts = look.width > 0 ? boxOf(seg, i, look.width) : outlineOfShape(seg, i, j);
      const s = pts.length >= 6 ? measure(pts, look.color) : null;
      if (s && 2 * s.area / s.around < THICK_PT) {
        shapes.push(s);
        const strip = stripOf(s);
        if (strip) strips.push(strip);
      }
    }
    i = j;
  }

  const cols = Math.ceil((width + 8) / CELL_PT), rows = Math.ceil((height + 8) / CELL_PT);
  const cells = new Map();
  shapes.forEach((s, k) => {
    for (let cy = Math.max(0, Math.floor(s.y0 / CELL_PT)); cy <= Math.min(rows - 1, Math.floor(s.y1 / CELL_PT)); cy++) {
      for (let cx = Math.max(0, Math.floor(s.x0 / CELL_PT)); cx <= Math.min(cols - 1, Math.floor(s.x1 / CELL_PT)); cx++) {
        const key = cy * cols + cx;
        const list = cells.get(key);
        if (list) list.push(k);
        else cells.set(key, [k]);
      }
    }
  });
  const shapeAt = (x, y, fits) => (cells.get(Math.floor(y / CELL_PT) * cols + Math.floor(x / CELL_PT)) ?? []).find((k) => {
    const s = shapes[k];
    return fits(s.color) && x >= s.x0 && x <= s.x1 && y >= s.y0 && y <= s.y1 && inside(s.pts, x, y);
  });
  const covered = (x, y, color) => shapeAt(x, y, (c) => color === undefined || c === color) !== undefined;
  /** The colour of a fill at a point, not a grey; '' when there is none. */
  const colorAt = (x, y) => shapes[shapeAt(x, y, isChromatic)]?.color ?? '';

  const near = createNear(buildIndex(seg, width, height));
  const outlinesOf = (p) => {
    const sums = new Map();
    const step = Math.max(2, p.length / 40);
    const half = p.width / 2;
    let looked = 0;
    for (let t = step / 2; t < p.length; t += step) {
      looked += 1;
      const here = new Set();
      near(p.x0 + p.ux * t, p.y0 + p.uy * t, half + EDGE_PT, (i) => {
        const its = styles[style[i]];
        if (its.kind !== 'stroke' || !its.color) return;
        const dx = seg[4 * i + 2] - seg[4 * i], dy = seg[4 * i + 3] - seg[4 * i + 1], l = Math.hypot(dx, dy);
        if (l < 0.5 || Math.abs(dx * p.uy - dy * p.ux) > 0.03 * l) return;
        const off = Math.abs((seg[4 * i + 1] - p.y0) * p.ux - (seg[4 * i] - p.x0) * p.uy);
        const a = (seg[4 * i] - p.x0) * p.ux + (seg[4 * i + 1] - p.y0) * p.uy, b = a + dx * p.ux + dy * p.uy;
        if (Math.abs(off - half) <= EDGE_PT && Math.min(a, b) <= t && Math.max(a, b) >= t) here.add(its.color);
      });
      for (const c of here) sums.set(c, (sums.get(c) ?? 0) + 1);
    }
    return [...sums].filter(([, sum]) => sum > OUTLINE_SHARE * looked)
      .sort((a, b) => isChromatic(b[0]) - isChromatic(a[0]) || b[1] - a[1]).map(([c]) => c);
  };
    /**
   * Many drawings show the centreline of a pipe as a line of its own, often right through bends and branches. Gives these lines, told by
   * their look and `colors` from the longest of these pipes, or null when most of those have none.
   * @returns {{ on: (p: import('./pipes.js').Pipe) => boolean, at: (x: number, y: number, ux: number, uy: number) => number } | null}
   *   `on`: does one run along this pipe? `at`: the number of the joined-up centrelines of which one ends or passes at a point, or -1
   */
  const centrelines = (pipes, colors) => {
    /** Share of a pipe that has lines of the wanted looks along its middle; `see` is told of each. */
    const share = (p, wanted, see) => {
      const step = Math.max(0.4, p.length / 30);
      let on = 0, looked = 0;
      for (let t = step / 2; t < p.length; t += step) {
        looked += 1;
        let hit = false;
        near(p.x0 + p.ux * t, p.y0 + p.uy * t, ON_AXIS_PT, (i) => {
          if (styles[style[i]].kind !== 'stroke' || (wanted ? !wanted[i] : !colors.includes(styles[style[i]].color)) || !along(p, i, t, ON_AXIS_PT)) return;
          hit = true;
          see?.(i);
        });
        if (hit) on += 1;
      }
      return on / looked;
    };
    const key = (k) => `${styles[k].color} ${styles[k].width.toFixed(2)}`;
    const votes = new Map();
    const longest = [...pipes].sort((a, b) => b.length - a.length).slice(0, 9);
    for (const p of longest) {
      const looks = new Map();
      if (share(p, null, (i) => looks.set(key(style[i]), (looks.get(key(style[i])) ?? 0) + 1)) < 0.5) continue;
      const [best] = [...looks].sort((a, b) => b[1] - a[1])[0];
      votes.set(best, (votes.get(best) ?? 0) + 1);
    }
    const [best, count] = [...votes].sort((a, b) => b[1] - a[1])[0] ?? ['', 0];
    if (count <= longest.length / 2) return null;
    const fits = styles.map((_, k) => styles[k].kind === 'stroke' && key(k) === best);
    const its = [];
    for (let i = 0; i < n; i++) if (fits[style[i]]) its.push(i);
    const mine = new Float32Array(4 * its.length);
    its.forEach((i, k) => mine.set(seg.subarray(4 * i, 4 * i + 4), 4 * k));
    const around = createNear(buildIndex(mine, width, height));
    const line = (k) => [mine[4 * k], mine[4 * k + 1], mine[4 * k + 2], mine[4 * k + 3]];
    const parent = its.map((_, k) => k);
    const root = (k) => {
      while (parent[k] !== k) k = parent[k] = parent[parent[k]];
      return k;
    };
    its.forEach((_, k) => {
      const l = line(k);
      for (const [x, y] of [[l[0], l[1]], [l[2], l[3]]]) {
        around(x, y, ON_AXIS_PT, (m) => {
          if (m !== k && distanceTo({ x, y }, ...line(m)) <= ON_AXIS_PT) parent[root(k)] = root(m);
        });
      }
    });
    const wanted = new Uint8Array(n);
    for (const i of its) wanted[i] = 1;
    return {
      on: (p) => share(p, wanted) >= 0.5,
      at: (x, y, ux, uy) => {
        let found = -1, nearest = 0.4;
        around(x, y, nearest, (k) => {
          const l = line(k);
          if (Math.abs((l[2] - l[0]) * uy - (l[3] - l[1]) * ux) > 0.1 * Math.hypot(l[2] - l[0], l[3] - l[1])) return;
          if (Math.abs((l[1] - y) * ux - (l[0] - x) * uy) > 2.5 * ON_AXIS_PT) return;
          const d = distanceTo({ x, y }, ...l);
          if (d < nearest) [found, nearest] = [root(k), d];
        });
        return found;
      },
    };
  };
  /** Does line i run along pipe p, `off` or less from its middle, at `t` along it? */
  const along = (p, i, t, off) => {
    const dx = seg[4 * i + 2] - seg[4 * i], dy = seg[4 * i + 3] - seg[4 * i + 1], l = Math.hypot(dx, dy);
    if (l < 0.05 || Math.abs(dx * p.uy - dy * p.ux) > 0.05 * l) return false;
    if (Math.abs((seg[4 * i + 1] - p.y0) * p.ux - (seg[4 * i] - p.x0) * p.uy) > off) return false;
    const a = (seg[4 * i] - p.x0) * p.ux + (seg[4 * i + 1] - p.y0) * p.uy, b = a + dx * p.ux + dy * p.uy;
    return Math.min(a, b) <= t && Math.max(a, b) >= t;
  };
  /** Is there a line in a colour within `r` of a point? */
  const drawnAt = (x, y, r, color) => {
    let on = false;
    near(x, y, r, (i) => {
      on ||= styles[style[i]].kind === 'stroke' && styles[style[i]].color === color && distanceTo({ x, y }, ...seg.subarray(4 * i, 4 * i + 4)) <= r;
    });
    return on;
  };
  return { strips, covered, colorAt, drawnAt, outlinesOf, centrelines };
}

function outlineOfShape(seg, from, to) {
  const pts = [];
  for (let i = from; i < to; i++) pts.push(seg[4 * i], seg[4 * i + 1]);
  return pts;
}

/** The corners of a thin box, of which only the centreline and thickness were kept. */
function boxOf(seg, i, thick) {
  const [ax, ay, bx, by] = seg.subarray(4 * i, 4 * i + 4);
  const l = Math.hypot(bx - ax, by - ay);
  const nx = (-(by - ay) / l) * (thick / 2), ny = ((bx - ax) / l) * (thick / 2);
  return [ax + nx, ay + ny, bx + nx, by + ny, bx - nx, by - ny, ax - nx, ay - ny];
}

function measure(pts, color) {
  let area = 0, around = 0, x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (let i = 0, j = pts.length - 2; i < pts.length; j = i, i += 2) {
    area += pts[j] * pts[i + 1] - pts[i] * pts[j + 1];
    around += Math.hypot(pts[i] - pts[j], pts[i + 1] - pts[j + 1]);
    x0 = Math.min(x0, pts[i]); x1 = Math.max(x1, pts[i]);
    y0 = Math.min(y0, pts[i + 1]); y1 = Math.max(y1, pts[i + 1]);
  }
  return { pts, color, area: Math.abs(area) / 2, around, x0, y0, x1, y1 };
}

function inside(pts, x, y) {
  let odd = false;
  for (let i = 0, j = pts.length - 2; i < pts.length; j = i, i += 2) {
    if ((pts[i + 1] > y) !== (pts[j + 1] > y) && x < ((pts[j] - pts[i]) * (y - pts[i + 1])) / (pts[j + 1] - pts[i + 1]) + pts[i]) odd = !odd;
  }
  return odd;
}

/** A shape that nearly fills a long box along its longest edge. */
function stripOf({ pts, area, color }) {
  let ux = 0, uy = 0, longest = 0;
  for (let i = 0, j = pts.length - 2; i < pts.length; j = i, i += 2) {
    const l = Math.hypot(pts[i] - pts[j], pts[i + 1] - pts[j + 1]);
    if (l > longest) [ux, uy, longest] = [(pts[i] - pts[j]) / l, (pts[i + 1] - pts[j + 1]) / l, l];
  }
  let t0 = Infinity, t1 = -Infinity, v0 = Infinity, v1 = -Infinity;
  for (let i = 0; i < pts.length; i += 2) {
    const t = pts[i] * ux + pts[i + 1] * uy, v = pts[i + 1] * ux - pts[i] * uy;
    t0 = Math.min(t0, t); t1 = Math.max(t1, t);
    v0 = Math.min(v0, v); v1 = Math.max(v1, v);
  }
  const wide = v1 - v0, long = t1 - t0;
  if (wide < 0.05 || long < 1.2 * wide || area < FULL * wide * long) return null;
  const v = (v0 + v1) / 2;
  const at = (t) => [ux * t - uy * v, uy * t + ux * v];
  const [x0, y0] = at(t0), [x1, y1] = at(t1);
  return { x0, y0, x1, y1, width: wide, color };
}
