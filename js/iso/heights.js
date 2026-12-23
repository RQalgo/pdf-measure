// Riser lengths that work themselves out from floor levels and from other risers (docs/ISOMETRIC.md section 2). Pure.
// A riser pipe with no typed length is automatic: what is found here is never stored, so it follows later changes.

import { childMap, pipeIndex, riserSpans } from './model-base.js';

/** How far apart typed lengths between the same two floors may be and still agree. */
const AGREE = 0.005;
const round2 = (n) => Math.round(n * 100) / 100;

/** The riser pipes that are next to each other between the same two known floors: they share one height. */
function stretchesOf(state) {
  const pipes = pipeIndex(state);
  const children = childMap(state);
  return state.pieces.filter((p) => p.kind === 'riser').flatMap((riser) => {
    const out = [];
    riserSpans(state, riser, pipes, children).forEach(({ from, to }, i) => {
      const last = out.at(-1);
      if (last && last.from === from && last.to === to) last.pipes.push(riser.pipes[i]);
      else out.push({ from, to, pipes: [riser.pipes[i]] });
    });
    return out.filter((s) => s.from && s.to && s.from !== s.to);
  });
}

/**
 * floor index -> (floor index -> metres up from the first to the second), for every pair of floors whose height is given:
 * both levels typed, else typed riser lengths between exactly the two that agree. Floors are counted from the bottom.
 */
function knownPairs(floors, stretches) {
  const typed = (i) => floors[i].ffl !== null;
  const at = new Map(floors.map((f, i) => [f.id, i]));
  const pairs = floors.map(() => new Map());
  // A height that is not above 0 going up the list is not used.
  const put = (low, high, height) => {
    if (!(height > 1e-9)) return;
    pairs[low].set(high, height);
    pairs[high].set(low, -height);
  };
  floors.forEach((a, i) => floors.forEach((b, k) => { if (k > i && typed(i) && typed(k)) put(i, k, b.ffl - a.ffl); }));
  const lengths = new Map(); // "low high" -> the typed heights
  for (const stretch of stretches) {
    if (stretch.pipes.some((p) => p.length === null)) continue;
    const [low, high] = [at.get(stretch.from), at.get(stretch.to)].sort((a, b) => a - b);
    if (typed(low) && typed(high)) continue;
    const key = `${low} ${high}`;
    lengths.set(key, [...(lengths.get(key) ?? []), stretch.pipes.reduce((sum, p) => sum + p.length, 0)]);
  }
  for (const [key, found] of lengths) {
    if (Math.max(...found) - Math.min(...found) <= AGREE + 1e-9) put(...key.split(' ').map(Number), found[0]);
  }
  return pairs;
}

/** floor index -> metres above the nearest of the start floors, adding up known pairs, fewest links first. */
function walk(pairs, starts) {
  const out = new Map(starts);
  const todo = [...out.keys()];
  for (let i = 0; i < todo.length; i++) {
    for (const [next, height] of [...pairs[todo[i]]].sort((a, b) => a[0] - b[0])) {
      if (out.has(next)) continue;
      out.set(next, out.get(todo[i]) + height);
      todo.push(next);
    }
  }
  return out;
}

/** Levels of floors without a typed one, where they follow and fit the order of the typed ones. */
function levelsFrom(floors, pairs) {
  const typed = floors.flatMap((f, i) => (f.ffl === null ? [] : [[i, f.ffl]]));
  const out = new Map();
  for (const [i, level] of walk(pairs, typed)) {
    if (floors[i].ffl !== null) continue;
    if (typed.every(([k, other]) => (k < i ? level > other : level < other))) out.set(floors[i].id, round2(level));
  }
  return out;
}

/**
 * @param {import('./model-base.js').State} state
 * @returns {{ lengths: Map<string, number>, ffls: Map<string, number> }} `lengths`: pipe id -> metres, for the automatic
 *   riser pipes that can be known; `ffls`: floor id -> level, for floors without a typed one whose level follows
 */
export function riserHeights(state) {
  const { floors } = state;
  const stretches = stretchesOf(state);
  const pairs = knownPairs(floors, stretches);
  const at = new Map(floors.map((f, i) => [f.id, i]));
  const chains = new Map();
  /** Metres between two floors, or null. */
  function between(a, b) {
    const [low, high] = [at.get(a), at.get(b)].sort((x, y) => x - y);
    // Two typed levels decide, also when they are against the order and so give nothing.
    if (floors[low].ffl !== null && floors[high].ffl !== null) return pairs[low].get(high) ?? null;
    if (!chains.has(low)) chains.set(low, walk(pairs, [[low, 0]]));
    const height = chains.get(low).get(high);
    return height > 1e-9 ? height : null;
  }

  const lengths = new Map();
  for (const { from, to, pipes } of stretches) {
    const blank = pipes.filter((p) => p.length === null);
    if (blank.length !== 1) continue;
    const height = between(from, to);
    if (height === null) continue;
    const left = round2(height - pipes.reduce((sum, p) => sum + (p.length ?? 0), 0));
    if (left > 0) lengths.set(blank[0].id, left);
  }
  return { lengths, ffls: levelsFrom(floors, pairs) };
}
