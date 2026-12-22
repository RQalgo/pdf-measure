// Pipe sizes: a best guess of the DN of every stretch of a route, from what is printed and drawn around it. Pure.
//
// A stretch is the part of a route between two of the user's own points or fittings, and has one size. Clues, best first:
//   1. a size the user set;
//   2. a size label that belongs to the pipe: its leader points at it (`anchorsOf`), or it has no leader, stands beside the pipe
//      and reads along it, and no other pipe of the same colour is a better fit;
//   3. such a label further along the same straight pipe;
//   4. the width the pipe is drawn with (line thickness, or the distance between the two walls), when labelled pipes on
//      this page show which size that width means;
//   5. the size of the stretch before it on the route (or after it, up to the first known one);
//   6. the size of a route it joins, or of the nearest label on a pipe of its colour.
// Everything but 1 and 2 is a guess, and so is a label that fits two pipes about equally. Nothing is assumed about colours or
// line weights: they are learned from the routes and labels of the page.

import { findArrows, findLeaders, grainOf, joinLines } from './size-lines.js';

const RAD = Math.PI / 180;
const PARALLEL_COS = Math.cos(3 * RAD);
const LABEL_PARALLEL_COS = Math.cos(8 * RAD);
const MIN_LINE_PT = 1.5;
const CELL_PT = 48;
const ON_PIPE_PT = 1.4; // a route is this close to a line it was traced on
const SAME_LINE_PT = 0.15;
const EVEN_GAPS = 1.35; // walls, centreline and fills of one pipe are evenly spaced to within this ratio
const SAMPLES = [0.5, 0.25, 0.75, 0.12, 0.88];
const STEADY = 3; // of the SAMPLES
const WIDTH_TOL = 0.05;
const WIDTH_TOL_PT = 0.03;
const LABEL_REACH = 4; // text heights from the middle of a label to its pipe
const CLEAR_WINNER = 1.5; // the next pipe is at least this much further away
const LEADER_START = 0.9; // text heights from an end of the label
const LEADER_PIECES = 6;
const LEADER_JOIN_PT = 0.6;
const ARROW = 1.2; // an arrowhead's sides are at most this many text heights long
const JOINS_PT = 1.5;
const INSULATION_MM = 80;
const LED_ALONG = 1.5; // text heights between a label's end and the end of its leader
const LED_ACROSS = 0.4;
const MIN_PIPE_PT = 2;
const TIP_PT = 0.7;
const LONGER = 4;
const OFF_PT = 20;
const FURTHER_PT = 400;
const SHORT_PT = 10;
const ALONE_LINES = 200;
const ALONE_SHARE = 0.4;
const CLASH_SHARE = 0.2;
const AGREE = 0.85; // share of the labels at one drawn width that must state the same size; on a page with one line weight they do not
/** Outside diameters run from a little under the DN (thin plastic) to well over it (small steel pipe). */
const OD_MIN = 0.85;
const OD_MAX = 1.45;

/** Outside diameters in mm by DN (steel pipe), for a size that no label on the page shows the drawn width of. */
const OUTSIDE = new Map([[15, 21.3], [20, 26.9], [25, 33.7], [32, 42.4], [40, 48.3], [50, 60.3], [65, 76.1], [80, 88.9], [100, 114.3], [125, 139.7], [150, 168.3],
  [200, 219.1], [250, 273], [300, 323.9], [350, 355.6], [400, 406.4], [450, 457], [500, 508], [600, 610]]);
/** Sizes to choose from when setting one by hand. */
export const STANDARD = [15, 20, 25, 32, 40, 50, 65, 80, 100, 125, 150, 200, 225, 250, 300, 350, 375, 400, 450, 500, 600];

/** @typedef {{ dn: number, how: 'user'|'label'|'guess', why: string, label?: number }} PipeSize  `label`: index of the label read */

/** How far apart two drawn widths may be and still be the same, in page points. */
const widthTol = (a, b, grain) => Math.max(WIDTH_TOL_PT, 2.1 * grain, WIDTH_TOL * Math.max(a, b));
/** Whether two pipes are drawn alike: both with walls or both without, equally wide, insulation included. */
const alike = (p, q, grain) => p.walls === q.walls && Math.abs(p.full - q.full) <= widthTol(p.full, q.full, grain);

const keyOf = (cx, cy) => (cx + 1000) * 100000 + cy + 1000;

/**
 * The lines of a page worth keeping, and which of them pass through each cell of a grid. All typed arrays, so it can be
 * built in a worker (sizes/worker.js) and handed over.
 * @param {Float32Array} read x1, y1, x2, y2, width, colour each
 * @returns {{ leaders: Float32Array, grain: number, lines: Float32Array, keys: Float64Array, starts: Uint32Array, ids: Uint32Array }} the lines in cell `keys[c]`
 *   are `ids[starts[c]]` to `ids[starts[c + 1] - 1]`
 */
export function indexLines(read) {
  const leaders = findLeaders(read, findArrows(read));
  const grain = grainOf(read);
  const lines = joinLines(read);
  const kept = [];
  for (let i = 0; i < lines.length; i += 6) {
    if (Math.hypot(lines[i + 2] - lines[i], lines[i + 3] - lines[i + 1]) >= MIN_LINE_PT) kept.push(i);
  }
  const L = new Float32Array(kept.length * 6);
  kept.forEach((from, k) => L.set(lines.subarray(from, from + 6), k * 6));

  /** Lines by the cells they pass through. @type {Map<number, number[]>} */
  const cells = new Map();
  let entries = 0;
  for (let i = 0; i < kept.length; i++) {
    const o = 6 * i;
    const steps = Math.ceil(Math.hypot(L[o + 2] - L[o], L[o + 3] - L[o + 1]) / (CELL_PT / 2));
    let last = -1;
    for (let s = 0; s <= steps; s++) {
      const key = keyOf(Math.floor((L[o] + ((L[o + 2] - L[o]) * s) / steps) / CELL_PT), Math.floor((L[o + 1] + ((L[o + 3] - L[o + 1]) * s) / steps) / CELL_PT));
      if (key === last) continue;
      last = key;
      entries += 1;
      const cell = cells.get(key);
      if (cell) cell.push(i);
      else cells.set(key, [i]);
    }
  }
  const keys = Float64Array.from(cells.keys());
  const starts = new Uint32Array(cells.size + 1);
  const ids = new Uint32Array(entries);
  let c = 0;
  for (const cell of cells.values()) {
    ids.set(cell, starts[c]);
    starts[c + 1] = starts[c] + cell.length;
    c += 1;
  }
  return { leaders, grain, lines: L, keys, starts, ids };
}

/**
 * What was read from one page, indexed for lookups by place.
 * @param {{ labels: import('../pdf/size-labels.js').SizeLabel[], lines?: Float32Array, index?: ReturnType<typeof indexLines> }} read
 *   `lines`: x1, y1, x2, y2, width, colour each; or `index`, when `indexLines` has been run on them already
 */
export function createEvidence({ labels, lines, index = indexLines(lines) }) {
  const { lines: L, starts, ids } = index;
  const cells = new Map();
  index.keys.forEach((key, c) => cells.set(key, c));

  /** Indexes of the lines that pass near a point (within `r`, and some further ones). */
  function near(x, y, r) {
    const found = new Set();
    const pad = r + CELL_PT / 4; // a line is entered at steps of half a cell, so it can clip a corner unseen
    for (let cx = Math.floor((x - pad) / CELL_PT); cx <= Math.floor((x + pad) / CELL_PT); cx++) {
      for (let cy = Math.floor((y - pad) / CELL_PT); cy <= Math.floor((y + pad) / CELL_PT); cy++) {
        const c = cells.get(keyOf(cx, cy));
        if (c === undefined) continue;
        for (let k = starts[c]; k < starts[c + 1]; k++) found.add(ids[k]);
      }
    }
    return found;
  }

  /**
   * The lines parallel to (ux, uy) that pass beside a point, with how far to the side they are (positive = clockwise as seen).
   * @returns {{ off: number, w: number, colour: number, len: number }[]} sorted by `off`
   */
  function beside(x, y, ux, uy, r, cos = PARALLEL_COS) {
    const out = [];
    for (const i of near(x, y, r)) {
      const o = 6 * i;
      const dx = L[o + 2] - L[o];
      const dy = L[o + 3] - L[o + 1];
      const len = Math.hypot(dx, dy);
      const c = (dx * ux + dy * uy) / len;
      if (Math.abs(c) < cos) continue;
      const s = ((x - L[o]) * ux + (y - L[o + 1]) * uy) / c; // where the line across (x, y) meets it
      if (s < -0.5 || s > len + 0.5) continue;
      const off = (L[o] + (dx / len) * s - x) * -uy + (L[o + 1] + (dy / len) * s - y) * ux;
      if (Math.abs(off) <= r) out.push({ off, w: L[o + 4], colour: L[o + 5], len });
    }
    return out.sort((a, b) => a.off - b.off);
  }

  return { labels, lines: L, leaders: index.leaders, grain: index.grain, near, beside };
}

/** Whether a pipe drawn `w` page points wide at 1:n could be one of the sizes. */
function plausible(w, n, sizes) {
  const mm = ((w * 25.4) / 72) * n;
  return sizes.some((dn) => mm >= dn * OD_MIN && mm <= dn * OD_MAX);
}

/**
 * The pipe drawn at offset 0 among parallel lines of one colour: its middle and width. Two walls (with or without lines
 * between them) give the distance between the walls, a single line its thickness.
 * @returns {{ mid: number, w: number, walls: boolean, score: number }|null} the lower the score, the better the fit
 */
function pipeAt(lines, { n, sizes, reach, single }, colour) {
  const wrap = n ? Math.max(0.6, ((INSULATION_MM / n) * 72) / 25.4) : 1.5;
  const offs = [];
  let thick = 0;
  let nearest = Infinity;
  for (const l of lines) {
    if (!offs.length || l.off - offs.at(-1) > SAME_LINE_PT) offs.push(l.off);
    if (Math.abs(l.off) < Math.abs(nearest) - SAME_LINE_PT) {
      nearest = l.off;
      thick = l.w;
    } else if (Math.abs(l.off - nearest) <= SAME_LINE_PT) thick = Math.max(thick, l.w);
  }
  let best = null;
  for (let i = 0; i < offs.length && !single.has(colour); i++) {
    let min = Infinity;
    let max = 0;
    for (let j = i + 1; j < offs.length; j++) {
      const gap = offs[j] - offs[j - 1];
      min = Math.min(min, gap);
      max = Math.max(max, gap);
      if (max > EVEN_GAPS * min) break;
      const w = offs[j] - offs[i];
      if (offs[i] > ON_PIPE_PT || offs[j] < -ON_PIPE_PT) continue;
      if (n ? !plausible(w, n, sizes) : w > reach) continue;
      const mid = (offs[i] + offs[j]) / 2;
      // Insulation: one more line on each side, equally far out, that isn't the wall of the next pipe.
      const before = i > 0 ? offs[i] - offs[i - 1] : Infinity;
      const after = j < offs.length - 1 ? offs[j + 1] - offs[j] : Infinity;
      const nextPipe = (gap) => Math.abs(gap - w) < 0.15 * w;
      const wrapped = Math.max(before, after) <= wrap && Math.abs(before - after) <= 0.15 + 0.25 * Math.max(before, after)
        && !(i > 1 && nextPipe(offs[i - 1] - offs[i - 2])) && !(j < offs.length - 2 && nextPipe(offs[j + 2] - offs[j + 1]));
      const more = !wrapped && ((i > 0 && offs[i] - offs[i - 1] <= EVEN_GAPS * min) || (j < offs.length - 1 && offs[j + 1] - offs[j] <= EVEN_GAPS * min));
      const full = wrapped ? w + before + after : w;
      const score = Math.abs(mid) / full + (more ? 0.4 : 0) - (wrapped ? 0.2 : 0);
      if (!best || score < best.score) best = { mid, w, full, walls: true, score };
    }
  }
  if (best && best.score < 0.75) return best;
  return Math.abs(nearest) <= ON_PIPE_PT ? { mid: nearest, w: thick, full: thick, walls: false, score: 1 + Math.abs(nearest) } : null;
}

const byColour = (lines) => {
  const groups = new Map();
  for (const l of lines) (groups.get(l.colour) ?? groups.set(l.colour, []).get(l.colour)).push(l);
  return groups;
};

/** How the pipe under a stretch is drawn: the answer most of a few places along it agree on, or null. */
function drawnPipe(evidence, s, options) {
  const { len } = s;
  const votes = [];
  for (const t of SAMPLES) {
    const x = s.a.x + (s.b.x - s.a.x) * t;
    const y = s.a.y + (s.b.y - s.a.y) * t;
    for (const [colour, lines] of byColour(evidence.beside(x, y, s.ux, s.uy, options.reach + ON_PIPE_PT))) {
      const pipe = pipeAt(lines, options, colour);
      if (!pipe) continue;
      const same = votes.find((v) => v.colour === colour && alike(v, pipe, evidence.grain));
      if (same) {
        same.count += 1;
        same.score += pipe.score;
      } else votes.push({ ...pipe, colour, count: 1 });
    }
  }
  const rank = (v) => v.count - (0.5 * v.score) / v.count - (v.walls ? 0 : 0.5) + (v.colour === options.colour ? 1.5 : 0);
  const best = votes.sort((a, b) => rank(b) - rank(a))[0];
  return best && best.count >= (len < SHORT_PT ? 1 : options.steady ?? STEADY) ? best : null; // seen at one or two places only, it may be a gap between two pipes
}

/** Follows thin lines from the ends of a label. Returns where they lead (page points), best first. */
function leaderTargets(evidence, label, isPipeColour) {
  const { lines: L } = evidence;
  const starts = [];
  const reach = LEADER_START * label.h;
  for (const i of evidence.near(label.x, label.y, label.half + 2 * label.h)) {
    if (isPipeColour(L[6 * i + 5])) continue;
    for (const e of [0, 2]) {
      const dx = L[6 * i + e] - label.x;
      const dy = L[6 * i + e + 1] - label.y;
      const along = Math.abs(dx * label.ux + dy * label.uy) - label.half;
      const across = dy * label.ux - dx * label.uy;
      if (along < -0.5 * label.h || along > reach || Math.abs(across) > LEADER_START * label.h) continue;
      starts.push({ i, e, d: Math.abs(along) + 0.3 * Math.abs(across) });
    }
  }
  starts.sort((a, b) => a.d - b.d);
  const targets = [];
  for (const start of starts.slice(0, 6)) {
    const used = new Set([start.i]);
    let at = { i: start.i, e: 2 - start.e };
    const first = { x: L[6 * start.i + start.e], y: L[6 * start.i + start.e + 1] };
    let path = [];
    for (let k = 0; k < LEADER_PIECES; k++) {
      const x = L[6 * at.i + at.e];
      const y = L[6 * at.i + at.e + 1];
      const piece = Math.hypot(x - L[6 * at.i + 2 - at.e], y - L[6 * at.i + 3 - at.e]);
      if (k > 0 && Math.hypot(x - first.x, y - first.y) < LEADER_JOIN_PT) { // back where it began: an outline, not a leader
        path = [];
        break;
      }
      path.push({ x, y, d: start.d + k * 0.01, piece });
      let next = null;
      for (const j of evidence.near(x, y, LEADER_JOIN_PT)) {
        if (used.has(j) || L[6 * j + 5] !== L[6 * start.i + 5]) continue;
        const e = [0, 2].find((q) => Math.hypot(L[6 * j + q] - x, L[6 * j + q + 1] - y) <= LEADER_JOIN_PT);
        if (e === undefined) continue;
        const len = Math.hypot(L[6 * j] - L[6 * j + 2], L[6 * j + 1] - L[6 * j + 3]);
        if (!next || len > next.len) next = { i: j, e: 2 - e, len };
      }
      if (!next) break;
      used.add(next.i);
      at = next;
    }
    // Only the tip counts, not the bends on the way: the last point, and the ones before it as far as an arrowhead reaches.
    for (let k = path.length - 1; k >= 0; k--) {
      targets.push(path[k]);
      if (path[k].piece > ARROW * label.h) break;
    }
  }
  return targets;
}

/**
 * Where the leader of each label points, for leaders that end in an arrowhead. Kept with the evidence.
 * @param {ReturnType<typeof createEvidence>} evidence @returns {Map<number, { x: number, y: number, ink: number }[]>} by label; `ink`: the leader's colour
 */
function arrowTips(evidence) {
  if (evidence.tips) return evidence.tips;
  const { labels, leaders } = evidence;
  const best = new Map(); // of each loose end: the label it is nearest to
  for (let i = 0; i < leaders.length; i += 5) {
    labels.forEach((label, li) => {
      const dx = leaders[i + 2] - label.x;
      const dy = leaders[i + 3] - label.y;
      const along = Math.max(Math.abs(dx * label.ux + dy * label.uy) - label.half, 0);
      const across = dy * label.ux - dx * label.uy;
      if (along > LED_ALONG * label.h || across < -label.up - LED_ACROSS * label.h || across > label.down + LED_ACROSS * label.h) return;
      const d = along + 0.3 * Math.abs(across);
      if (!best.has(i) || d < best.get(i).d) best.set(i, { li, d });
    });
  }
  evidence.tips = new Map();
  for (const [i, { li }] of best) {
    const tip = { x: leaders[i], y: leaders[i + 1], ink: leaders[i + 4] };
    const tips = evidence.tips.get(li);
    if (!tips) evidence.tips.set(li, [tip]);
    else if (!tips.some((t) => Math.hypot(t.x - tip.x, t.y - tip.y) < 0.5)) tips.push(tip);
  }
  return evidence.tips;
}

/** The pipes drawn at a point, in every direction and colour: { pipe, ux, uy }. `ink`: the colour of a leader that ends there. */
function pipesAt(evidence, x, y, options, ink = null) {
  const { lines: L } = evidence;
  const found = [];
  const angles = [];
  for (const i of evidence.near(x, y, options.reach)) {
    const o = 6 * i;
    const dx = L[o + 2] - L[o];
    const dy = L[o + 3] - L[o + 1];
    const len = Math.hypot(dx, dy);
    if (len < MIN_PIPE_PT) continue;
    const along = ((x - L[o]) * dx + (y - L[o + 1]) * dy) / len;
    const across = Math.abs((x - L[o]) * dy - (y - L[o + 1]) * dx) / len;
    if (along < -ON_PIPE_PT || along > len + ON_PIPE_PT || across > options.reach) continue;
    if (L[o + 5] === ink && Math.min(Math.hypot(L[o] - x, L[o + 1] - y), Math.hypot(L[o + 2] - x, L[o + 3] - y)) < TIP_PT) continue; // the leader or its arrowhead
    if (!angles.some((a) => Math.abs(a.ux * dx + a.uy * dy) / len > PARALLEL_COS)) angles.push({ ux: dx / len, uy: dy / len });
  }
  for (const { ux, uy } of angles) {
    for (const [colour, lines] of byColour(evidence.beside(x, y, ux, uy, options.reach + ON_PIPE_PT))) {
      const pipe = pipeAt(lines, options, colour);
      if (!pipe) continue;
      const own = lines.filter((l) => Math.abs(l.off - pipe.mid) <= pipe.full / 2 + SAME_LINE_PT);
      found.push({ pipe: { ...pipe, colour }, ux, uy, long: Math.max(...own.map((l) => l.len)) >= LONGER * pipe.full });
    }
  }
  // Across the end of a pipe or a reducer there are short lines too: a pipe is longer than it is wide.
  return found.some((f) => f.long) ? found.filter((f) => f.long) : found;
}

/**
 * Which pipe each leader points at. Pipes cross and run side by side, so a tip often lies on several: the service named in the
 * label (a word such as SUPPLY or its short form) goes with the colour its labels point at most, and a size with the width it is drawn at elsewhere.
 * @returns {{ li: number, x: number, y: number, pipe: any, ux: number, uy: number, sure: boolean }[]}
 */
function anchorsOf(evidence, options) {
  const key = `${options.n}/${[...options.single].sort().join()}`;
  evidence.anchors ??= new Map();
  if (!evidence.anchors.has(key)) evidence.anchors.set(key, findAnchors(evidence, options));
  return evidence.anchors.get(key);
}

function findAnchors(evidence, options) {
  const { labels, grain } = evidence;
  const spots = [];
  for (const [li, tips] of arrowTips(evidence)) {
    for (const tip of tips) {
      const pipes = pipesAt(evidence, tip.x, tip.y, options, tip.ink);
      if (pipes.length) spots.push({ li, ...tip, pipes });
    }
  }
  // Colours that leaders point at, against how often the same colours are found a little way off.
  const hits = new Map();
  const count = (map, key, by = 1) => map.set(key, (map.get(key) ?? 0) + by);
  const coloursOf = (pipes) => new Set(pipes.map((p) => p.pipe.colour));
  const around = new Map();
  for (const spot of spots) {
    for (const c of coloursOf(spot.pipes)) count(hits, c);
    for (const [dx, dy] of [[OFF_PT, OFF_PT], [-OFF_PT, OFF_PT], [OFF_PT, -OFF_PT], [-OFF_PT, -OFF_PT]]) {
      for (const c of coloursOf(pipesAt(evidence, spot.x + dx, spot.y + dy, options))) count(around, c, 0.25);
    }
  }
  const total = spots.length;
  const pull = new Map([...hits].map(([c, k]) => [c, (k - (around.get(c) ?? 0)) / total]));
  const services = new Map();
  for (const spot of spots) {
    const { service } = labels[spot.li];
    if (!service) continue;
    if (!services.has(service)) services.set(service, { all: 0, colours: new Map() });
    const s = services.get(service);
    s.all += 1;
    for (const c of coloursOf(spot.pipes)) count(s.colours, c);
  }
  const affinity = (li, c) => {
    const s = services.get(labels[li].service);
    if (!s || s.all < 2) return pull.get(c);
    const mine = (s.colours.get(c) ?? 0) / s.all;
    const rest = total > s.all ? (hits.get(c) - (s.colours.get(c) ?? 0)) / (total - s.all) : 0;
    return mine - 0.5 * rest + 0.5 * pull.get(c);
  };
  for (const spot of spots) {
    const score = new Map([...coloursOf(spot.pipes)].map((c) => [c, affinity(spot.li, c)]));
    const top = Math.max(...score.values());
    spot.pipes = spot.pipes.filter((p) => score.get(p.pipe.colour) >= top - 0.05);
  }
  // Tips on one pipe teach how wide each size is drawn; the others then go to the pipe that fits their size best.
  const learned = new Map();
  const teach = (dn, pipe) => (learned.get(dn) ?? learned.set(dn, []).get(dn)).push(pipe);
  const single = (spot) => spot.pipes.every((p) => alike(p.pipe, spot.pipes[0].pipe, grain));
  for (const spot of spots) if (single(spot)) teach(labels[spot.li].dn, spot.pipes[0].pipe);
  const like = (dn, pipe) => (learned.get(dn) ?? []).filter((q) => alike(q, pipe, grain)).length;
  const anchors = [];
  for (const spot of spots) {
    const { dn } = labels[spot.li];
    const fit = (p) => {
      let others = 0;
      for (const [d] of learned) if (d !== dn) others = Math.max(others, like(d, p.pipe));
      const own = like(dn, p.pipe) - (single(spot) ? 1 : 0);
      return (own - others) / (own + others + 1) - 0.3 * Math.min(1, Math.abs(p.pipe.mid) / Math.max(p.pipe.full, 0.5)) + (p.pipe.walls ? 0.2 : 0);
    };
    const ranked = spot.pipes.map((p) => ({ p, fit: fit(p) })).sort((a, b) => b.fit - a.fit);
    // Drawn as another size everywhere else: the leader points past this pipe at one that is hidden or ends here.
    anchors.push({ li: spot.li, x: spot.x, y: spot.y, ...ranked[0].p, sure: ranked[0].fit > -0.45 });
  }
  return anchors;
}

/**
 * Whether the long lines of a colour mostly stand alone, so that a pipe is one line and never two walls. Kept with the evidence.
 * @param {ReturnType<typeof createEvidence>} evidence
 */
function standsAlone(evidence, colour, reach) {
  evidence.alone ??= new Map();
  const key = `${colour}/${reach}`;
  if (evidence.alone.has(key)) return evidence.alone.get(key);
  const { lines: L } = evidence;
  const longest = [];
  for (let o = 0; o < L.length; o += 6) if (L[o + 5] === colour) longest.push({ o, len: Math.hypot(L[o + 2] - L[o], L[o + 3] - L[o + 1]) });
  longest.sort((a, b) => b.len - a.len);
  let total = 0;
  let alone = 0;
  for (const { o, len } of longest.slice(0, ALONE_LINES)) {
    const others = evidence.beside((L[o] + L[o + 2]) / 2, (L[o + 1] + L[o + 3]) / 2, (L[o + 2] - L[o]) / len, (L[o + 3] - L[o + 1]) / len, reach);
    total += len;
    if (!others.some((l) => l.colour === colour && Math.abs(l.off) > SAME_LINE_PT)) alone += len;
  }
  const answer = alone >= ALONE_SHARE * total;
  evidence.alone.set(key, answer);
  return answer;
}

/**
 * @param {ReturnType<typeof createEvidence>} evidence
 * @param {{ id: string, n?: number|null, stretches: { a: {x:number,y:number}, b: {x:number,y:number}, user?: number }[] }[]} routes in route order; `n` is
 *   the scale of a route that does not use the page's
 * @param {{ n?: number|null }} [opts] n: the page scale, 1:n
 * @returns {Map<string, (PipeSize|null)[]>} per route, one entry per stretch; null when there is nothing to go by
 */
export function guessSizes(evidence, routes, { n = null } = {}) {
  const first = attempt(evidence, routes, n, new Set());
  // Two pipes drawn as one line each can pass for the two walls of one pipe. Labels of different sizes on them give it away.
  return first.single.size ? attempt(evidence, routes, n, first.single).out : first.out;
}

/** One pass. `single`: colours whose pipes are one line. Returns the sizes, and the colours that turned out to be drawn that way. */
function attempt(evidence, routes, n, given) {
  const single = new Set(given);
  const { labels, grain } = evidence;
  const sizes = [...new Set(labels.map((l) => l.dn))];
  const textH = labels.length ? [...labels].map((l) => l.h).sort((a, b) => a - b)[labels.length >> 1] : 8;
  const reachAt = (scale) => (scale && sizes.length ? Math.max(2, ((Math.max(...sizes.filter((d) => d <= 600), 100) * OD_MAX) / scale) * (72 / 25.4)) : 1.5 * textH);
  const optionsFor = (scale) => ({ n: scale && sizes.length ? scale : null, sizes, reach: reachAt(scale), colour: null, single });
  const options = optionsFor(n);
  const { reach } = options;

  /** @type {any[]} */
  const all = [];
  /** @type {Map<string, any[]>} */
  const byRoute = new Map(routes.map((route) => [route.id, []]));
  for (const route of routes) {
    route.stretches.forEach((s, index) => {
      const len = Math.hypot(s.b.x - s.a.x, s.b.y - s.a.y);
      const stretch = {
        ...s, route: route.id, index, len, ux: len ? (s.b.x - s.a.x) / len : 1, uy: len ? (s.b.y - s.a.y) / len : 0, labels: [],
        zoom: n && route.n ? route.n / n : 1, // drawn widths are compared as they would be at the page scale
      };
      all.push(stretch);
      byRoute.get(route.id).push(stretch);
    });
  }

  // How the pipes are drawn. The colour most of a route is drawn in decides where lines of other colours run along it.
  for (const route of routes) {
    const own = byRoute.get(route.id);
    const mine = optionsFor(route.n ?? n);
    const read = (extra = {}) => {
      for (const s of own) if (!extra.colour || (s.pipe && s.pipe.colour !== extra.colour)) s.pipe = s.len >= MIN_LINE_PT ? drawnPipe(evidence, s, { ...mine, ...extra }) : null;
    };
    read();
    const plain = own.filter((s) => s.pipe?.walls && !single.has(s.pipe.colour) && standsAlone(evidence, s.pipe.colour, mine.reach)).map((s) => s.pipe.colour);
    if (plain.length) {
      for (const c of plain) single.add(c);
      read();
    }
    const share = new Map();
    for (const s of own) if (s.pipe) share.set(s.pipe.colour, (share.get(s.pipe.colour) ?? 0) + s.len);
    const main = [...share].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
    if (main !== null) read({ colour: main });
    else read({ steady: 1 }); // hidden under other lines: what shows at one place is better than nothing
  }
  const colours = new Set(all.filter((s) => s.pipe).map((s) => s.pipe.colour));
  const isPipeColour = (c) => colours.has(c);

  // Which size each drawn width means, from every label on the page that clearly belongs to one pipe, traced or not.
  const widths = [];
  const learn = (pipe, dn, weight, zoom, x, y) => widths.push({ x, y, w: pipe.w * (pipe.walls ? zoom : 1), full: pipe.full * (pipe.walls ? zoom : 1), walls: pipe.walls, colour: pipe.colour, dn, weight });

  /** The pipes beside a label, nearest first: { off, pipe }. */
  function pipesBeside(label) {
    const r = LABEL_REACH * label.h + reach;
    const found = [];
    for (const [colour, lines] of byColour(evidence.beside(label.x, label.y, label.ux, label.uy, r, LABEL_PARALLEL_COS))) {
      if (!isPipeColour(colour)) continue;
      for (const l of lines) {
        const pipe = pipeAt(lines.map((o) => ({ ...o, off: o.off - l.off })), options, colour);
        if (!pipe) continue;
        const mid = l.off + pipe.mid;
        if (!found.some((f) => f.pipe.colour === colour && Math.abs(f.mid - mid) < Math.max(0.6 * f.pipe.w, 0.3))) found.push({ mid, pipe: { ...pipe, colour } });
      }
    }
    for (const f of found) {
      const half = f.pipe.w / 2;
      // from the edge of the label's block to the edge of the pipe, and a little of the distance to its own line
      const gap = f.mid > 0 ? f.mid - half - label.down : -f.mid - half - label.up;
      f.cost = (Math.max(gap, 0) + 0.25 * Math.abs(f.mid) + 0.1 * label.h) / label.h;
    }
    found.sort((a, b) => a.cost - b.cost);
    return found.filter((f) => f.cost < LABEL_REACH * 0.8);
  }

  /** Whether a line of a colour that isn't a traced pipe's, long enough to be a pipe, stands clearly nearer to a label than `f`. */
  function strangerNearer(label, f) {
    const reachOut = Math.abs(f.mid) - f.pipe.w / 2;
    const over = (shift) => evidence.beside(label.x + label.ux * shift, label.y + label.uy * shift, label.ux, label.uy, Math.max(0, reachOut) / CLEAR_WINNER, LABEL_PARALLEL_COS)
      .filter((l) => !isPipeColour(l.colour) && Math.abs(l.off) > 0.45 * label.h);
    const far = over(-label.half - label.h);
    return over(label.half + label.h).some((l) => far.some((o) => o.colour === l.colour && Math.abs(o.off - l.off) < 1));
  }

  const at = (s, x, y) => ({ along: (x - s.a.x) * s.ux + (y - s.a.y) * s.uy, across: (y - s.a.y) * s.ux - (x - s.a.x) * s.uy });
  const halfOf = (s) => (s.pipe ? s.pipe.full / 2 + Math.abs(s.pipe.mid) : 0);

  // By a leader with an arrowhead: such a label says nothing about the pipes it happens to be printed beside.
  const pointing = new Set();
  const anchors = anchorsOf(evidence, options);
  for (const a of anchors) {
    pointing.add(a.li);
    let zoom = 1;
    for (const route of routes) {
      let hit = null;
      for (const s of byRoute.get(route.id)) {
        if (s.pipe && s.pipe.colour !== a.pipe.colour) continue;
        if (Math.abs(s.ux * a.ux + s.uy * a.uy) < LABEL_PARALLEL_COS) continue;
        const p = at(s, a.x, a.y);
        const miss = Math.max(-p.along, p.along - s.len, 0);
        if (miss > JOINS_PT || Math.abs(p.across) > Math.max(halfOf(s), a.pipe.full / 2) + JOINS_PT) continue;
        const cost = Math.abs(p.across) + miss;
        if (!hit || cost < hit.cost) hit = { s, cost };
      }
      if (!hit) continue;
      zoom = hit.s.zoom;
      hit.s.labels.push({ li: a.li, dn: labels[a.li].dn, cost: 0.1 + hit.cost * 0.01, sure: a.sure, leader: true });
    }
    learn(a.pipe, labels[a.li].dn, a.sure ? 1 : 0.2, zoom, a.x, a.y);
  }

  labels.forEach((label, li) => {
    if (pointing.has(li)) return;
    // By a leader without an arrowhead: it ends on (or in) the pipe.
    let led = null;
    for (const target of leaderTargets(evidence, label, isPipeColour)) {
      for (const s of all) {
        const p = at(s, target.x, target.y);
        const miss = Math.max(-p.along, p.along - s.len, 0);
        if (miss > JOINS_PT + halfOf(s) || Math.abs(p.across) > halfOf(s) + JOINS_PT) continue;
        const cost = target.d + Math.abs(p.across) + miss;
        if (!led || cost < led.cost) led = { s, cost };
      }
    }
    if (led) {
      led.s.labels.push({ li, dn: label.dn, cost: 0.1 + led.cost * 0.01, sure: true, leader: true });
      if (led.s.pipe) learn(led.s.pipe, label.dn, 1, led.s.zoom, label.x, label.y);
      return;
    }
    // Beside the pipe and reading along it.
    const beside = pipesBeside(label);
    if (!beside.length) return;
    label.beside = beside;
  });

  // Two labels between the same two pipes: the better fit takes its pipe and the other label moves to its second choice.
  const claims = [];
  labels.forEach((label, li) => {
    for (const f of label.beside ?? []) claims.push({ li, label, f, x: label.x - label.uy * f.mid, y: label.y + label.ux * f.mid });
  });
  const samePlace = (p, q) => {
    const dx = q.x - p.x;
    const dy = q.y - p.y;
    return Math.abs(p.label.ux * q.label.ux + p.label.uy * q.label.uy) > PARALLEL_COS && Math.abs(dy * p.label.ux - dx * p.label.uy) < Math.max(0.6, p.f.pipe.w / 2)
      && Math.abs(dx * p.label.ux + dy * p.label.uy) < p.label.half + q.label.half;
  };
  claims.sort((a, b) => a.f.cost - b.f.cost);
  const settled = new Map();
  /** Per colour, how many pairs of walls carry labels of two sizes. */
  const clashes = new Map();
  for (const c of claims) {
    if (settled.has(c.li)) continue;
    const holder = [...settled.values()].find((q) => samePlace(c, q));
    if (holder) {
      c.taken = true;
      // Another size on the same pipe, on its other side or between its walls: either two pipes, or a label that is in doubt.
      const sides = c.f.mid * (c.label.ux * holder.label.ux + c.label.uy * holder.label.uy > 0 ? 1 : -1) * holder.f.mid;
      const inside = Math.min(Math.abs(c.f.mid), Math.abs(holder.f.mid)) < c.f.pipe.w / 2;
      if (holder.label.dn !== c.label.dn && c.f === c.label.beside[0] && c.f.cost < CLEAR_WINNER * holder.f.cost + 0.3) {
        holder.doubt = true;
        if (c.f.pipe.walls && (sides < 0 || inside)) clashes.set(c.f.pipe.colour, (clashes.get(c.f.pipe.colour) ?? 0) + 1);
      }
      continue;
    }
    if (c.f.cost > 2 * c.label.beside[0].cost + 0.3) continue; // a far second choice is no choice
    settled.set(c.li, c);
  }
  for (const label of labels) delete label.beside;
  for (const [colour, count] of clashes) {
    const walled = [...settled.values()].filter((c) => c.f.pipe.walls && c.f.pipe.colour === colour).length;
    if (count >= CLASH_SHARE * walled) single.add(colour);
  }
  for (const [li, c] of settled) {
    const { label } = c;
    const rivals = claims.filter((q) => q.li === li && q !== c && !q.taken);
    const sure = !c.doubt && !rivals.some((q) => q.f.cost < CLEAR_WINNER * c.f.cost + 0.1) && !strangerNearer(label, c.f);
    let zoom = 1;
    for (const s of all) {
      if (Math.abs(s.ux * label.ux + s.uy * label.uy) < LABEL_PARALLEL_COS) continue;
      const p = at(s, c.x, c.y);
      const overlap = Math.min(p.along + label.half, s.len) - Math.max(p.along - label.half, 0);
      if (Math.abs(p.across) > Math.max(halfOf(s), ON_PIPE_PT) + 0.4 || overlap < Math.min(label.half, 0.6 * s.len)) continue;
      const share = overlap / (2 * label.half);
      zoom = s.zoom;
      s.labels.push({ li, dn: label.dn, cost: c.f.cost + (1 - Math.min(1, share)) * 2, sure: sure && share > 0.5 });
    }
    learn(c.f.pipe, label.dn, sure ? 1 : 0.4, zoom, c.x, c.y);
  }

  /** The size a drawn width stands for on this page, when the labels agree. */
  function sizeOfWidth(pipe, agree = AGREE) {
    if (!pipe || !(pipe.w > 0)) return null;
    const tally = (list) => {
      const votes = new Map();
      let total = 0;
      for (const v of list) {
        votes.set(v.dn, (votes.get(v.dn) ?? 0) + v.weight);
        total += v.weight;
      }
      const [dn, weight] = [...votes].sort((a, b) => b[1] - a[1])[0] ?? [];
      return weight >= agree * total ? { dn, weight } : null;
    };
    const like = widths.filter((v) => alike(v, pipe, grain)).map((v) => ({ ...v, weight: v.weight * (1.2 - Math.abs(v.full - pipe.full) / widthTol(v.full, pipe.full, grain)) }));
    return tally(like.filter((v) => v.colour === pipe.colour)) ?? tally(like);
  }

  /**
   * How wide each size is drawn, when the page draws its pipes to scale (judged from at least two labelled sizes): as measured
   * at its labels, or from its outside diameter for a size that has none.
   */
  const toScale = (() => {
    const measured = new Map();
    for (const v of widths) if (v.walls && v.weight >= 1) (measured.get(v.dn) ?? measured.set(v.dn, []).get(v.dn)).push(v.w);
    const middle = (list) => [...list].sort((p, q) => p - q)[list.length >> 1];
    const known = [...measured].filter(([dn]) => OUTSIDE.has(dn)).map(([dn, list]) => ({ dn, w: middle(list), ratio: middle(list) / OUTSIDE.get(dn), n: list.length }));
    if (known.length < 2) return null;
    const ratio = middle(known.map((k) => k.ratio));
    const steady = known.filter((k) => Math.abs(k.ratio / ratio - 1) < 0.25 || Math.abs(k.w - ratio * OUTSIDE.get(k.dn)) <= 2 * grain);
    if (steady.length < 2 || steady.length < 0.6 * known.length) return null; // line weights, not real widths
    return [...OUTSIDE].map(([dn, od]) => {
      const own = steady.find((k) => k.dn === dn);
      return { dn, w: own ? own.w : ratio * od, labels: own ? own.n : 0 };
    });
  })();

  /** The sizes a drawn width can stand for, best first. `loose`: also those that fit badly. */
  function sizesToScale(pipe, loose = false) {
    if (!pipe?.walls || !toScale) return [];
    const list = toScale.map((t) => ({ dn: t.dn, labels: t.labels, miss: Math.abs(t.w - pipe.w), allow: Math.max(1.1 * grain, (loose ? 0.25 : 0.12) * t.w) }));
    // a size that is labelled on this page is likelier than one that isn't
    const cost = (t) => t.miss / t.allow - (t.labels ? 0.4 : 0) - 0.1 * Math.min(3, Math.log2(1 + t.labels));
    return list.filter((t) => t.miss <= t.allow).sort((p, q) => cost(p) - cost(q));
  }
  const sizeToScale = (pipe) => sizesToScale(pipe)[0] ?? null;

  /** A label further along the same straight pipe, beyond the traced part, when the pipe still looks the same there. */
  function furtherAlong(s) {
    if (!s.pipe) return null;
    let best = null;
    for (const a of anchors) {
      if (!a.sure || a.pipe.colour !== s.pipe.colour || !alike(a.pipe, s.pipe, grain) || Math.abs(s.ux * a.ux + s.uy * a.uy) < PARALLEL_COS) continue;
      const p = at(s, a.x, a.y);
      if (Math.abs(p.across - s.pipe.mid) > a.pipe.full / 2 + 0.5) continue;
      const away = Math.max(-p.along, p.along - s.len, 0);
      if (away <= FURTHER_PT && (!best || away < best.away)) best = { away, li: a.li };
    }
    return best;
  }

  /** @type {Map<string, (PipeSize|null)[]>} */
  const out = new Map();
  for (const route of routes) {
    const own = byRoute.get(route.id);
    for (const s of own) if (s.pipe?.walls) s.pipe = { ...s.pipe, w: s.pipe.w * s.zoom, full: s.pipe.full * s.zoom }; // places are settled; from here on only widths are compared
    const known = own.map((s) => {
      if (s.user) return { dn: s.user, how: 'user', why: 'Set by you' };
      const drawn = sizeOfWidth(s.pipe);
      if (s.labels.length) {
        // The size with the best label; a second label for the same size counts for it.
        const score = new Map();
        for (const l of s.labels) score.set(l.dn, (score.get(l.dn) ?? 0) + (l.sure ? 1 : 0.4) / (0.5 + l.cost));
        // Labels that disagree: the drawn width decides, and for that most labels at this distance between walls will do.
        const fits = drawn ?? (score.size > 1 && s.pipe?.walls ? sizeOfWidth(s.pipe, 0.6) ?? sizeToScale(s.pipe) : null);
        if (fits && score.has(fits.dn)) score.set(fits.dn, score.get(fits.dn) + 1.5);
        const dn = [...score].sort((a, b) => b[1] - a[1])[0][0];
        const label = s.labels.filter((l) => l.dn === dn).sort((a, b) => a.cost - b.cost)[0];
        const agrees = drawn?.dn === dn && drawn.weight >= 1; // by other, clear labels: a doubtful one taught this width too, and can't vouch for itself
        if (score.size > 1) return { dn, how: 'guess', why: `Labels on this stretch: ${[...score.keys()].map((d) => `DN ${d}`).join(', ')}`, label: label.li };
        if (label.sure || agrees) return { dn, how: 'label', why: `Label “${labels[label.li].text}”`, label: label.li };
        if (drawn && drawn.weight >= 2) return { dn: drawn.dn, how: 'guess', why: `Drawn as wide as DN ${drawn.dn} pipes` };
        return { dn, how: 'guess', why: `Nearest label “${labels[label.li].text}”, which could belong to another pipe`, label: label.li };
      }
      const further = furtherAlong(s);
      if (further) return { dn: labels[further.li].dn, how: 'guess', why: `Label “${labels[further.li].text}” further along this pipe` };
      return drawn && { dn: drawn.dn, how: 'guess', why: `Drawn as wide as DN ${drawn.dn} pipes` };
    });
    // A width that fits several sizes (25 and 32 are often drawn the same): the one the pipe has next to it, else the best fit.
    const labelled = known.map((k) => (k && k.how !== 'guess' ? k.dn : null));
    own.forEach((s, i) => {
      if (known[i]) return;
      const fits = sizesToScale(s.pipe);
      if (!fits.length) return;
      const before = labelled.slice(0, i).findLast((dn) => dn !== null);
      const after = labelled.slice(i + 1).find((dn) => dn !== null);
      const near = fits.find((f) => f.dn === before) ?? fits.find((f) => f.dn === after);
      known[i] = near ? { dn: near.dn, how: 'guess', why: 'Same as the pipe next to it, and drawn as wide' } : { dn: fits[0].dn, how: 'guess', why: `Drawn width fits DN ${fits[0].dn}` };
    });
    if (!known.some(Boolean)) { // nothing better on the whole route: the nearest size, even when it fits loosely
      own.forEach((s, i) => {
        const near = (s.pipe?.walls ? sizeOfWidth(s.pipe, 0.4) : null) ?? sizesToScale(s.pipe, true)[0];
        if (near) known[i] = { dn: near.dn, how: 'guess', why: `Drawn width is nearest to DN ${near.dn}` };
      });
    }
    for (let i = 0; i < known.length; i++) {
      if (known[i]) continue;
      let after = i + 1;
      while (after < known.length && !known[after]) after += 1;
      const next = after < known.length ? { size: known[after], s: own[after] } : null;
      const prev = i > 0 && known[i - 1] ? { size: known[i - 1], s: own[i - 1] } : null;
      const looksLike = (o) => !!(o && own[i].pipe && o.s.pipe && alike(own[i].pipe, o.s.pipe, grain));
      const from = prev && (!next || looksLike(prev) || !looksLike(next)) ? prev : next;
      if (from) known[i] = { dn: from.size.dn, how: 'guess', why: from === prev ? 'Carried on from the pipe before it' : 'Same as the next known size' };
    }
    out.set(route.id, known.map((k) => k && { dn: k.dn, how: k.how, why: k.why, ...(k.label === undefined ? {} : { label: k.label }) }));
  }

  // A route with nothing at all takes the size of a route it starts or ends on, else the largest of those that start or end on it.
  for (let changed = true; changed;) {
    changed = false;
    for (const route of routes) {
      const mine = out.get(route.id);
      if (!mine.length || mine.some(Boolean)) continue;
      const own = byRoute.get(route.id);
      const others = routes.filter((o) => o !== route && out.get(o.id).some(Boolean)).map((o) => all.filter((s) => s.route === o.id));
      const touches = (p, s) => {
        const q = at(s, p.x, p.y);
        return q.along > -JOINS_PT && q.along < s.len + JOINS_PT && Math.abs(q.across) < JOINS_PT;
      };
      const sizeOf = (s) => out.get(s.route)[s.index]?.dn ?? 0;
      const parents = others.flat().filter((s) => touches(own[0].a, s) || touches(own.at(-1).b, s)).map(sizeOf);
      const branches = others.flatMap((o) => [own.some((s) => touches(o[0].a, s)) ? sizeOf(o[0]) : 0, own.some((s) => touches(o.at(-1).b, s)) ? sizeOf(o.at(-1)) : 0]);
      const dn = Math.max(0, ...parents) || Math.max(0, ...branches);
      if (!dn) continue;
      out.set(route.id, mine.map(() => ({ dn, how: 'guess', why: 'Same as the pipe it joins' })));
      changed = true;
    }
  }
  // Still nothing: the nearest label on a pipe of the same colour. A weak guess, but better than an empty cell.
  for (const route of routes) {
    const mine = out.get(route.id);
    if (mine.some(Boolean)) continue;
    let near = null;
    for (const s of byRoute.get(route.id)) {
      for (const v of widths) {
        if (!s.pipe || v.colour !== s.pipe.colour) continue;
        const p = at(s, v.x, v.y);
        const d = Math.hypot(Math.max(-p.along, p.along - s.len, 0), p.across);
        if (!near || d < near.d) near = { d, dn: v.dn };
      }
    }
    if (near) out.set(route.id, mine.map(() => ({ dn: near.dn, how: 'guess', why: 'Nearest label on a pipe of this colour' })));
  }
  return { out, single: new Set([...single].filter((c) => !given.has(c))) };
}
