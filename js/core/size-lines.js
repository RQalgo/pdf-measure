// Getting the drawn lines of a page ready for reading pipe sizes. Pure, and fit to run in a worker.
//
// Drawings arrive in pieces: dashes, and lines chopped up by the program that made the PDF. Pieces that form one straight
// line are joined, so that a dashed pipe is as easy to find as a solid one. Arrowheads are picked out before that.

const TOUCH_PT = 0.05;
const STRAIGHT_PT = 0.1;
const AXIS_PT = 0.02;
const GAP_PT = 3; // dashes of one line are at most this far apart
const OFFSET_STEP = 0.05;
const ARROW_MIN_PT = 1.5;
const ARROW_MAX_PT = 25;
const GRAINS = [0.24, 0.12, 0.1, 0.06, 0.05];

/**
 * Joins pieces that follow each other in the drawing and form one straight line, then the dashes of horizontal and vertical lines.
 * @param {Float32Array} lines x1, y1, x2, y2, width, colour each @returns {Float32Array} the same layout
 */
export function joinLines(lines) {
  const out = [];
  /** Horizontal and vertical lines by where they lie and how they are drawn. @type {Map<string, number[][]>} */
  const rails = new Map();
  const finish = (ax, ay, bx, by, w, c) => {
    const flat = Math.abs(by - ay) < AXIS_PT;
    if (!flat && Math.abs(bx - ax) >= AXIS_PT) {
      out.push(ax, ay, bx, by, w, c);
      return;
    }
    const key = `${flat ? 'h' : 'v'}${Math.round((flat ? ay : ax) / OFFSET_STEP)}/${w}/${c}`;
    const span = flat ? [Math.min(ax, bx), Math.max(ax, bx), ay] : [Math.min(ay, by), Math.max(ay, by), ax];
    const rail = rails.get(key);
    if (rail) rail.push(span);
    else rails.set(key, [span]);
  };
  let open = null;
  for (let i = 0; i < lines.length; i += 6) {
    const [ax, ay, bx, by, w, c] = [lines[i], lines[i + 1], lines[i + 2], lines[i + 3], lines[i + 4], lines[i + 5]];
    if (open && open.w === w && open.c === c && Math.abs(open.bx - ax) < TOUCH_PT && Math.abs(open.by - ay) < TOUCH_PT) {
      const dx = bx - open.ax;
      const dy = by - open.ay;
      const len = Math.hypot(dx, dy);
      const bend = len > 0 ? Math.abs((open.bx - open.ax) * dy - (open.by - open.ay) * dx) / len : Infinity;
      if (open.bend + bend <= STRAIGHT_PT && (bx - ax) * (open.bx - open.ax) + (by - ay) * (open.by - open.ay) >= 0) {
        Object.assign(open, { bx, by, bend: open.bend + bend });
        continue;
      }
    }
    if (open) finish(open.ax, open.ay, open.bx, open.by, open.w, open.c);
    open = { ax, ay, bx, by, w, c, bend: 0 };
  }
  if (open) finish(open.ax, open.ay, open.bx, open.by, open.w, open.c);
  for (const [key, spans] of rails) {
    const flat = key[0] === 'h';
    const [, w, c] = key.split('/').map(Number);
    spans.sort((a, b) => a[0] - b[0]);
    let [from, to, off] = spans[0];
    const put = () => (flat ? out.push(from, off, to, off, w, c) : out.push(off, from, off, to, w, c));
    for (const span of spans) {
      if (span[0] > to + GAP_PT) {
        put();
        [from, to, off] = span;
      } else to = Math.max(to, span[1]);
    }
    put();
  }
  return Float32Array.from(out);
}

/**
 * The arrowheads of a page: slim triangles with two equal sides.
 * @param {Float32Array} lines as read, not joined @returns {Float32Array} tip x, y, middle of the base x, y, colour each
 */
export function findArrows(lines) {
  const out = [];
  const seen = new Set();
  const meet = (i, j) => Math.abs(lines[i + 2] - lines[j]) < TOUCH_PT && Math.abs(lines[i + 3] - lines[j + 1]) < TOUCH_PT;
  for (let i = 0; i + 17 < lines.length; i += 6) {
    if (!meet(i, i + 6) || !meet(i + 6, i + 12) || !meet(i + 12, i)) continue;
    const side = [0, 6, 12].map((k) => Math.hypot(lines[i + k + 2] - lines[i + k], lines[i + k + 3] - lines[i + k + 1]));
    const base = side.indexOf(Math.min(...side));
    const [p, q] = [side[(base + 1) % 3], side[(base + 2) % 3]];
    if (Math.max(p, q) > ARROW_MAX_PT || Math.min(p, q) < ARROW_MIN_PT || Math.abs(p - q) > 0.08 * p || side[base] > 0.75 * p) continue;
    const tip = i + 6 * ((base + 2) % 3); // where the two long sides meet
    const b = i + 6 * base;
    const key = `${Math.round(lines[tip] * 5)}/${Math.round(lines[tip + 1] * 5)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(lines[tip], lines[tip + 1], (lines[b] + lines[b + 2]) / 2, (lines[b + 1] + lines[b + 3]) / 2, lines[i + 5]);
  }
  return Float32Array.from(out);
}

const LEADER_JOIN_PT = 0.7;
const LEADER_MIN_PIECE_PT = 1;
const LEADER_DEPTH = 8;
const LEADER_NODES = 40;

/**
 * Follows the line behind every arrowhead back to its loose ends, where the text it belongs to stands.
 * @param {Float32Array} lines as read @param {Float32Array} arrows from `findArrows`
 * @returns {Float32Array} tip x, y, loose end x, y and colour of each pair
 */
export function findLeaders(lines, arrows) {
  const colours = new Set();
  for (let a = 0; a < arrows.length; a += 5) colours.add(arrows[a + 4]);
  /** Ends of lines by place: 4 * line offset + which end. @type {Map<number, number[]>} */
  const ends = new Map();
  const keyOf = (cx, cy) => (cx + 1000) * 100000 + cy + 1000;
  for (let i = 0; i < lines.length; i += 6) {
    if (!colours.has(lines[i + 5]) || Math.hypot(lines[i + 2] - lines[i], lines[i + 3] - lines[i + 1]) < LEADER_MIN_PIECE_PT) continue;
    for (const e of [0, 2]) {
      const key = keyOf(Math.floor(lines[i + e]), Math.floor(lines[i + e + 1]));
      const cell = ends.get(key);
      if (cell) cell.push(i + e);
      else ends.set(key, [i + e]);
    }
  }
  const meeting = (x, y, colour) => {
    const found = [];
    for (let cx = Math.floor(x - LEADER_JOIN_PT); cx <= Math.floor(x + LEADER_JOIN_PT); cx++) {
      for (let cy = Math.floor(y - LEADER_JOIN_PT); cy <= Math.floor(y + LEADER_JOIN_PT); cy++) {
        for (const at of ends.get(keyOf(cx, cy)) ?? []) {
          const line = at - (at % 6);
          if (lines[line + 5] === colour && Math.hypot(lines[at] - x, lines[at + 1] - y) <= LEADER_JOIN_PT) found.push(at);
        }
      }
    }
    return found;
  };
  const out = [];
  for (let a = 0; a < arrows.length; a += 5) {
    const [tx, ty, bx, by, colour] = arrows.subarray(a, a + 5);
    const size = Math.hypot(tx - bx, ty - by);
    const inHead = (x, y) => Math.hypot(x - tx, y - ty) < 1.2 * size && Math.hypot(x - bx, y - by) < 1.2 * size;
    const used = new Set();
    const queue = [{ x: tx, y: ty, depth: 0 }, { x: bx, y: by, depth: 0 }];
    for (let k = 0; k < queue.length && k < LEADER_NODES; k++) {
      const { x, y, depth } = queue[k];
      let on = 0;
      for (const at of meeting(x, y, colour)) {
        const line = at - (at % 6);
        if (used.has(line)) continue;
        const far = at % 6 === 0 ? line + 2 : line;
        if (depth === 0 && inHead(lines[far], lines[far + 1])) continue; // a side of the arrowhead itself
        used.add(line);
        on += 1;
        if (depth < LEADER_DEPTH) queue.push({ x: lines[far], y: lines[far + 1], depth: depth + 1 });
      }
      if (depth > 0 && !on) out.push(tx, ty, x, y, colour);
    }
  }
  return Float32Array.from(out);
}

/** The step the coordinates of a page are rounded to (0 when they are not): widths can't be told apart more finely. */
export function grainOf(lines) {
  const step = Math.max(6, 6 * Math.floor(lines.length / 6 / 500));
  let values = 0;
  const hits = GRAINS.map(() => 0);
  for (let i = 0; i < lines.length; i += step) {
    for (let k = 0; k < 4; k++) {
      values += 1;
      GRAINS.forEach((g, j) => { if (Math.abs(lines[i + k] / g - Math.round(lines[i + k] / g)) * g < 0.004) hits[j] += 1; });
    }
  }
  return values < 40 ? 0 : GRAINS[hits.findIndex((h) => h > 0.8 * values)] ?? 0;
}
