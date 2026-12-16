// An independent count of fittings on random pages, written straight from the rules (not from js/core/junctions.js), compared
// with the app for every route, the page totals and the project totals. The pages are routes on a coarse grid with ends a hair
// off it, corrections and hand-placed tees, and no route that touches or crosses itself.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { routeFittings } from '../../js/core/junctions.js';
import { pageTotals, projectTotals } from '../../js/core/totals.js';

let seed = 11;
const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
const ri = (n) => Math.floor(rnd() * n);

const D = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
function segDist(p, a, b) {
  const l2 = (b.x - a.x) ** 2 + (b.y - a.y) ** 2;
  let t = l2 ? ((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) / l2 : 0;
  t = Math.max(0, Math.min(1, t));
  return { d: D(p, { x: a.x + t * (b.x - a.x), y: a.y + t * (b.y - a.y) }), q: { x: a.x + t * (b.x - a.x), y: a.y + t * (b.y - a.y) } };
}
const ang = (a, b) => Math.atan2(b.y - a.y, b.x - a.x) * 180 / Math.PI;
const wrap = (d) => { let x = d % 360; if (x > 180) x -= 360; if (x <= -180) x += 360; return x; };
const turn = (a, b, c) => Math.abs(wrap(ang(b, c) - ang(a, b)));
const kindOf = (a) => (a < 15 - 1e-9 ? 'none' : a <= 67.5 + 1e-9 ? '45' : a <= 150 + 1e-9 ? '90' : 'none');

/** What the end of route `o` (end 0 = first point, 1 = last) leaves towards. */
const leaves = (o, e) => {
  const P = o.points;
  const own = e ? P.at(-1) : P[0];
  for (let k = 1; k < P.length; k++) {
    const q = e ? P[P.length - 1 - k] : P[k];
    if (D(own, q) >= 0.5) return q;
  }
  return null;
};

/** The pass of route R that the end point q touches: { seg, corner } for the nearest segment, a corner on a tie; null if none. */
function passOf(R, q, v) {
  const P = R.points;
  if (D(q, P[0]) <= 1 || D(q, P.at(-1)) <= 1) return null;
  let best = null;
  for (let i = 0; i < P.length - 1; i++) {
    const s = segDist(q, P[i], P[i + 1]);
    if (s.d > 1) continue;
    const corner = D(q, P[i]) <= 1 || D(q, P[i + 1]) <= 1;
    if (!best || s.d < best.d - 1e-6 || (s.d <= best.d + 1e-6 && corner && !best.corner)) best = { i, d: s.d, q: s.q, corner };
  }
  if (!best) return null;
  let k = -1;
  if (D(best.q, P[best.i]) <= 1) k = best.i; else if (D(best.q, P[best.i + 1]) <= 1) k = best.i + 1;
  const ways = k >= 0 ? [P[k - 1], P[k + 1]] : [P[best.i], P[best.i + 1]];
  const at = k >= 0 ? P[k] : q;
  if (v && ways.some((w) => w && D(at, w) >= 0.5 && Math.abs(wrap(ang(q, v) - ang(at, w))) <= 15)) return null;
  return best;
}

function oracle(page, R) {
  const P = R.points;
  const shapeAt = (i) => R.bends[P[i].id] ?? kindOf(turn(P[i - 1], P[i], P[i + 1]));
  const isInterior = (i) => i > 0 && i < P.length - 1;
  const cornerTees = new Set(); // interior corners with a counted tee
  const spots = []; // tees away from corners
  const dropped = new Set();
  let kindsB = 0;
  let kindsS = 0;
  const addSpot = (q, hand) => { if (!spots.some((s) => D(s, q) <= 1) || hand) spots.push(q); };

  // Automatic tees from the ends of other routes.
  const autoCorner = new Set();
  const autoSpots = [];
  for (const O of page.routes) {
    if (O === R) continue;
    for (const e of [0, 1]) {
      const q = e ? O.points.at(-1) : O.points[0];
      const pass = passOf(R, q, leaves(O, e));
      if (!pass) continue;
      const near = [pass.i, pass.i + 1].filter((j) => isInterior(j) && D(pass.q, P[j]) <= 3 && shapeAt(j) !== 'none');
      let k = -1;
      if (D(pass.q, P[pass.i]) <= 1) k = pass.i; else if (D(pass.q, P[pass.i + 1]) <= 1) k = pass.i + 1;
      if (k < 0 && near.length) k = near.reduce((u, w) => (D(pass.q, P[u]) <= D(pass.q, P[w]) ? u : w));
      if (k >= 0 && isInterior(k)) {
        if (Object.hasOwn(R.bends, P[k].id)) continue; // a correction wins
        autoCorner.add(k);
      } else if (!autoSpots.some((s) => D(s, pass.q) <= 1)) autoSpots.push(pass.q);
    }
  }
  // Three or more ends at one place with nothing passing.
  const groupTee = [];
  for (const e of [0, 1]) {
    const p = e ? P.at(-1) : P[0];
    const ends = [];
    for (const O of page.routes) for (const f of [0, 1]) if (D(p, f ? O.points.at(-1) : O.points[0]) <= 1) ends.push({ O, f, v: leaves(O, f) });
    if (new Set(ends.map((x) => x.O)).size < 3) continue;
    if (page.routes.some((Q) => Q.points.some((_, i) => i < Q.points.length - 1 && segDist(p, Q.points[i], Q.points[i + 1]).d <= 1) && !(D(p, Q.points[0]) <= 1 || D(p, Q.points.at(-1)) <= 1))) continue;
    let best = null;
    for (let a = 0; a < ends.length; a++) for (let b = a + 1; b < ends.length; b++) {
      if (ends[a].O === ends[b].O) continue;
      const t = 180 - Math.abs(wrap(ang(p, ends[a].v) - ang(p, ends[b].v)));
      const ia = page.routes.indexOf(ends[a].O);
      const ib = page.routes.indexOf(ends[b].O);
      const lo = Math.min(ia, ib);
      const hi = Math.max(ia, ib);
      if (!best || t < best.t - 1e-6 || (Math.abs(t - best.t) <= 1e-6 && (lo < best.lo || (lo === best.lo && hi < best.hi)))) best = { t, lo, hi };
    }
    if (page.routes[best.lo] === R && ends.some((x) => x.O === R && x.f === e)) groupTee.push({ x: p.x, y: p.y, kind: best.t < 15 - 1e-9 ? 'straight' : 'branch', hand: false });
  }
  // Hand tees.
  const hand = [];
  for (const m of R.markers) {
    if (m.kind !== 'tee') continue;
    const i = P.findIndex((p) => p.id === m.pointId);
    const q = { x: P[i].x + m.t * (P[i + 1].x - P[i].x), y: P[i].y + m.t * (P[i + 1].y - P[i].y) };
    const onEnd = D(q, P[0]) <= 1 ? 0 : D(q, P.at(-1)) <= 1 ? 1 : -1;
    if (onEnd >= 0) {
      const p = onEnd ? P.at(-1) : P[0];
      const O = page.routes.filter((x) => x !== R);
      const passes = O.some((Q) => passOf(Q, p, leaves(R, onEnd)));
      const ends = page.routes.flatMap((Q) => [0, 1].filter((f) => D(p, f ? Q.points.at(-1) : Q.points[0]) <= 1).map(() => Q));
      let group = false;
      if (new Set(ends).size >= 3) group = !page.routes.some((Q) => Q.points.some((_, a) => a < Q.points.length - 1 && segDist(p, Q.points[a], Q.points[a + 1]).d <= 1) && !(D(p, Q.points[0]) <= 1 || D(p, Q.points.at(-1)) <= 1));
      if (passes || group) continue;
    }
    let corner = -1;
    if (m.t <= 1e-6) corner = i; else if (m.t >= 1 - 1e-6) corner = i + 1;
    hand.push({ q, corner: corner >= 0 && isInterior(corner) ? corner : -1 });
  }
  // Counting: hand tees first, an automatic tee at the same place is not counted again.
  let S = 0;
  let B = 0;
  const tee = new Set();
  for (const h of hand) {
    if (h.corner >= 0) { tee.add(h.corner); (shapeAt(h.corner) !== 'none' ? B++ : S++); } else S++;
  }
  const handAt = (q) => hand.some((h) => D(h.q, q) <= 1);
  for (const k of autoCorner) {
    if (hand.some((h) => h.corner >= 0 && h.corner === k) || handAt(P[k])) continue;
    tee.add(k);
    shapeAt(k) !== 'none' ? B++ : S++;
  }
  for (const s of autoSpots) if (!handAt(s)) S++;
  for (const g of groupTee) if (!handAt(g)) (g.kind === 'straight' ? S++ : B++);
  const c = { 90: 0, 45: 0 };
  for (let i = 1; i < P.length - 1; i++) {
    const fixed = Object.hasOwn(R.bends, P[i].id);
    const k = shapeAt(i);
    if (tee.has(i) && !fixed) continue;
    if (k === '90' || k === '45') c[k]++;
  }
  return [c[90], c[45], S, B];
}

const polyOk = (pts) => {
  for (let i = 0; i < pts.length - 1; i++) {
    for (let j = i + 1; j < pts.length - 1; j++) {
      const near = j === i + 1;
      const d = Math.min(segDist(pts[i], pts[j], pts[j + 1]).d, segDist(pts[i + 1], pts[j], pts[j + 1]).d, segDist(pts[j], pts[i], pts[i + 1]).d, segDist(pts[j + 1], pts[i], pts[i + 1]).d);
      if (near ? turn(pts[i], pts[i + 1], pts[j + 1]) > 150 || false : d <= 3) return false;
    }
  }
  return true;
};

function randomPage() {
  const routes = [];
  let id = 0;
  const count = 2 + ri(5);
  while (routes.length < count) {
    const pts = [];
    let x = ri(5);
    let y = ri(5);
    const n = 2 + ri(4);
    for (let j = 0; j < n; j++) {
      pts.push({ id: `p${id++}`, x: x * 40, y: y * 40 });
      let dx;
      let dy;
      do { dx = ri(3) - 1; dy = ri(3) - 1; } while (!dx && !dy);
      const m = 1 + ri(2);
      x += dx * m;
      y += dy * m;
    }
    const nudge = () => [0, 0, 0.6, -0.6, 2, -2, 2.8, -2.8][ri(8)];
    if (rnd() < 0.5) { pts[0].x += nudge(); pts[0].y += nudge(); }
    if (rnd() < 0.5) { pts.at(-1).x += nudge(); pts.at(-1).y += nudge(); }
    if (rnd() < 0.25) pts.at(-1).y += [5, -5, 9][ri(3)]; // a last leg that is nearly along the one before it
    if (!polyOk(pts) || pts.some((p) => p.x < -5 || p.x > 205 || p.y < -5 || p.y > 205)) continue;
    const bends = {};
    if (n > 2 && rnd() < 0.15) bends[pts[1].id] = ['90', '45', 'none'][ri(3)];
    const markers = [];
    if (rnd() < 0.2) markers.push({ id: `m${id++}`, kind: 'tee', pointId: pts[0].id, t: [0, 0.5, 1][ri(3)] === 1 && n > 2 ? 1 : [0, 0.5][ri(2)] });
    if (rnd() < 0.1) markers.push({ id: `v${id++}`, kind: 'valve', pointId: pts[0].id, t: 0.5 });
    routes.push({ id: `r${routes.length}`, name: `Route ${routes.length + 1}`, color: '#000', scaleId: 's', bends, markers, points: pts });
  }
  return { scales: [{ id: 's', n: 100 }], routes };
}

test('3000 random pages: every route, the page totals and the project totals agree with an independent count', () => {
  let routesChecked = 0;
  let withTees = 0;
  let threeWay = 0;
  for (let it = 0; it < 3000; it++) {
    const page = randomPage();
    const sum = [0, 0, 0, 0];
    for (const r of page.routes) {
      const f = routeFittings(page, r);
      const got = [f.count90, f.count45, f.teesStraight, f.teesBranch];
      const want = oracle(page, r);
      assert.deepEqual(got, want, `page ${it} ${r.id}: ${JSON.stringify(page.routes.map((q) => [q.id, q.points.map((p) => [p.x, p.y].join(',')).join(' '), q.bends, q.markers.map((m) => [m.kind, m.pointId, m.t])]))}`);
      want.forEach((v, i) => { sum[i] += v; });
      routesChecked++;
      if (want[2] + want[3]) withTees++;
    }
    const t = pageTotals(page);
    assert.deepEqual([t.count90, t.count45, t.teesStraight, t.teesBranch], sum, `page ${it} totals`);
    const all = projectTotals({ documents: [{ pages: { 0: page, 1: page } }] });
    assert.deepEqual([all.count90, all.count45, all.teesStraight, all.teesBranch], sum.map((v) => v * 2), `page ${it} project`);
    if (page.routes.some((r) => routeFittings(page, r).tees.some((x) => x.auto && x.branches.length >= 2 && x.pointId === null && x.index !== undefined && !x.markerId))) threeWay++;
  }
  assert.ok(routesChecked > 10000 && withTees > 1500, `the pages had tees to count (${withTees} routes of ${routesChecked})`);
  assert.ok(threeWay > 0);
});
