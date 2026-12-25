// Auto-trace: closed boxes and circles on the drawing, which mark where a pipe ends even when others leave from there: inspection
// chambers and manholes, pumps and risers. Which of them count is decided where pipes meet (joints.js). Pure.

const MIN_SIDE_PT = 4;
const MAX_SIDE_PT = 60;
const MAX_ASPECT = 2.5;
const CORNER_PT = 0.3;

/** @typedef {{ x: number, y: number, ux: number, uy: number, a: number, b: number, round: boolean, color: string }} Place
 *   centre, direction of its side a, half of each side (a circle has a = b = its radius) */

/**
 * @param {import('../pdf/lines.js').StyledLines} drawing
 * @returns {Place[]}
 */
export function placesOf(drawing) {
  const { seg, style, styles } = drawing;
  const found = [];
  const known = new Set();
  const add = (place) => {
    const key = [place.x, place.y, place.a, place.b].map((v) => Math.round(v * 2)).join();
    if (known.has(key)) return;
    known.add(key);
    found.push(place);
  };

  // Circles: joined chords, all vertices equally far from the middle.
  const n = style.length;
  for (let i = 0; i < n;) {
    let j = i;
    while (j + 1 < n && style[j + 1] === style[i] && Math.abs(seg[4 * j + 2] - seg[4 * j + 4]) < 0.01 && Math.abs(seg[4 * j + 3] - seg[4 * j + 5]) < 0.01) j += 1;
    const count = j - i + 1;
    if (count >= 8 && count <= 200 && Math.hypot(seg[4 * i] - seg[4 * j + 2], seg[4 * i + 1] - seg[4 * j + 3]) < CORNER_PT) {
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (let k = i; k <= j; k++) {
        x0 = Math.min(x0, seg[4 * k]); x1 = Math.max(x1, seg[4 * k]);
        y0 = Math.min(y0, seg[4 * k + 1]); y1 = Math.max(y1, seg[4 * k + 1]);
      }
      const x = (x0 + x1) / 2, y = (y0 + y1) / 2, r = (x1 - x0) / 2;
      let even = r >= MIN_SIDE_PT / 2 && r <= MAX_SIDE_PT / 2;
      for (let k = i; k <= j && even; k++) even = Math.abs(Math.hypot(seg[4 * k] - x, seg[4 * k + 1] - y) - r) < 0.08 * r;
      if (even) add({ x, y, ux: 1, uy: 0, a: r, b: r, round: true, color: styles[style[i]].color });
    }
    i = j + 1;
  }

  // Boxes: four sides that meet at right angles, whether drawn in one go or as separate lines.
  const ends = new Map();
  const cell = (v) => Math.round(v / CORNER_PT);
  const sides = [];
  const white = styles.map((s) => s.color === '#ffffff');
  for (let i = 0; i < n; i++) {
    if (white[style[i]]) continue;
    const l = Math.hypot(seg[4 * i + 2] - seg[4 * i], seg[4 * i + 3] - seg[4 * i + 1]);
    if (l < MIN_SIDE_PT || l > MAX_SIDE_PT) continue;
    const k = sides.push(i) - 1;
    for (const e of [0, 1]) {
      const key = cell(seg[4 * i + 2 * e]) * 1048576 + cell(seg[4 * i + 2 * e + 1]);
      const list = ends.get(key);
      if (list) list.push(2 * k + e);
      else ends.set(key, [2 * k + e]);
    }
  }
  /** The far ends of sides that leave a corner at a right angle to (ux, uy), on the side `turn`. */
  const turning = (x, y, ux, uy, turn) => {
    const out = [];
    const cx = cell(x), cy = cell(y);
    for (let gx = cx - 1; gx <= cx + 1; gx++) {
      for (let gy = cy - 1; gy <= cy + 1; gy++) {
        for (const ref of ends.get(gx * 1048576 + gy) ?? []) {
          const i = sides[ref >> 1], e = ref & 1;
          const px = seg[4 * i + 2 * e], py = seg[4 * i + 2 * e + 1];
          if (Math.abs(px - x) > CORNER_PT || Math.abs(py - y) > CORNER_PT) continue;
          const qx = seg[4 * i + 2 * (1 - e)], qy = seg[4 * i + 2 * (1 - e) + 1];
          const l = Math.hypot(qx - px, qy - py);
          if (Math.abs((qx - px) * ux + (qy - py) * uy) > 0.03 * l) continue;
          if (((qy - py) * ux - (qx - px) * uy) * turn > 0) out.push([qx, qy, l]);
        }
      }
    }
    return out;
  };
  for (const i of sides) {
    const ax = seg[4 * i], ay = seg[4 * i + 1], bx = seg[4 * i + 2], by = seg[4 * i + 3];
    const l = Math.hypot(bx - ax, by - ay);
    const ux = (bx - ax) / l, uy = (by - ay) / l;
    const from = turning(ax, ay, ux, uy, 1);
    if (!from.length) continue;
    const to = turning(bx, by, ux, uy, 1);
    for (const p of from) {
      for (const q of to) {
        if (Math.abs(p[2] - q[2]) > 2 * CORNER_PT || Math.max(l, p[2]) > MAX_ASPECT * Math.min(l, p[2])) continue;
        const closed = turning(p[0], p[1], (p[0] - ax) / p[2], (p[1] - ay) / p[2], -1).some((r) => Math.hypot(r[0] - q[0], r[1] - q[1]) < 2 * CORNER_PT);
        if (closed) add({ x: (ax + q[0]) / 2, y: (ay + q[1]) / 2, ux, uy, a: l / 2, b: p[2] / 2, round: false, color: styles[style[i]].color });
      }
    }
  }
  return found;
}

/** Is a point inside a place, or within `slack` of it? */
export function inPlace(place, x, y, slack = 0) {
  const dx = x - place.x, dy = y - place.y;
  if (place.round) return Math.hypot(dx, dy) <= place.a + slack;
  return Math.abs(dx * place.ux + dy * place.uy) <= place.a + slack && Math.abs(dy * place.ux - dx * place.uy) <= place.b + slack;
}
