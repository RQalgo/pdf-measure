// Auto-trace: which two lines are the walls of one pipe? A pipe can be drawn as one line that stands for it, or as two that show its
// width. Two lines side by side say little by themselves: they may as well be two pipes, or the gap between two pipes in a bundle. So every
// pair is judged by what else is drawn there (a centreline, a closed end, the mouth of a branch, a bend), and pairs of a width that has
// proved itself elsewhere on the drawing count more. Pure.

import { createGrid } from './grid.js';

/** @typedef {import('./ink.js').Line & { gap: number, dash: number }} Wall */
/**
 * @typedef {Object} Pair two lines side by side
 * @property {number} i the longer line @property {number} j @property {number} d distance between them
 * @property {number} side on which side of line i the other is, 1 or -1
 * @property {number} from @property {number} to where line j starts and ends, along line i @property {number} lo @property {number} hi where they face each other
 * @property {boolean} flush they start and end together @property {number} loose ends (0 to 2) where one goes on without the other
 * @property {boolean} partial they face each other for only a part of the shorter one: walls that are open in turn where branches join
 * @property {number} proof how strongly the drawing says that they are walls of one pipe; below 0 it says they are not
 * @property {number} rank smaller is taken first
 * @property {number[]} axes the lines that are its centreline @property {number[]} inside other lines along its inside
 * @property {number[]} hatching @property {number[]} across lines from wall to wall: closed ends, joints and hatching
 */

export const MAX_WIDTH_PT = 45; // widest pipe drawn as two walls
const PLAIN_WIDTH_PT = 16; // up to here two thin lines are walls when nothing speaks against it
const MIN_WIDTH_PT = 0.4;
const THICK_PT = 0.55; // heavier lines side by side are two pipes, unless something shows that they are walls
const HEAVIEST_PT = 1.1; // of the walls of a narrow pipe; those of a wide one may be a quarter of its width
export const SAME_PEN = 0.75;
const PARALLEL = 0.02; // sine
const CLOSE_PT = 7; // three lines within this are not three pipes
const APART_PT = 2.6; // two pipes drawn as lines are further apart than this
const UNEVEN = 0.6; // against a pair, for an end where one line goes on for no reason that can be seen
const HATCH = 6; // slanting lines from wall to wall
const MAX_GAP_PT = 12; // between the dashes of a wall
const MEET_PT = 0.35; // ends this close touch
export const SURE = 0.9; // proof that is enough by itself
const WIDTH_STEP = 0.03; // widths within 3 % are one size
const LEAST_REAL_MM = 8;
const MOST_REAL_MM = 1000;

/**
 * @param {Wall[]} lines
 * @param {{ at?: { x: number, y: number }, radius?: number, mmPerPt?: number, rough?: number }} [hints] `at`: the click, which says a lot when it falls between
 *   two lines; `mmPerPt`: real millimetres per point, when the page has a scale; `rough`: how far off the ends of lines read from a picture are
 * @returns {Pair[]} those that may be pipes, the surest first
 */
export function wallPairs(lines, { at, radius = 0, mmPerPt = 0, rough = 0 } = {}) {
  const near = createGrid(lines);
  let pairs = candidates(lines, near, rough).filter((p) => !mmPerPt || (p.d * mmPerPt >= LEAST_REAL_MM && p.d * mmPerPt <= MOST_REAL_MM));
  const turns = lines.map((l) => [turnsAt(l, 0, lines, near, rough), turnsAt(l, 1, lines, near, rough)]);
  const even = lines.map(() => []); // the lines that start and end together with each line
  for (const p of pairs) {
    if (!p.flush) continue;
    even[p.i].push(p.j);
    even[p.j].push(p.i);
  }
  for (const p of pairs) p.proof = evidence(p, lines, near, { turns, even, rough });
  pairs = pairs.filter((p) => !Number.isNaN(p.proof));

  // The lines of a hatching are no walls themselves.
  const hatched = new Set(pairs.flatMap((p) => (p.proof >= SURE ? p.hatching : [])));
  pairs = pairs.filter((p) => !hatched.has(p.i) && !hatched.has(p.j));

  // Widths that proved themselves, by the length they were seen on.
  const seen = new Map();
  const slot = (d) => Math.round(Math.log(d) / WIDTH_STEP);
  for (const p of pairs) if (Math.abs(p.proof) >= SURE) seen.set(slot(p.d), (seen.get(slot(p.d)) ?? 0) + Math.sign(p.proof) * Math.min(p.hi - p.lo, 100));
  const voice = (d) => [-1, 0, 1].reduce((sum, k) => sum + (seen.get(slot(d) + k) ?? 0), 0);
  const drift = [...seen.values()].reduce((sum, v) => sum + v, 0) / 10; // what the drawing does elsewhere, at any width

  const clicked = at ? around(at, radius, pairs, lines) : null;
  const kept = [];
  for (const p of pairs) {
    const l = lines[p.i], m = lines[p.j];
    if (p === clicked) p.proof += 3;
    const said = voice(p.d) || drift;
    const v = (p.d < APART_PT ? Math.max(said, 0) : said) + (clicked && Math.abs(p.d - clicked.d) <= WIDTH_STEP * p.d ? 50 : 0);
    const plain = p.d <= PLAIN_WIDTH_PT && Math.max(l.pen, m.pen) <= Math.max(THICK_PT, 0.1 * p.d);
    if (p.proof < 0 || (v < 0 && p.proof < SURE)) continue;
    if (!plain && p.proof < SURE && !(v > 0 && (p.loose === 0 || p.proof > 0))) continue;
    p.rank = (p.d * (p.flush ? 0.6 : 1 + p.loose) * 0.25 ** Math.min(p.proof, 4)) / (v > 0 ? 2 : 1);
    kept.push(p);
  }
  return kept.sort((a, b) => a.rank - b.rank || b.hi - b.lo - (a.hi - a.lo));
}

/** Both walls of a pipe have one weight. The edge of a filled shape has none. */
const samePen = (l, m) => !l.pen || !m.pen || Math.min(l.pen, m.pen) >= SAME_PEN * Math.max(l.pen, m.pen);

/** Lines that run side by side for a while. */
function candidates(lines, near, rough) {
  const pairs = [];
  lines.forEach((l, i) => {
    const wide = Math.min(MAX_WIDTH_PT, l.length / 1.2);
    const found = new Set();
    const steps = Math.max(1, Math.ceil(l.length / 40));
    for (let s = 0; s <= steps; s++) {
      const x = l.x0 + ((l.x1 - l.x0) * s) / steps, y = l.y0 + ((l.y1 - l.y0) * s) / steps;
      for (const j of near(x, y, Math.max(wide, l.length / steps / 2) + 1)) found.add(j);
    }
    for (const j of found) {
      const m = lines[j];
      if (j === i || m.length > l.length || (m.length === l.length && j < i)) continue; // each pair once, seen from its longer line
      if (Math.abs(m.ux * l.uy - m.uy * l.ux) > PARALLEL || !samePen(l, m)) continue;
      const d0 = (m.y0 - l.y0) * l.ux - (m.x0 - l.x0) * l.uy, d1 = (m.y1 - l.y0) * l.ux - (m.x1 - l.x0) * l.uy;
      const d = Math.abs(d0 + d1) / 2;
      if (d < MIN_WIDTH_PT || d > wide || Math.abs(d0 - d1) > 0.1 * d + 0.08) continue;
      const ta = (m.x0 - l.x0) * l.ux + (m.y0 - l.y0) * l.uy, tb = (m.x1 - l.x0) * l.ux + (m.y1 - l.y0) * l.uy;
      const from = Math.min(ta, tb), to = Math.max(ta, tb);
      const lo = Math.max(0, from), hi = Math.min(l.length, to);
      const blank = Math.max(l.gap, m.gap) + rough; // a row of dashes may end with a gap
      const slack = 1.5 * d + 0.3 + blank;
      const loose = (Math.abs(from) > slack ? 1 : 0) + (Math.abs(to - l.length) > slack ? 1 : 0);
      if (Math.max(l.pen, m.pen) > Math.max(HEAVIEST_PT, 0.25 * d) || hi - lo < (loose ? (rough ? 1.2 : 0.65) : 0.4) * d || l.length < 1.2 * d) continue;
      const even = 0.3 + 0.05 * d + blank;
      pairs.push({
        i, j, d, side: Math.sign(d0 + d1), lo, hi, from, to, loose, flush: Math.abs(from) < even && Math.abs(to - l.length) < even,
        partial: hi - lo < (loose ? 0.8 : 0.3) * m.length || (loose > 0 && hi - lo < 1.2 * d), proof: 0, rank: 0,
        axes: [], inside: [], across: [], hatching: [],
      });
    }
  });
  return pairs;
}

/** To which side of a line others go off from its end: { left, right }, the numbers of those lines. Left is the side of (-uy, ux). */
function turnsAt(l, e, lines, near, rough) {
  const x = e ? l.x1 : l.x0, y = e ? l.y1 : l.y0;
  const turn = { left: [], right: [] };
  for (const k of near(x, y, MEET_PT + MAX_GAP_PT + rough)) {
    const c = lines[k];
    if (c === l) continue;
    for (const end of [0, 1]) {
      if (Math.hypot((end ? c.x1 : c.x0) - x, (end ? c.y1 : c.y0) - y) > MEET_PT + (l.pen + c.pen) / 2 + Math.max(l.gap, c.gap) + rough) continue;
      const out = (end ? -1 : 1) * (c.uy * l.ux - c.ux * l.uy);
      if (Math.abs(out) > 0.35) turn[out > 0 ? 'left' : 'right'].push(k);
    }
  }
  return turn;
}

/** What the other lines say about a pair: a number, or NaN when it is no pair at all. */
function evidence(p, lines, near, { turns, even, rough }) {
  const l = lines[p.i], m = lines[p.j];
  const point = (t, v) => ({ x: l.x0 + l.ux * t - l.uy * v * p.side, y: l.y0 + l.uy * t + l.ux * v * p.side });
  const along = (x, y) => (x - l.x0) * l.ux + (y - l.y0) * l.uy;
  const over = (x, y) => ((y - l.y0) * l.ux - (x - l.x0) * l.uy) * p.side;
  const blank = Math.max(l.gap, m.gap) + rough;
  const slack = 0.15 + 0.04 * p.d + blank;
  // Far apart, a closed shape may as well be a ring main that is drawn as one line, the more so when the line is heavy.
  const wide = p.d > PLAIN_WIDTH_PT;
  const closed = !wide ? 1 : Math.max(l.pen, m.pen) > THICK_PT ? 0.35 : 0.5;
  let proof = p.flush ? (wide ? 0.1 : 0.3) : 0;

  // A lighter or dashed line right in the middle is the pipe's centreline. Any other line along the inside is a wall of something else.
  const c0 = point((p.lo + p.hi) / 2, p.d / 2);
  const pen = Math.max(l.pen, m.pen);
  let covered = 0, alike = 0, outside = 0;
  const within = [], crossings = [], tees = [], hatching = [], slants = [];
  for (const k of near(c0.x, c0.y, (p.hi - p.lo) / 2 + p.d)) {
    const c = lines[k];
    if (k === p.i || k === p.j) continue;
    const a = along(c.x0, c.y0), b = along(c.x1, c.y1), va = over(c.x0, c.y0), vb = over(c.x1, c.y1);
    if (Math.abs(c.ux * l.uy - c.uy * l.ux) <= PARALLEL) {
      const v = (va + vb) / 2, both = Math.min(p.hi, Math.max(a, b)) - Math.max(p.lo, Math.min(a, b));
      if (both <= 0) continue;
      if (c.pen >= SAME_PEN * pen && Math.min(Math.abs(v + p.d / 2), Math.abs(v - 1.5 * p.d)) <= 0.03 * p.d + 0.05) outside += both;
      if (v < 0.02 || v > p.d - 0.02) continue;
      const middle = Math.abs(v - p.d / 2) <= 0.03 * p.d + 0.05;
      if (middle && (c.pen < SAME_PEN * pen || (c.dash > 0 && !l.dash))) {
        covered += both;
        p.axes.push(k);
      } else if (c.pen >= SAME_PEN * pen && middle) {
        alike += both;
        p.axes.push(k);
      } else if (c.pen >= SAME_PEN * pen && both > 0.5 * (p.hi - p.lo)) {
        p.inside.push(k);
        within.push(v);
      }
      continue;
    }
    const across = Math.abs(c.ux * l.ux + c.uy * l.uy) <= 0.05;
    if (!across && Math.min(va, vb) > -slack && Math.max(va, vb) < p.d + slack) (Math.abs(va - vb) > p.d - slack ? hatching : slants).push(k);
    if (!across || c.pen < SAME_PEN * pen) continue;
    if (a < p.lo + slack + 0.4 || a > p.hi - slack - 0.4) continue;
    // Straight across: from wall to wall it is a joint. Over one and up to the other it is a branch of a pipe that is one line.
    const lo = Math.min(va, vb), hi = Math.max(va, vb);
    const on = (v, w) => Math.abs(v - w) <= slack - blank + c.gap + 0.1;
    if (on(lo, 0) && on(hi, p.d)) p.across.push(k);
    else if (on(hi, 0) || on(lo, p.d)) tees.push(a);
    else if (((on(lo, 0) && hi > p.d + 2 * slack + 1) || (on(hi, p.d) && lo < -2 * slack - 1))) crossings.push(a);
  }
  const joints = p.across.length;
  // Lines at even distances from both walls are a pipe in its casing.
  proof -= 0.3 * within.filter((v) => !within.some((w) => w !== v && Math.abs(v + w - p.d) <= 0.03 * p.d + 0.05)).length;
  if (hatching.length >= HATCH) {
    proof += 1;
    // With the pieces that are cut short at its ends.
    p.hatching = [...hatching, ...slants.filter((k) => hatching.some((h) => Math.abs(lines[h].ux * lines[k].uy - lines[h].uy * lines[k].ux) < PARALLEL))];
    p.across.push(...p.hatching);
  }
  proof += Math.min(wide ? 0.3 : 1, 0.35 * joints);
  // Two pipes that are drawn as lines are not very close together. Of them speaks a branch that crosses one to get to the other, a little
  // also one that ends on one of them. Two side by side may be the walls of one branch.
  const apart = p.d >= APART_PT;
  const lone = (list) => list.filter((a) => !list.some((b) => b !== a && Math.abs(a - b) <= PLAIN_WIDTH_PT)).length;
  if (apart) proof -= lone(crossings) + Math.min(0.6, 0.2 * lone(tees));

  // The ends.
  const same = l.ux * m.ux + l.uy * m.uy > 0;
  const facing = p.side > 0 ? 'left' : 'right', away = p.side > 0 ? 'right' : 'left';
  // Seen from the other line its partner lies at the opposite side; its own left is turned round when it runs the other way.
  const [facingM, awayM] = same ? [away, facing] : [facing, away];
  for (const e of [0, 1]) {
    const tl = turns[p.i][e], tm = turns[p.j][same ? e : 1 - e];
    const shift = e ? p.to - l.length : -p.from; // how far the other line goes on beyond this one
    if (Math.abs(shift) <= slack + 0.3) {
      const caps = tl[facing].filter((k) => tm[facingM].includes(k));
      p.across.push(...caps);
      if (caps.length) proof += closed;
      else if (tl[away].length && tm[awayM].length && backed(point(e ? l.length : 0, p.d / 2), l, e, lines, near)) proof += 1;
    } else if (Math.abs(shift) <= 1.5 * p.d + 0.3 + blank) {
      // A bend: the longer wall turns towards the shorter, which turns away from it.
      const [inner, outer] = shift > 0 ? [tl[away], tm[facingM]] : [tm[awayM], tl[facing]];
      if (inner.length && outer.length) proof += 0.5;
      else if (apart) proof -= UNEVEN;
    } else {
      // One goes on alone: the other is open there for a branch.
      const open = shift < 0 ? tm[awayM].length && mouth(m, same ? e : 1 - e, lines, near, turns, awayM) : tl[away].length && mouth(l, e, lines, near, turns, away);
      if (open) proof += 1;
      else if (p.partial) return NaN;
      else if (apart) proof -= UNEVEN;
    }
  }
  // The centreline may look like the walls. Then three lines are no more than three lines, unless they are very close or the outer two
  // have proved that they are walls.
  const half = 0.5 * (p.hi - p.lo);
  if (covered > half) return proof + 2;
  const threesome = p.flush && p.d <= CLOSE_PT && p.axes.every((k) => even[k].every((o) => o === p.i || o === p.j));
  if (alike > half && outside < half && (threesome || proof >= SURE)) return proof + 1.5;
  p.axes = [];
  return proof;
}

/** Is there a line across, straight ahead of end e of l: the far wall of the pipe that a branch opens into? */
function backed(from, l, e, lines, near) {
  const ux = e ? l.ux : -l.ux, uy = e ? l.uy : -l.uy;
  for (let s = 8; s < MAX_WIDTH_PT + 8; s += 16) {
    for (const k of near(from.x + ux * s, from.y + uy * s, 8)) {
      const c = lines[k];
      const cross = c.ux * uy - c.uy * ux;
      if (Math.abs(cross) < 0.7) continue;
      const t = ((c.x0 - from.x) * -c.uy + (c.y0 - from.y) * c.ux) / (ux * -c.uy + uy * c.ux);
      const q = (from.x + ux * t - c.x0) * c.ux + (from.y + uy * t - c.y0) * c.uy;
      if (t > MIN_WIDTH_PT && t < MAX_WIDTH_PT && q > 0 && q < c.length) return true;
    }
  }
  return false;
}

/** Does a wall that turns off at end e go on after a gap, from where another line turns off to the same side? Then a branch opens there. */
function mouth(m, e, lines, near, turns, side) {
  const x = e ? m.x1 : m.x0, y = e ? m.y1 : m.y0, ux = e ? m.ux : -m.ux, uy = e ? m.uy : -m.uy;
  for (const k of near(x + (ux * MAX_WIDTH_PT) / 2, y + (uy * MAX_WIDTH_PT) / 2, MAX_WIDTH_PT / 2)) {
    const c = lines[k];
    if (c === m || Math.abs(c.ux * m.uy - c.uy * m.ux) > PARALLEL) continue;
    for (const end of [0, 1]) {
      const dx = (end ? c.x1 : c.x0) - x, dy = (end ? c.y1 : c.y0) - y;
      const t = dx * ux + dy * uy;
      if (t < MIN_WIDTH_PT || t > MAX_WIDTH_PT || Math.abs(dy * ux - dx * uy) > MEET_PT) continue;
      if ((end ? -1 : 1) * (c.ux * ux + c.uy * uy) < 0) continue; // it comes back instead of going on
      const its = c.ux * m.ux + c.uy * m.uy > 0 ? side : side === 'left' ? 'right' : 'left';
      if (turns[k][end][its].length) return true;
    }
  }
  return false;
}

/** The pair that a click falls between, clear of both lines and with no line in between. */
function around(at, radius, pairs, lines) {
  let best = null;
  const middles = new Set(pairs.flatMap((p) => (p.proof >= SURE ? p.axes : [])));
  for (const p of pairs) {
    if (middles.has(p.i) || middles.has(p.j)) continue;
    const l = lines[p.i];
    const t = (at.x - l.x0) * l.ux + (at.y - l.y0) * l.uy, v = ((at.y - l.y0) * l.ux - (at.x - l.x0) * l.uy) * p.side;
    if (t < p.lo || t > p.hi || v <= 0 || v >= p.d || p.proof < 0) continue;
    if (p.d > PLAIN_WIDTH_PT && p.loose && !p.proof) continue;
    if (Math.min(v, p.d - v) < Math.max(0.2 * p.d, 0.4 * radius)) continue;
    if (!best || (p.proof >= SURE) - (best.proof >= SURE) > 0 || ((p.proof >= SURE) === (best.proof >= SURE) && p.d < best.d)) best = p;
  }
  return best;
}
