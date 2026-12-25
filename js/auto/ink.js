// Auto-trace, first step: which lines of the drawing are of the clicked pipe's kind, and which of them lie on one straight line.
//
// Colour decides first. Nearly every drawing gives a service its own colour, so all lines in the clicked colour are kept, of any
// weight, filled or not. Black, white and greys say little (walls, grids and texts share them), so there the line weight must fit too.
// Pure: runs in the worker (worker.js) and in Node tests.

import { buildIndex } from '../snap/grid.js';
import { dedupe } from '../pdf/lines-clean.js';

const GREY_SPREAD = 24; // red, green and blue this close together make a grey
const COLOR_NEAR = 40; // colours this close are one colour (the same blue through two printer drivers)
const GREY_NEAR = 14; // greys are told apart more finely: often nothing else differs
const WEIGHT_NEAR = 0.2; // of a grey line: weights this close, as a share, are one weight
/** How exact the lines are. `onLine`: a piece this close to a line lies on it. `touch`: pieces on a line this close together are one. */
const DRAWN = { onLine: 0.15, touch: 0.2, weightNear: WEIGHT_NEAR };
const SWEEP_PT = 6;
const MIN_LINE_PT = 0.7; // shorter pieces are bits of curves and symbols

/** @typedef {{ x: number, y: number }} Pt */
/**
 * @typedef {Object} Line a straight stretch of ink
 * @property {number} x0 @property {number} y0 @property {number} x1 @property {number} y1
 * @property {number} ux @property {number} uy direction, a unit vector from end 0 to end 1
 * @property {number} length
 * @property {number} pen its line weight in points, 0 for the edge of a filled shape
 * @property {boolean} dashed drawn with a dash pattern
 */

const rgb = (color) => [parseInt(color.slice(1, 3), 16), parseInt(color.slice(3, 5), 16), parseInt(color.slice(5, 7), 16)];

/** True for a colour that tells services apart; false for black, white, greys and patterns. */
export function isChromatic(color) {
  if (!color) return false;
  const c = rgb(color);
  return Math.max(...c) - Math.min(...c) > GREY_SPREAD;
}

function sameColor(a, b) {
  if (a === b) return true;
  if (!a || !b) return false;
  const p = rgb(a), q = rgb(b);
  if (isChromatic(a) !== isChromatic(b)) return false;
  return Math.max(Math.abs(p[0] - q[0]), Math.abs(p[1] - q[1]), Math.abs(p[2] - q[2])) <= (isChromatic(a) ? COLOR_NEAR : GREY_NEAR);
}

/** Do two looks belong to one kind of pipe? */
export function sameKind(a, b, weightNear = WEIGHT_NEAR) {
  if (!sameColor(a.color, b.color)) return false;
  if (isChromatic(a.color)) return true;
  return a.kind === b.kind && Math.abs(a.width - b.width) <= weightNear * Math.max(a.width, b.width) + 0.02;
}

/**
 * The looks a click may mean, the likeliest first: the nearest line of each kind, where any coloured one comes before the greys (grid
 * lines and walls often run over a pipe), and of lines on top of each other the heaviest. Empty when nothing is within reach.
 * @param {import('../pdf/lines.js').StyledLines} drawing
 * @param {Pt} at
 * @param {number} reach in points
 * @returns {import('../pdf/lines.js').LineStyle[]}
 */
export function looksAt(drawing, at, reach) {
  const { seg, style, styles } = drawing;
  const nearest = new Map();
  for (let i = 0; i < style.length; i++) {
    const look = styles[style[i]];
    if (!look.color || look.color === '#ffffff') continue;
    const d = Math.max(0, distanceTo(at, seg[4 * i], seg[4 * i + 1], seg[4 * i + 2], seg[4 * i + 3]) - look.width / 2);
    if (d <= reach && d < (nearest.get(look) ?? Infinity)) nearest.set(look, d);
  }
  const order = [...nearest].sort((a, b) => isChromatic(b[0].color) - isChromatic(a[0].color) || a[1] - b[1] || b[0].width - a[0].width).map(([look]) => look);
  const kinds = [];
  for (const look of order) if (!kinds.some((k) => sameKind(k, look))) kinds.push(look);
  return kinds;
}

export function distanceTo(p, x0, y0, x1, y1) {
  const dx = x1 - x0, dy = y1 - y0;
  const l2 = dx * dx + dy * dy;
  const t = l2 ? Math.max(0, Math.min(1, ((p.x - x0) * dx + (p.y - y0) * dy) / l2)) : 0;
  return Math.hypot(p.x - x0 - t * dx, p.y - y0 - t * dy);
}

/** Calls `fn(i)` once for every segment in the grid cells within `r` of a point. */
export function createNear(index) {
  const seen = new Int32Array(index.n);
  let round = 0;
  return (x, y, r, fn) => {
    round += 1;
    const { cs, ox, oy, cols, rows, cellStart, items } = index;
    const c0 = Math.max(0, Math.floor((x - r - ox) / cs)), c1 = Math.min(cols - 1, Math.floor((x + r - ox) / cs));
    const r0 = Math.max(0, Math.floor((y - r - oy) / cs)), r1 = Math.min(rows - 1, Math.floor((y + r - oy) / cs));
    for (let row = r0; row <= r1; row++) {
      for (let col = c0; col <= c1; col++) {
        const cell = row * cols + col;
        for (let k = cellStart[cell]; k < cellStart[cell + 1]; k++) {
          const i = items[k];
          if (seen[i] === round) continue;
          seen[i] = round;
          fn(i);
        }
      }
    }
  };
}

/**
 * The ink of one kind of pipe on the whole page.
 * @param {import('../pdf/lines.js').StyledLines & { width: number, height: number }} drawing
 * @param {import('../pdf/lines.js').LineStyle} look
 * @param {{ onLine: number, touch: number, weightNear: number }} [exact] looser for lines read from a picture
 * @returns {{ lines: Line[], bits: Float32Array, near: Function, seg: Float32Array, lineOf: Int32Array }}
 *   `seg` is the ink (doubles removed), `lineOf[i]` the line that segment i lies on, or -1 for a bit of a curve or symbol;
 *   `near(x, y, r, fn)` finds segments around a point
 */
export function inkOf(drawing, look, { onLine, touch, weightNear } = DRAWN) {
  const { seg: all, style, styles, width, height } = drawing;
  const fits = styles.map((s) => sameKind(s, look, weightNear));
  let count = 0;
  for (let i = 0; i < style.length; i++) if (fits[style[i]]) count += 1;
  const picked = new Float32Array(count * 4);
  const pens = new Map(); // where a segment starts and ends -> its weight; survives the removal of doubles
  let o = 0;
  const key = (s, i) => `${s[4 * i].toFixed(2)},${s[4 * i + 1].toFixed(2)},${s[4 * i + 2].toFixed(2)},${s[4 * i + 3].toFixed(2)}`;
  for (let i = 0; i < style.length; i++) {
    if (!fits[style[i]]) continue;
    picked.set(all.subarray(4 * i, 4 * i + 4), 4 * o);
    pens.set(key(picked, o), styles[style[i]]);
    o += 1;
  }
  const seg = dedupe(picked);
  const index = buildIndex(seg, width, height);
  const near = createNear(index);
  const n = seg.length / 4;
  const lineOf = new Int32Array(n).fill(-1);
  const order = [];
  for (let i = 0; i < n; i++) if (index.len[i] >= MIN_LINE_PT) order.push(i);
  order.sort((a, b) => index.len[b] - index.len[a]);

  /** @type {Line[]} */
  const lines = [];
  for (const seed of order) {
    if (lineOf[seed] >= 0) continue;
    const id = lines.length;
    const px = seg[4 * seed], py = seg[4 * seed + 1];
    const ux = (seg[4 * seed + 2] - px) / index.len[seed], uy = (seg[4 * seed + 3] - py) / index.len[seed];
    let t0 = 0, t1 = index.len[seed];
    const look0 = pens.get(key(seg, seed));
    // The weight of its longest stroke.
    let pen = 0, penLength = 0;
    const weigh = (its, l) => {
      if (its?.kind === 'stroke' && l > penLength) [pen, penLength] = [its.width, l];
    };
    weigh(look0, index.len[seed]);
    const dashed = !!look0?.dashed;
    lineOf[seed] = id;
    // Takes in what lies on the line at its end `t`, and says where the line now ends.
    const grow = (t, sign) => {
      for (;;) {
        let far = t;
        near(px + ux * t, py + uy * t, touch + onLine, (i) => {
          if (lineOf[i] >= 0 || index.len[i] < 1e-3) return;
          const ax = seg[4 * i] - px, ay = seg[4 * i + 1] - py, bx = seg[4 * i + 2] - px, by = seg[4 * i + 3] - py;
          if (Math.abs(ay * ux - ax * uy) > onLine || Math.abs(by * ux - bx * uy) > onLine) return;
          const ta = ax * ux + ay * uy, tb = bx * ux + by * uy;
          // A short bit that hardly runs along the line belongs to something that crosses it.
          if (Math.abs(ta - tb) < 0.9 * index.len[i]) return;
          const lo = Math.min(ta * sign, tb * sign), hi = Math.max(ta * sign, tb * sign);
          if (lo > t * sign + touch || hi < t * sign - touch) return;
          lineOf[i] = id;
          weigh(pens.get(key(seg, i)), index.len[i]);
          if (hi > far * sign) far = hi * sign;
        });
        if (Math.abs(far - t) < 1e-6) return t;
        t = far;
      }
    };
    t1 = grow(t1, 1);
    t0 = grow(t0, -1);
    // Shorter pieces drawn over it, which touch neither end.
    for (let t = t0; t < t1; t += SWEEP_PT) {
      const mid = Math.min(t + SWEEP_PT / 2, t1);
      near(px + ux * mid, py + uy * mid, SWEEP_PT / 2, (i) => {
        if (lineOf[i] >= 0) return;
        const ax = seg[4 * i] - px, ay = seg[4 * i + 1] - py, bx = seg[4 * i + 2] - px, by = seg[4 * i + 3] - py;
        if (Math.abs(ay * ux - ax * uy) > onLine || Math.abs(by * ux - bx * uy) > onLine) return;
        const ta = ax * ux + ay * uy, tb = bx * ux + by * uy;
        if (Math.abs(ta - tb) >= 0.9 * index.len[i] && Math.min(ta, tb) >= t0 - touch && Math.max(ta, tb) <= t1 + touch) lineOf[i] = id;
      });
    }
    lines.push({ x0: px + ux * t0, y0: py + uy * t0, x1: px + ux * t1, y1: py + uy * t1, ux, uy, length: t1 - t0, pen, dashed });
  }
  return { lines, near, seg, lineOf };
}
