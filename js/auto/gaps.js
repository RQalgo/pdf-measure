// Auto-trace, for pipes with a body (bodies.js): what lies in the gap between two pieces says whether they belong together. Pure.

import { createGrid } from './grid.js';
import { distanceTo } from './ink.js';
import { judgeByReach } from './judges.js';

const STEP_PT = 0.06;
const BESIDE = [[0.04, 0.04], [-0.04, 0.04], [0.04, -0.04], [-0.04, -0.04]];
const SEAM_PT = 0.4; // hairs of paper up to this long, inside valves and between the shapes of a fitting, don't count
const BLANK_PT = 0.1;
const UNDER_PT = 1; // paper left beside a pipe that passes over another one, both sides together
const ON_AXIS_PT = 0.5;
const SIDE_PT = 0.6; // between the end of a branch and the side of the pipe it may join
const LEG = 6; // widths from the end of a pipe to the corner of a bend or the middle of a branch: there may be a valve in between
const LEG_PT = 4;
const SAME_WIDTH = 0.05;
const LEAST_SHARE = 0.45; // of the wider pipe's width that the narrower has behind a valve

/** @typedef {import('./pipes.js').Pipe} Pipe */
/** @typedef {import('./joints.js').Link} Link */

/**
 * @param {Pipe[]} pipes
 * @param {{ own: (x: number, y: number) => boolean, covered: (x: number, y: number) => boolean, strips: import('./bodies.js').Body[],
 *   axes: { at: Function } | null, drawnAt: (x: number, y: number, r: number) => boolean, circles: import('./places.js').Place[],
 *   reach: boolean }} facts `own`: is there a shape in the pipe's colour at a point, `covered`: in any; `axes`: the drawn centrelines;
 *   `drawnAt`: is there a line of the pipe's outline colour near by; `reach`: may a gap over paper be passed when it is short enough?
 * @returns {{ under: (link: Link) => boolean, judge: (link: Link) => 'yes'|'doubt'|'no' }} `under`: does the pipe go on under something
 *   else? `judge` also adapts the cost of a link to how clear it is
 */
export function gapsOf(pipes, { own, covered, strips, axes, drawnAt, circles, reach }) {
  const end = (i, e) => (e ? [pipes[i].x1, pipes[i].y1] : [pipes[i].x0, pipes[i].y0]);
  const farFrom = (link, p, e) => Math.hypot(link.at.x - (e ? p.x1 : p.x0), link.at.y - (e ? p.y1 : p.y0));
  /** Halves of a pipe meet right on its centreline, which is on neither of them. */
  const onAny = (test, x, y) => test(x, y) || BESIDE.some(([dx, dy]) => test(x + dx, y + dy));
  /** What lies along a path: points of paper, points under something else, and what comes first and last. */
  const along = (path) => {
    const g = { blank: 0, other: 0, first: null, last: null };
    let run = 0;
    for (let k = 1; k < path.length; k++) {
      const [x0, y0] = path[k - 1], [x1, y1] = path[k];
      const l = Math.hypot(x1 - x0, y1 - y0), n = Math.ceil(l / STEP_PT);
      for (let i = 0; i < n; i++) {
        const x = x0 + ((x1 - x0) * (i + 0.5)) / n, y = y0 + ((y1 - y0) * (i + 0.5)) / n;
        const what = onAny(own, x, y) ? 'own' : onAny(covered, x, y) ? 'other' : 'blank';
        if (what === 'other') g.other += l / n;
        if (what === 'blank') {
          run += l / n;
          continue;
        }
        if (run > SEAM_PT) g.blank += run;
        run = 0;
        g.first ??= what;
        g.last = what;
      }
    }
    if (run > SEAM_PT) g.blank += run;
    return g;
  };
  /** The same for the way a link takes. */
  const over = (link) => {
    const A = end(link.a, link.ea);
    if (link.eb === undefined) return along([A, [link.at.x, link.at.y]]);
    const B = end(link.b, link.eb);
    if (link.type !== 'elbow') return along([A, B]);
    // Round the corner on the arc that fits the shorter side, or right through the corner.
    const C = [link.at.x, link.at.y];
    const la = Math.hypot(A[0] - C[0], A[1] - C[1]), lb = Math.hypot(B[0] - C[0], B[1] - C[1]), r = Math.min(la, lb);
    const at = (P, l) => (l ? [C[0] + ((P[0] - C[0]) * r) / l, C[1] + ((P[1] - C[1]) * r) / l] : C);
    const P = at(A, la), Q = at(B, lb);
    const arc = [];
    for (let k = 0; k <= 8; k++) {
      const t = k / 8, s = 1 - t;
      arc.push([s * s * P[0] + 2 * s * t * C[0] + t * t * Q[0], s * s * P[1] + 2 * s * t * C[1] + t * t * Q[1]]);
    }
    const [round, sharp] = [along([A, ...arc, B]), along([A, C, B])];
    return round.blank + round.other <= sharp.blank + sharp.other ? round : sharp;
  };
  const nearStrips = createGrid(strips.map((s) => ({ ...s, length: Math.hypot(s.x1 - s.x0, s.y1 - s.y0) })));
  /**
   * Is there one long shape where two pieces would meet? Then a pipe passes over the other there: where pipes branch or turn there is a
   * fitting. At a tee that is about the main, at an elbow about both.
   */
  const runsOver = (link) => {
    const p = pipes[link.a], q = pipes[link.b];
    return passes(link.at, q, p.width) || (link.type === 'elbow' && passes(link.at, p, q.width));
  };
  const passes = (at, q, width) => {
    for (const i of nearStrips(at.x, at.y, q.width)) {
      const s = strips[i];
      const l = Math.hypot(s.x1 - s.x0, s.y1 - s.y0), ux = (s.x1 - s.x0) / l, uy = (s.y1 - s.y0) / l;
      // Half of the pipe at least, not a thin one that happens to run along it.
      if (s.width < 0.4 * q.width || Math.abs(ux * q.uy - uy * q.ux) > 0.05) continue;
      const dx = at.x - s.x0, dy = at.y - s.y0;
      if (Math.abs(dy * ux - dx * uy) > q.width / 2 + 0.1) continue;
      const t = dx * ux + dy * uy;
      if (Math.min(t, l - t) > 0.4 * width && Math.max(t, l - t) > 1.8 * q.width + 0.5) return true;
    }
    return false;
  };
  /** The centrelines at an end of a piece and straight ahead of it, as far as the corner: a valve may lie in between, which has none. */
  const ahead = (link, i, e) => {
    const p = pipes[i], [x, y] = end(i, e), sign = e ? 1 : -1;
    const far = Math.max(0, farFrom(link, p, e));
    const found = new Set();
    for (let t = 0; t <= far; t += 0.4) {
      const at = [x + sign * p.ux * t, y + sign * p.uy * t];
      const g = along([[x, y], at]);
      if (g.blank + g.other > BLANK_PT) break;
      const k = axes.at(...at, p.ux, p.uy);
      if (k >= 0) found.add(k);
    }
    return found;
  };
  /** Do the drawn centrelines of the two meet? */
  const joined = (link) => {
    if (!axes) return false;
    const q = pipes[link.b];
    const mine = ahead(link, link.a, link.ea);
    if (!mine.size) return false;
    if (link.eb !== undefined) return [...ahead(link, link.b, link.eb)].some((k) => mine.has(k));
    const t = Math.max(0, Math.min(q.length, (link.at.x - q.x0) * q.ux + (link.at.y - q.y0) * q.uy));
    return mine.has(axes.at(q.x0 + q.ux * t, q.y0 + q.uy * t, q.ux, q.uy));
  };
  /** Does the pipe seem to go on past the corner of a bend? */
  const passesCorner = (link) => [[link.a, link.ea, link.b], [link.b, link.eb, link.a]].some(([i, e, other]) => {
    const p = pipes[i], far = (e ? 1 : -1) * (pipes[other].width / 2 + 0.8);
    return onAny(own, link.at.x + p.ux * far, link.at.y + p.uy * far);
  });
  /** Is there a round figure right on the pipe where a branch meets it, a valve or a bend seen from above? */
  const riser = (link) => circles.some((c) => c.a >= 0.5 * pipes[link.b].width && Math.hypot(c.x - link.at.x, c.y - link.at.y) < 0.3 * pipes[link.b].width);
  /** Is there a valve in a gap, drawn with lines: something at both ends and something that crosses the axis half way? */
  const symbolIn = (link) => {
    const [ax, ay] = end(link.a, link.ea), [bx, by] = end(link.b, link.eb);
    const drawn = (t) => drawnAt(ax + (bx - ax) * t, ay + (by - ay) * t, ON_AXIS_PT);
    return drawn(0) && drawn(1) && [0.45, 0.5, 0.55].some(drawn);
  };
  const nearPipes = createGrid(pipes);
  /** Is there another piece straight ahead of an end, before a point? Then that one is next. */
  const skips = (i, e, [bx, by], other) => {
    const p = pipes[i], [ax, ay] = end(i, e);
    const gap = Math.hypot(bx - ax, by - ay);
    if (gap < 0.3) return false;
    for (const k of nearPipes((ax + bx) / 2, (ay + by) / 2, gap / 2)) {
      const m = pipes[k];
      if (k === i || k === other || Math.abs(m.ux * p.uy - m.uy * p.ux) > 0.07) continue;
      const mx = (m.x0 + m.x1) / 2 - ax, my = (m.y0 + m.y1) / 2 - ay;
      const t = (mx * (bx - ax) + my * (by - ay)) / gap;
      if (t > 0 && t < gap && Math.abs(mx * p.uy - my * p.ux) < 0.3 * p.width) return true;
    }
    return false;
  };
  const skipsOne = (link) => {
    if (link.type === 'straight') return skips(link.a, link.ea, end(link.b, link.eb), link.b);
    const at = [link.at.x, link.at.y];
    return skips(link.a, link.ea, at, link.b) || (link.type === 'elbow' && skips(link.b, link.eb, at, link.a));
  };
  return {
    under: (link) => {
      if (skipsOne(link)) return false;
      const g = over(link);
      return g.first === 'other' && g.last === 'other' && g.blank <= UNDER_PT;
    },
    judge: (link) => {
      const p = pipes[link.a], q = pipes[link.b];
      const leg = LEG * Math.max(p.width, q.width) + LEG_PT;
      if (skipsOne(link) || (link.type !== 'straight' && farFrom(link, p, link.ea) > leg)) return 'no';
      if (link.type === 'elbow' && farFrom(link, q, link.eb) > leg) return 'no';
      if (link.type !== 'straight' && joined(link)) {
        link.cost *= 0.1;
        link.plain = true;
        return 'yes';
      }
      // Without a fitting there a branch that stops at the side of a pipe may as well go under it, up or down.
      if (link.type === 'tee' && runsOver(link) && !riser(link)) return link.blank > SIDE_PT ? 'no' : 'doubt';
      if (link.type === 'elbow' && runsOver(link)) return 'no';
      const g = over(link);
      const alike = link.type !== 'tee' && Math.abs(p.width - q.width) <= SAME_WIDTH * p.width + 0.03;
      if (g.blank + (alike ? 0 : g.other) <= BLANK_PT) {
        link.cost += 2 * g.other;
        link.plain = g.other <= BLANK_PT;
        if (link.type === 'elbow' && passesCorner(link)) link.cost *= 2;
        return 'yes';
      }
      if (g.blank <= BLANK_PT) return 'doubt';
      // Over paper only straight on: a valve that is just drawn with lines, or as far as the shape alone may reach.
      if (link.type !== 'straight' || link.blank > 8 * p.width + 14) return 'no';
      const near = Math.min(p.width, q.width) >= LEAST_SHARE * Math.max(p.width, q.width);
      return near && ((g.blank > 0.9 * link.blank && symbolIn(link)) || (reach && alike && judgeByReach(pipes)(link) === 'yes')) ? 'yes' : 'doubt';
    },
  };
}
