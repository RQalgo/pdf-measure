// Auto-trace, third step: which pieces of pipe belong together, and how they meet.
//
// First every way in which the end of one piece could go on is listed: straight on (over a valve, a break, a reducer), round an
// elbow, or into the side of another pipe (a tee). Two pipes that cross are never joined by that alone, and a pipe that is broken
// where another runs over it goes on behind it. Then a method says how sure each of these is (`judge`), and each end takes its best one.
//   'touch'  follows drawn ink: the pieces touch, or one symbol or fitting of the same ink touches both;
//   'reach'  follows the shape: pieces that point at each other and are near for their size, whatever lies between.
// Each also names its doubts. The bold setting takes them where an end is still free once all the sure ones are made, so it only ever
// adds to the careful one, which reports them instead. Pure.

import { createGrid } from './grid.js';
import { distanceTo } from './ink.js';
import { inPlace } from './places.js';

/** @typedef {import('./pipes.js').Pipe} Pipe */
/** @typedef {{ x: number, y: number }} Pt */

const PARALLEL = 0.07; // sine of the angle under which two pieces run the same way
const MAX_AHEAD_PT = 46;
const SYMBOL_PT = 26; // a closed figure of lines no larger than this is a symbol
const SHORT_SINGLE_PT = 20;
const CORNER_PT = 0.4;
const BREAK_PT = 9; // paper left beside a pipe that passes over a broken one, both sides together
const SURE_FIRST = 9;
const BODY_BREAK_PT = 1.2; // the same for pipes with a body
const cross = (ax, ay, bx, by) => ax * by - ay * bx;

/**
 * Leaves out what is no pipe: flanges and valve sides (short lines set evenly across a pipe's axis) and small closed figures.
 * @param {Pipe[]} pipes
 * @param {{ x: number, y: number }} at the click. Where a pipe with walls was clicked, short single lines are parts of fittings
 * @param {number} [corner] lines whose ends are this close meet there
 * @param {{ own: (x: number, y: number) => boolean, axes: { on: (p: Pipe) => boolean } | null } | null} [bodies] for pieces from filled
 *   shapes: is there a shape in the pipe's colour at a point, and does a drawn centreline run along a piece?
 * @returns {{ pipes: Pipe[], symbols: Pipe[] }}
 */
export function withoutSymbols(pipes, at, corner = CORNER_PT, bodies = null) {
  const symbol = new Uint8Array(pipes.length);
  let clicked = null, nearest = Infinity;
  for (const p of pipes) {
    if (p.length < 2 * p.width || p.length < 3) continue;
    const d = Math.max(0, distanceTo(at, p.x0, p.y0, p.x1, p.y1) - p.width / 2) - 0.001 * Math.min(p.length, 100);
    if (d < nearest) [clicked, nearest] = [p, d];
  }
  const least = bodies ? { walls: 0 } : clicked?.form === 'walls' ? { walls: 3, single: SHORT_SINGLE_PT } : { walls: 3, single: 1.5 };
  pipes.forEach((p, i) => {
    if (p.length < least[p.form]) symbol[i] = 1;
  });
  const near = createGrid(pipes);
  // Fittings are filled too, in many small shapes. Where the drawing has centrelines, a short piece is pipe when one runs along it. Else it is
  // when a long one near by is just as wide, or when it is longer than wide and has no ink on both sides of its middle, as a flange has.
  if (bodies) {
    const long = (p) => p.length >= Math.max(10 * p.width, 8);
    pipes.forEach((p, i) => {
      if (long(p)) return;
      if (bodies.axes) {
        if (!bodies.axes.on(p)) symbol[i] = 1;
        return;
      }
      const mx = (p.x0 + p.x1) / 2, my = (p.y0 + p.y1) / 2;
      for (const j of near(mx, my, 12)) if (long(pipes[j]) && Math.abs(pipes[j].width - p.width) <= 0.04 * p.width + 0.03) return;
      const out = p.width / 2 + 0.3;
      if (p.length < Math.max(2.5 * p.width, 2) || (bodies.own(mx - p.uy * out, my + p.ux * out) && bodies.own(mx + p.uy * out, my - p.ux * out))) symbol[i] = 1;
    });
  }
  // Small closed figures: single lines joined end to end that come back to where they began.
  const small = pipes.map((p) => p.form === 'single' && p.length <= SYMBOL_PT && !p.gap);
  const parent = pipes.map((_, i) => i);
  const root = (i) => {
    while (parent[i] !== i) i = parent[i] = parent[parent[i]];
    return i;
  };
  const corners = new Map();
  const cornerAt = (x, y) => {
    for (const dx of [0, -1, 1]) for (const dy of [0, -1, 1]) {
      const c = corners.get(`${Math.round(x / corner) + dx},${Math.round(y / corner) + dy}`);
      if (c && Math.hypot(c.x - x, c.y - y) < corner) return c;
    }
    const c = { x, y, first: -1 };
    corners.set(`${Math.round(x / corner)},${Math.round(y / corner)}`, c);
    return c;
  };
  const loops = new Set();
  pipes.forEach((p, i) => {
    if (!small[i]) return;
    const a = cornerAt(p.x0, p.y0), b = cornerAt(p.x1, p.y1);
    const ra = a.first < 0 ? -1 : root(a.first), rb = b.first < 0 ? -1 : root(b.first);
    if (ra >= 0 && ra === rb) loops.add(i);
    if (ra >= 0) parent[root(i)] = ra;
    if (rb >= 0) parent[root(i)] = root(rb);
    if (a.first < 0) a.first = i;
    if (b.first < 0) b.first = i;
  });
  const looped = new Set([...loops].map(root));
  const boxes = new Map();
  pipes.forEach((p, i) => {
    if (!small[i] || !looped.has(root(i))) return;
    const b = boxes.get(root(i)) ?? [Infinity, Infinity, -Infinity, -Infinity];
    boxes.set(root(i), [Math.min(b[0], p.x0, p.x1), Math.min(b[1], p.y0, p.y1), Math.max(b[2], p.x0, p.x1), Math.max(b[3], p.y0, p.y1)]);
  });
  pipes.forEach((p, i) => {
    const b = small[i] ? boxes.get(root(i)) : null;
    if (b && Math.max(b[2] - b[0], b[3] - b[1]) <= SYMBOL_PT) symbol[i] = 1;
  });
  // The half of a flange: it leaves a pipe and is no longer than that pipe is wide.
  const isHalfFlange = (p, q) => (bodies ? p.length <= 0.6 * q.width && Math.abs(cross(p.ux, p.uy, q.ux, q.uy)) >= 0.3 : p.length <= 1.35 * q.width + 0.4);
  pipes.forEach((p, i) => {
    if (symbol[i] || (p.form !== 'single' && !bodies) || p.length > SYMBOL_PT) return;
    for (const j of near((p.x0 + p.x1) / 2, (p.y0 + p.y1) / 2, p.length)) {
      const q = pipes[j];
      if (j === i || symbol[j] || !isHalfFlange(p, q) || q.length < 2 * p.length) continue;
      if (Math.min(distanceTo({ x: p.x0, y: p.y0 }, q.x0, q.y0, q.x1, q.y1), distanceTo({ x: p.x1, y: p.y1 }, q.x0, q.y0, q.x1, q.y1)) > q.width / 2 + 0.4) continue;
      symbol[i] = 1;
      break;
    }
  });
  // Set evenly across the axis of a longer piece, or of the line it would go on along.
  pipes.forEach((p, i) => {
    if (symbol[i] || p.length > SYMBOL_PT) return;
    if (!bodies && p.form === 'walls' && p.length < 2.5 * p.width) { // the body of a fitting
      symbol[i] = 1;
      return;
    }
    const mx = (p.x0 + p.x1) / 2, my = (p.y0 + p.y1) / 2;
    for (const j of near(mx, my, 24)) {
      const q = pipes[j];
      if (j === i || symbol[j] || q.length <= 0.8 * p.length) continue;
      if (Math.abs(cross(p.ux, p.uy, q.ux, q.uy)) < 0.3) continue;
      if (bodies ? p.length > 2.5 * q.width || p.width > 0.7 * q.width : p.length > Math.max(3.2 * q.width, 14) + p.width) continue;
      const t = (mx - q.x0) * q.ux + (my - q.y0) * q.uy;
      const off = Math.abs(cross(q.ux, q.uy, mx - q.x0, my - q.y0));
      const beyond = Math.max(-t, t - q.length, 0);
      if (off > 0.12 * p.length + 0.1 || beyond > 3 * q.width + 14) continue;
      // Where it only ends on the axis it could be a branch; set evenly it reaches both sides.
      if (p.length < q.width && p.form === 'walls') continue;
      symbol[i] = 1;
      break;
    }
  });
  return { pipes: pipes.filter((_, i) => !symbol[i]), symbols: pipes.filter((_, i) => symbol[i]) };
}

/**
 * @typedef {Object} Link
 * @property {'straight'|'elbow'|'tee'|'crossing'} type
 * @property {number} a piece whose end it is @property {0|1} ea which end
 * @property {number} b the other piece @property {0|1} [eb] its end, not for a tee
 * @property {Pt} at where the centrelines meet
 * @property {number} blank paper between the two, in points @property {number} cost
 * @property {boolean} [plain] fittings in the pipe's colour fill the whole gap
 */

/**
 * Every way in which the ends of pieces could go on.
 * @param {Pipe[]} pipes
 * @returns {Link[]}
 */
export function possibleLinks(pipes) {
  const near = createGrid(pipes);
  const end = (p, e) => (e ? { x: p.x1, y: p.y1, ux: p.ux, uy: p.uy } : { x: p.x0, y: p.y0, ux: -p.ux, uy: -p.uy });
  const links = [];
  pipes.forEach((p, a) => {
    for (const ea of [0, 1]) {
      const E = end(p, ea);
      const candidates = near(E.x, E.y, 24);
      for (const i of near(E.x + 24 * E.ux, E.y + 24 * E.uy, 24)) candidates.add(i);
      for (const b of candidates) {
        if (b === a) continue;
        const q = pipes[b];
        const sine = cross(E.ux, E.uy, q.ux, q.uy);
        const wide = Math.max(p.width, q.width);
        if (Math.abs(sine) < PARALLEL) {
          for (const eb of [0, 1]) {
            const F = end(q, eb);
            if (F.ux * E.ux + F.uy * E.uy > 0) continue; // must face this way
            const ahead = (F.x - E.x) * E.ux + (F.y - E.y) * E.uy;
            const along = p.length >= q.length ? p : q; // the direction of a short piece says little
            const off = Math.abs(cross(along.ux, along.uy, F.x - E.x, F.y - E.y));
            if (ahead < -Math.min(wide + 0.5, 0.4 * Math.min(p.length, q.length)) || ahead > MAX_AHEAD_PT) continue;
            // In line, or a reducer that keeps one wall straight.
            if (off > 0.12 * wide + 0.35 && off > Math.abs(p.width - q.width) / 2 + 0.1 * wide + 0.2) continue;
            if (b > a) links.push({ type: 'straight', a, ea, b, eb, at: { x: (E.x + F.x) / 2, y: (E.y + F.y) / 2 }, blank: Math.max(ahead, 0), cost: Math.max(ahead, 0) });
          }
          continue;
        }
        // Where the two centrelines meet: `t` ahead of this end, `s` along the other piece.
        const dx = q.x0 - E.x, dy = q.y0 - E.y;
        const t = cross(dx, dy, q.ux, q.uy) / sine;
        const s = cross(dx, dy, E.ux, E.uy) / sine;
        const reach = 5 * wide + 11;
        const half = Math.min(q.width / 2 / Math.abs(sine), q.width);
        if (t > reach || t < -(half + p.width + 0.8) || t < -0.6 * p.length) continue;
        const at = { x: E.x + E.ux * t, y: E.y + E.uy * t };
        const beyond = Math.max(-s, s - q.length); // how far past the nearer end of q
        const eb = s > q.length / 2 ? 1 : 0;
        const blankA = Math.max(0, t - half);
        if (beyond <= -(0.6 * p.width + 0.3)) links.push({ type: 'tee', a, ea, b, at, blank: blankA, cost: Math.abs(t) });
        else if (a < b && beyond <= reach && !turnsBack(p, ea, q, eb)) {
          const blankB = Math.max(0, beyond - Math.min(p.width / 2 / Math.abs(sine), p.width));
          links.push({ type: 'elbow', a, ea, b, eb, at, blank: Math.max(blankA, blankB), cost: Math.abs(t) + Math.abs(beyond) });
        }
      }
    }
  });
  return links;
}

/** An elbow that would send the pipe back almost the way it came. */
function turnsBack(p, ea, q, eb) {
  const s = (ea ? 1 : -1) * (eb ? 1 : -1);
  return s * (p.ux * q.ux + p.uy * q.uy) > 0.85;
}

/**
 * Joins pieces.
 * @param {Pipe[]} pipes pieces without symbols
 * @param {{ judge: (link: Link) => 'yes'|'doubt'|'no', bold: boolean, places: import('./places.js').Place[], ink: { seg: Float32Array, near: Function } | null,
 *   under?: (link: Link) => boolean }} opts `under`: for pipes with a body, does something else lie over the gap of a straight link?
 * @returns {{ links: Link[], doubts: Link[], stops: import('./places.js').Place[] }}
 */
export function joinPieces(pipes, { judge, bold, places, ink, under }) {
  const all = possibleLinks(pipes);
  const near = createGrid(pipes);
  const ends = (i, e) => (e ? { x: pipes[i].x1, y: pipes[i].y1 } : { x: pipes[i].x0, y: pipes[i].y0 });

  // A pipe broken where another runs over it: the gap is about as wide as that other pipe, which goes on past both sides.
  for (const link of all) {
    if (link.type !== 'straight' || link.blank < 0.05) continue;
    const p = pipes[link.a], q = pipes[link.b];
    if (Math.abs(p.width - q.width) > 0.15 * Math.max(p.width, q.width) + 0.1) continue;
    if (under?.(link)) {
      link.type = 'crossing';
      continue;
    }
    for (const i of near(link.at.x, link.at.y, 4)) {
      const over = pipes[i];
      if (i === link.a || i === link.b || Math.abs(cross(over.ux, over.uy, p.ux, p.uy)) < 0.3) continue;
      const t = (link.at.x - over.x0) * over.ux + (link.at.y - over.y0) * over.uy;
      const off = Math.abs(cross(over.ux, over.uy, link.at.x - over.x0, link.at.y - over.y0));
      const past = p.width / 2 + 0.8;
      if (t < past || t > over.length - past || off > link.blank / 2) continue;
      if (link.blank > over.width / Math.abs(cross(over.ux, over.uy, p.ux, p.uy)) + (under ? BODY_BREAK_PT : BREAK_PT)) continue;
      // Single lines that touch it from both sides are two branches. Walls are cut right at the pipe that hides them.
      if (p.form === 'single' && link.blank < over.width + 0.6) continue;
      link.type = 'crossing';
      break;
    }
  }

  // Chambers and the like: at least two pipes end in or at one box or circle.
  const verdicts = new Map();
  const verdictOf = (link) => {
    if (!verdicts.has(link)) verdicts.set(link, link.type === 'crossing' ? 'yes' : judge(link));
    return verdicts.get(link);
  };
  // Pipes with a body are in pieces at every fitting: an end counts only where nothing goes on straight ahead.
  const passed = new Set();
  if (under) {
    for (const l of all) if ((l.type === 'crossing' || l.type === 'straight') && verdictOf(l) === 'yes') passed.add(2 * l.a + l.ea).add(2 * l.b + l.eb);
  }
  const stops = chambers(pipes, ink, places, near, passed);
  const stopAt = (link) => stops.find((c) => {
    if (inPlace(c, link.at.x, link.at.y, 0.3)) return true;
    const E = ends(link.a, link.ea);
    if (link.type === 'tee') return inPlace(c, E.x, E.y) && inPlace(c, link.at.x, link.at.y, 1);
    return false;
  });

  const sure = [], doubts = [];
  for (const link of all) {
    if (link.type !== 'crossing' && stopAt(link)) continue;
    const verdict = verdictOf(link);
    if (verdict === 'yes') sure.push(link);
    else if (verdict === 'doubt') doubts.push(link);
  }
  const busy = new Set();
  const links = [];
  const key = (l) => [2 * l.a + l.ea, l.eb === undefined ? -1 : 2 * l.b + l.eb];
  /** Does the pipe with this end go straight on there, or, for a branch in plain sight, round a bend? Branches may leave before the corner. */
  const goesOn = (k, plain) => links.some((l) => (l.type === 'straight' || (plain && l.type === 'elbow')) && key(l).includes(k));
  const take = (rated) => {
    // At a tee the main goes on and the branch joins it: two pieces in line, with a third that points into the gap between them.
    for (const link of rated) {
      if (link.type !== 'straight') continue;
      const E = ends(link.a, link.ea), F = ends(link.b, link.eb);
      const [w0, w1] = [pipes[link.a].width, pipes[link.b].width].sort((x, y) => x - y);
      link.through = w0 >= 0.45 * w1 && rated.some((l) => l.type === 'elbow' && [l.a, l.b].filter((i) => i === link.a || i === link.b).length === 1
        && distanceTo(l.at, E.x, E.y, F.x, F.y) < 0.12 * w1 + 0.35 && pipes[[l.a, l.b].find((i) => i !== link.a && i !== link.b)].width <= 1.2 * w1 + 0.8);
    }
    const rank = (l) => (l.type === 'crossing' || l.through ? l.cost * 0.05 - (under ? SURE_FIRST : 0) : l.type === 'straight' ? l.cost * 0.7 : l.type === 'tee' ? l.cost * 0.9 : l.cost);
    rated.sort((a, b) => rank(a) - rank(b));
    for (const link of rated) {
      const [ka, kb] = key(link);
      if (busy.has(ka) || busy.has(kb)) continue;
      busy.add(ka);
      if (kb >= 0) busy.add(kb);
      links.push(link);
    }
    // An elbow that lost one end to a straight link still joins there with the other: a branch between two pieces of main.
    for (const link of rated) {
      if (link.type !== 'elbow') continue;
      const [ka, kb] = key(link);
      if (busy.has(ka) === busy.has(kb)) continue;
      const [free, e, other, eo] = busy.has(ka) ? [link.b, link.eb, link.a, link.ea] : [link.a, link.ea, link.b, link.eb];
      if (!goesOn(2 * other + eo, link.plain)) continue;
      busy.add(2 * free + e);
      links.push({ ...link, type: 'tee', a: free, ea: e, b: other, eb: undefined });
    }
  };
  take(sure);
  if (bold) take(doubts);
  // Still open: both ends free, or one free end that points at a pipe which goes on there.
  const loose = bold ? [] : doubts.filter((l) => {
    const taken = key(l).filter((k) => busy.has(k));
    return !taken.length || (taken.length === 1 && l.type === 'elbow' && goesOn(taken[0]));
  });
  return { links, doubts: loose, stops };
}

/**
 * The places where pipes stop. Three things speak for one: pipes that end in or at it, pointing at its middle; a pipe that runs right
 * through its middle; and the end of a pipe drawn as a line across it, or three or more boxes in each other, as covers are drawn. A pipe
 * that only passes through a column has just the second.
 */
function chambers(pipes, ink, places, near, passed) {
  /** Is there ink right across pipe p, from wall to wall, in the middle part of c? It may be one line or many bits of a flat ellipse. */
  const capped = (c, p) => {
    const size = Math.min(c.a, c.b);
    const across = new Map();
    ink.near(c.x, c.y, size, (i) => {
      const [ax, ay, bx, by] = ink.seg.subarray(4 * i, 4 * i + 4);
      if (!inPlace(c, ax, ay, -0.3 * size) || !inPlace(c, bx, by, -0.3 * size)) return;
      const sa = (ax - p.x0) * p.ux + (ay - p.y0) * p.uy, sb = (bx - p.x0) * p.ux + (by - p.y0) * p.uy;
      if (Math.abs(sa - sb) > 0.1) return;
      const va = cross(p.ux, p.uy, ax - p.x0, ay - p.y0), vb = cross(p.ux, p.uy, bx - p.x0, by - p.y0);
      const key = Math.round(sa / 0.4);
      const span = across.get(key) ?? [Infinity, -Infinity];
      across.set(key, [Math.min(span[0], va, vb), Math.max(span[1], va, vb)]);
    });
    const half = p.width / 2, slack = 0.12 * p.width + 0.1;
    return [...across.values()].some(([lo, hi]) => Math.abs(lo + half) <= slack && Math.abs(hi - half) <= slack);
  };
  const nested = new Map();
  const spot = (c) => `${Math.round(c.x / 3)},${Math.round(c.y / 3)}`;
  for (const c of places) nested.set(spot(c), (nested.get(spot(c)) ?? 0) + 1);
  return places.filter((c) => {
    const size = Math.min(c.a, c.b);
    // A plain box or circle may as well be a column: a single line has to go for its very middle to count.
    const cover = !c.round && nested.get(spot(c)) >= 3;
    let ends = 0, through = 0, cap = false;
    for (const i of near(c.x, c.y, Math.max(c.a, c.b) + 2)) {
      const p = pipes[i];
      if (2 * size < 1.6 * p.width || p.length < size) continue;
      if (Math.abs(cross(p.ux, p.uy, c.x - p.x0, c.y - p.y0)) > (cover || p.form === 'walls' ? 0.45 : 0.3) * size + 0.3) continue;
      const slack = 0.3 * p.width + 0.8;
      const in0 = inPlace(c, p.x0, p.y0, slack), in1 = inPlace(c, p.x1, p.y1, slack);
      const s = (c.x - p.x0) * p.ux + (c.y - p.y0) * p.uy;
      if (in0 !== in1) ends += passed.has(2 * i + (in0 ? 0 : 1)) ? 0 : 1;
      else if (!in0 && s > 0 && s < p.length) {
        through += 1;
        cap ||= !!ink && p.form === 'walls' && capped(c, p);
      }
    }
    return cap || (ends >= 1 && ends + through >= 2) || (cover && ends + through >= 1);
  });
}
