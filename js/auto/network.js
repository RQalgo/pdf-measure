// Auto-trace, last step: joined pieces -> a network of points and edges, the part of it that was clicked, and that as routes.
//
// The longest run through the clicked pipe is the first route. Of what is left, the longest run that hangs on a route already made is
// the next, and so on, so every branch ends on another route and the app counts the tee there by itself. Pure.

/** @typedef {{ x: number, y: number }} Pt */

const SAME_PT = 0.05;
const STRAIGHTEN_PT = 0.45; // corners that leave the line by less are noise of the drawing
const MAX_ROUTES = 400;

/**
 * @param {import('./pipes.js').Pipe[]} pipes
 * @param {import('./joints.js').Link[]} links
 * @param {object[]} stops chambers: a piece that runs right through one is cut there
 */
export function buildNetwork(pipes, links, stops = []) {
  /** @type {Pt[]} */
  const nodes = [];
  const edges = []; // { a, b, pipe }
  const node = (x, y) => nodes.push({ x, y }) - 1;
  // Per piece the places along it that matter: { s, node }.
  const marks = pipes.map(() => []);
  const ends = pipes.map(() => [null, null]);
  const project = (p, at) => (at.x - p.x0) * p.ux + (at.y - p.y0) * p.uy;
  const point = (p, s) => ({ x: p.x0 + p.ux * s, y: p.y0 + p.uy * s });

  // Ends first: an elbow or a tee moves the end of its piece to where the centrelines meet.
  const bridges = [];
  for (const l of links) {
    if (l.type === 'elbow') {
      const n = node(l.at.x, l.at.y);
      ends[l.a][l.ea] = n;
      ends[l.b][l.eb] = n;
    } else if (l.type === 'straight' || l.type === 'crossing') {
      bridges.push(l);
    }
  }
  for (const l of bridges) {
    const E = l.ea ? pipes[l.a].length : 0, F = l.eb ? pipes[l.b].length : 0;
    const p = point(pipes[l.a], E), q = point(pipes[l.b], F);
    if (Math.hypot(p.x - q.x, p.y - q.y) < SAME_PT) {
      const n = node(p.x, p.y);
      ends[l.a][l.ea] = n;
      ends[l.b][l.eb] = n;
    } else {
      const m = node(p.x, p.y), k = node(q.x, q.y);
      ends[l.a][l.ea] = m;
      ends[l.b][l.eb] = k;
      l.edge = edges.push({ a: m, b: k, pipe: -1 }) - 1;
    }
  }
  pipes.forEach((p, i) => {
    for (const e of [0, 1]) if (ends[i][e] === null) ends[i][e] = node(e ? p.x1 : p.x0, e ? p.y1 : p.y0);
    marks[i].push({ s: -Infinity, node: ends[i][0] }, { s: Infinity, node: ends[i][1] });
  });
  /** The node for a branch at a point past end `e` of piece b: on the piece that follows, or on a stretch that is added to b. */
  const added = new Map(); // end -> places on such a stretch
  const further = (b, e, at) => {
    const on = bridges.find((l) => (l.a === b && l.ea === e) || (l.b === b && l.eb === e));
    if (on) {
      const next = on.a === b ? on.b : on.a;
      const s = project(pipes[next], at);
      if (s < SAME_PT || s > pipes[next].length - SAME_PT) return null;
      const n = node(point(pipes[next], s).x, point(pipes[next], s).y);
      marks[next].push({ s, node: n });
      return n;
    }
    const n = node(at.x, at.y);
    const key = 2 * b + e;
    if (!added.has(key)) added.set(key, { from: ends[b][e], nodes: [] });
    added.get(key).nodes.push(n);
    return n;
  };
  // Tees: on a piece, or on the bridge between two pieces of main.
  const onBridge = new Map();
  for (const l of links) {
    if (l.type !== 'tee') continue;
    const q = pipes[l.b];
    const s = project(q, l.at);
    let n = null;
    // A piece that turns goes on to the corner.
    const [from, to] = ends[l.b].map((k) => project(q, nodes[k]));
    if (s > Math.min(0, from) + SAME_PT && s < Math.max(q.length, to) - SAME_PT) {
      const near = marks[l.b].find((m) => Math.abs(m.s - s) < SAME_PT);
      n = near ? near.node : node(point(q, s).x, point(q, s).y);
      if (!near) marks[l.b].push({ s, node: n });
    } else {
      const e = s > q.length / 2 ? 1 : 0;
      const bridge = bridges.find((b) => b.edge !== undefined && ((b.a === l.b && b.ea === e) || (b.b === l.b && b.eb === e)));
      if (bridge) {
        const list = onBridge.get(bridge.edge) ?? [];
        onBridge.set(bridge.edge, list);
        const A = nodes[edges[bridge.edge].a], B = nodes[edges[bridge.edge].b];
        const len = Math.hypot(B.x - A.x, B.y - A.y);
        const t = Math.max(0, Math.min(len, ((l.at.x - A.x) * (B.x - A.x) + (l.at.y - A.y) * (B.y - A.y)) / len));
        const near = list.find((m) => Math.abs(m.t - t) < 0.3);
        if (near) n = near.node;
        else {
          n = node(A.x + ((B.x - A.x) * t) / len, A.y + ((B.y - A.y) * t) / len);
          list.push({ t, node: n });
        }
      } else n = ends[l.b][e];
      // Beyond the end of the main, where that joined on without a gap: on what it goes on with, or on a stretch of its own.
      if (Math.hypot(nodes[n].x - l.at.x, nodes[n].y - l.at.y) > 0.1) n = further(l.b, e, l.at) ?? n;
    }
    // The branch ends on the main's centreline.
    const old = ends[l.a][l.ea];
    ends[l.a][l.ea] = n;
    for (const m of marks[l.a]) if (m.node === old && !Number.isFinite(m.s)) m.node = n;
    for (const ed of edges) {
      if (ed.a === old) ed.a = n;
      if (ed.b === old) ed.b = n;
    }
  }
  for (const { from, nodes: list } of added.values()) {
    const far = (n) => Math.hypot(nodes[n].x - nodes[from].x, nodes[n].y - nodes[from].y);
    [from, ...list.sort((p, q) => far(p) - far(q))].forEach((n, i, all) => i && edges.push({ a: all[i - 1], b: n, pipe: -1 }));
  }
  for (const [index, list] of onBridge) {
    const { a, b } = edges[index];
    list.sort((p, q) => p.t - q.t);
    let from = a;
    for (const m of list) {
      edges.push({ a: from, b: m.node, pipe: -1 });
      from = m.node;
    }
    edges[index] = { a: from, b, pipe: -1 };
  }
  // Chambers that a piece runs through.
  pipes.forEach((p, i) => {
    for (const c of stops) {
      const s = project(p, c);
      const size = Math.min(c.a, c.b);
      if (s < size || s > p.length - size || Math.abs((c.y - p.y0) * p.ux - (c.x - p.x0) * p.uy) > 0.45 * size) continue;
      const at = point(p, s);
      marks[i].push({ s, node: node(at.x, at.y), next: node(at.x, at.y) });
    }
  });
  pipes.forEach((p, i) => {
    marks[i].sort((a, b) => a.s - b.s);
    for (let k = 1; k < marks[i].length; k++) {
      const a = marks[i][k - 1].next ?? marks[i][k - 1].node, b = marks[i][k].node;
      if (a !== b) edges.push({ a, b, pipe: i });
    }
  });
  return { nodes, edges };
}

const lengthOf = (net, e) => Math.hypot(net.nodes[e.a].x - net.nodes[e.b].x, net.nodes[e.a].y - net.nodes[e.b].y);

/** The edges joined to the one nearest to a point (within `reach`); null when none is that near. */
export function clickedPart(net, at, reach) {
  let best = -1, bestD = reach;
  net.edges.forEach((e, i) => {
    const a = net.nodes[e.a], b = net.nodes[e.b];
    const dx = b.x - a.x, dy = b.y - a.y, l2 = dx * dx + dy * dy;
    const t = l2 ? Math.max(0, Math.min(1, ((at.x - a.x) * dx + (at.y - a.y) * dy) / l2)) : 0;
    const d = Math.hypot(at.x - a.x - t * dx, at.y - a.y - t * dy);
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  });
  if (best < 0) return null;
  const byNode = new Map();
  net.edges.forEach((e, i) => {
    for (const n of [e.a, e.b]) {
      if (byNode.has(n)) byNode.get(n).push(i);
      else byNode.set(n, [i]);
    }
  });
  const part = new Set([best]);
  const queue = [best];
  while (queue.length) {
    const e = net.edges[queue.pop()];
    for (const n of [e.a, e.b]) {
      for (const i of byNode.get(n)) {
        if (part.has(i)) continue;
        part.add(i);
        queue.push(i);
      }
    }
  }
  return { first: best, edges: [...part] };
}

/**
 * Splits a joined part into routes.
 * @returns {{ routes: Pt[][], left: number }} `left`: edges not turned into routes because there were too many
 */
export function routesOf(net, { first, edges }) {
  const open = new Set(edges.filter((i) => net.edges[i].a !== net.edges[i].b));
  const at = new Map();
  for (const i of open) {
    for (const n of [net.edges[i].a, net.edges[i].b]) {
      if (at.has(n)) at.get(n).push(i);
      else at.set(n, [i]);
    }
  }
  const other = (i, n) => (net.edges[i].a === n ? net.edges[i].b : net.edges[i].a);
  /** The longest way from a node over open edges, not over `not`. On a ring each node is passed once. */
  const longest = (start, not = -1, seenBefore = []) => {
    const seen = new Set([start, ...seenBefore]);
    const from = new Map([[start, { d: 0, edge: -1, back: -1 }]]);
    const stack = [start];
    let far = start;
    while (stack.length) {
      const n = stack.pop();
      for (const i of at.get(n) ?? []) {
        if (!open.has(i) || i === not) continue;
        const m = other(i, n);
        if (seen.has(m)) continue;
        seen.add(m);
        from.set(m, { d: from.get(n).d + lengthOf(net, net.edges[i]), edge: i, back: n });
        if (from.get(m).d > from.get(far).d) far = m;
        stack.push(m);
      }
    }
    const nodes = [far], used = [];
    for (let n = far; from.get(n).edge >= 0; n = from.get(n).back) {
      used.push(from.get(n).edge);
      nodes.push(from.get(n).back);
    }
    return { nodes: nodes.reverse(), used, d: from.get(far).d };
  };

  const chains = [];
  const take = (nodes, used) => {
    for (const i of used) open.delete(i);
    chains.push(nodes);
  };
  if (open.has(first)) {
    const e = net.edges[first];
    const one = longest(e.a, first, [e.b]);
    const two = longest(e.b, first, one.nodes);
    take([...one.nodes].reverse().concat(two.nodes), [first, ...one.used, ...two.used]);
  }
  while (open.size && chains.length < MAX_ROUTES) {
    let best = null;
    const roots = new Set(chains.flat());
    for (const n of roots) {
      for (const i of at.get(n) ?? []) {
        if (!open.has(i)) continue;
        const m = other(i, n);
        const more = longest(m, i, [n]);
        const d = lengthOf(net, net.edges[i]) + more.d;
        if (!best || d > best.d) best = { d, nodes: [n, ...more.nodes], used: [i, ...more.used] };
      }
    }
    if (!best) break;
    // On a ring the last edge comes back to a route that is there already.
    take(best.nodes, best.used);
  }
  const routes = chains.map((c) => straighten(c.map((n) => net.nodes[n]))).filter((r) => r.length >= 2);
  return { routes, left: open.size };
}

/** Leaves out points that hardly turn the route (Douglas-Peucker). */
export function straighten(points, tol = STRAIGHTEN_PT) {
  const clean = points.filter((p, i) => i === 0 || Math.hypot(p.x - points[i - 1].x, p.y - points[i - 1].y) > SAME_PT);
  if (clean.length < 3) return clean;
  const keep = new Uint8Array(clean.length);
  keep[0] = keep[clean.length - 1] = 1;
  const stack = [[0, clean.length - 1]];
  while (stack.length) {
    const [lo, hi] = stack.pop();
    const a = clean[lo], b = clean[hi];
    const l = Math.hypot(b.x - a.x, b.y - a.y);
    let worst = -1, off = tol;
    for (let i = lo + 1; i < hi; i++) {
      const p = clean[i];
      const d = l > 1e-9 ? Math.abs((p.x - a.x) * (b.y - a.y) - (p.y - a.y) * (b.x - a.x)) / l : Math.hypot(p.x - a.x, p.y - a.y);
      if (d > off) {
        off = d;
        worst = i;
      }
    }
    if (worst < 0) continue;
    keep[worst] = 1;
    stack.push([lo, worst], [worst, hi]);
  }
  return clean.filter((_, i) => keep[i]);
}
