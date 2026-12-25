// Compares auto-traced routes with routes that a person traced on the same page. Pure; compare.mjs reads the files and prints.

const STEP_PT = 1;
export const NEAR_PT = 3; // a trace this close to the person's line is on it: nobody clicks more exactly
const JOIN_PT = 4; // ends of routes this close to another route are joined to it
const WALL_PT = 40; // from the middle of a pipe to its wall, at most
const RUN_PT = 6; // shorter differences are the ends of pipes and corners cut

/** @typedef {{ x: number, y: number }} Pt */

export const lengthOf = (route) => route.slice(1).reduce((sum, q, i) => sum + Math.hypot(q.x - route[i].x, q.y - route[i].y), 0);

const pieces = (routes) => routes.flatMap((r, route) => r.slice(1).map((b, i) => {
  const a = r[i], l = Math.hypot(b.x - a.x, b.y - a.y);
  return { a, b, l, ux: l ? (b.x - a.x) / l : 0, uy: l ? (b.y - a.y) / l : 0, route };
})).filter((s) => s.l > 0);

/** Distance from a point to a piece, and where along it. */
function toPiece(p, s) {
  const t = Math.max(0, Math.min(s.l, (p.x - s.a.x) * s.ux + (p.y - s.a.y) * s.uy));
  return { d: Math.hypot(s.a.x + s.ux * t - p.x, s.a.y + s.uy * t - p.y), t };
}

/** Routes that are joined, directly or through others: each group is one system of pipes. */
export function systemsOf(routes) {
  const all = routes.map((r) => pieces([r]));
  const parent = routes.map((_, i) => i);
  const root = (i) => (parent[i] === i ? i : (parent[i] = root(parent[i])));
  routes.forEach((r, i) => {
    for (const end of [r[0], r.at(-1)]) {
      all.forEach((list, j) => {
        if (i !== j && list.some((s) => toPiece(end, s).d <= JOIN_PT)) parent[root(i)] = root(j);
      });
    }
  });
  const groups = new Map();
  routes.forEach((r, i) => groups.set(root(i), [...(groups.get(root(i)) ?? []), r]));
  return [...groups.values()];
}

/** Points to click: spread evenly along the routes, clear of corners and ends. */
export function clicksOn(routes, count) {
  const long = pieces(routes).filter((s) => s.l >= 12);
  const list = long.length ? long : pieces(routes);
  const total = list.reduce((sum, s) => sum + s.l, 0);
  return Array.from({ length: count }, (_, k) => {
    let rest = ((k + 0.5) / count) * total;
    const s = list.find((p) => (rest -= p.l) <= 0) ?? list.at(-1);
    const t = Math.max(0.2, Math.min(0.8, 1 + rest / s.l)) * s.l;
    return { x: s.a.x + s.ux * t, y: s.a.y + s.uy * t };
  });
}

/** The stretches of `routes` for which `bad` holds, each with its length. */
function stretches(routes, bad) {
  const runs = [];
  for (const s of pieces(routes)) {
    const n = Math.max(1, Math.round(s.l / STEP_PT));
    let from = -1;
    for (let i = 0; i <= n; i++) {
      const at = (k) => ({ x: s.a.x + (s.ux * s.l * k) / n, y: s.a.y + (s.uy * s.l * k) / n });
      const is = i < n && bad(at(i + 0.5), s);
      if (is && from < 0) from = i;
      if (!is && from >= 0) {
        runs.push({ from: at(from), to: at(i), length: ((i - from) * s.l) / n });
        from = -1;
      }
    }
  }
  return runs;
}
const sum = (runs) => runs.reduce((t, r) => t + r.length, 0);

/**
 * @param {Pt[][]} traced what auto-trace gave for one click
 * @param {Pt[][]} system the person's routes that the click is on
 * @param {Pt[][]} all every route the person traced on the page
 * @param {number} [near]
 * @returns {{ found: number, extra: number, other: number, twice: number, off: number, missed: object[], added: object[], doubled: object[] }}
 *   shares of the person's length: `found` of it is traced; `extra` is traced where they traced nothing; `other` runs along another system of
 *   theirs; `twice` lies beside or over something traced already. `off`: how far the trace lies from their line, in points (median)
 */
export function compareTrace(traced, system, all, near = NEAR_PT) {
  const mine = pieces(traced), theirs = pieces(system), others = pieces(all.filter((r) => !system.includes(r)));
  const total = sum(theirs.map((s) => ({ length: s.l })));
  const alike = (s, q) => Math.abs(s.ux * q.uy - s.uy * q.ux) < 0.25;
  const on = (list, p, s) => list.some((q) => alike(s, q) && toPiece(p, q).d <= near);
  const missed = stretches(system, (p, s) => !on(mine, p, s));
  const added = stretches(traced, (p, s) => !on(theirs, p, s));
  const along = stretches(traced, (p, s) => !on(theirs, p, s) && on(others, p, s));
  // Traced twice: two traces over each other on the person's line, or one at either side of it, as when both walls of a pipe are traced.
  const doubled = stretches(system, (p, s) => {
    const sides = [];
    for (const q of mine) {
      const t = (p.x - q.a.x) * q.ux + (p.y - q.a.y) * q.uy;
      const side = (q.a.x + q.ux * t - p.x) * -s.uy + (q.a.y + q.uy * t - p.y) * s.ux;
      if (t >= 0 && t <= q.l && alike(s, q) && Math.abs(side) <= WALL_PT && !(Math.abs(side) > near && on(others, { x: p.x - s.uy * side, y: p.y + s.ux * side }, s))) sides.push(side);
    }
    return sides.some((a, i) => sides.some((b, k) => k > i && (Math.abs(a - b) <= 1 && Math.abs(a) <= near || Math.abs(a) > 1 && Math.abs(a + b) <= 0.2 * Math.abs(a - b))));
  });
  const offs = [];
  for (const s of theirs) for (let t = 5; t < s.l - 5; t += 10) {
    const p = { x: s.a.x + s.ux * t, y: s.a.y + s.uy * t };
    const d = Math.min(...mine.filter((q) => alike(s, q)).map((q) => toPiece(p, q).d), Infinity);
    if (d <= 6 * near) offs.push(d);
  }
  offs.sort((a, b) => a - b);
  const share = (runs) => (total ? sum(runs) / total : 0);
  const worth = (runs) => runs.filter((r) => r.length >= RUN_PT).sort((a, b) => b.length - a.length);
  return {
    found: 1 - share(missed), extra: Math.max(0, share(added) - share(along)), other: share(along), twice: share(doubled), off: offs.length ? offs[offs.length >> 1] : Infinity,
    missed: worth(missed), added: worth(added), doubled: worth(doubled),
  };
}

/** Is a trace good enough to keep as it is? */
export const isRight = (c) => c.found >= 0.95 && c.extra + c.other <= 0.05 && c.twice <= 0.02;
