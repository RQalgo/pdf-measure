// Riser lengths that work themselves out from floor levels and from other risers (docs/ISOMETRIC.md section 2). Pure.
// A riser pipe with no typed length is automatic: what is found here is never stored, so it follows later changes.

import { childMap, pipeIndex, riserSpans } from './model-base.js';

/** How far apart typed lengths between the same two floors may be and still agree. */
const AGREE = 0.005;
const round2 = (n) => Math.round(n * 100) / 100;

const sumOf = (pipes) => pipes.reduce((sum, p) => sum + (p.length ?? 0), 0);
const between2 = (s) => s.from && s.to && s.from !== s.to;

/** Pipes of a riser with their spans, in groups of neighbours between the same two floors. */
function grouped(list) {
  const out = [];
  for (const { pipe, from, to } of list) {
    const last = out.at(-1);
    if (last && last.from === from && last.to === to) last.pipes.push(pipe);
    else out.push({ from, to, pipes: [pipe] });
  }
  return out;
}

/**
 * `stretches`: the riser pipes that are next to each other between the same two known floors, which share one height.
 * `shares`: the pipes that a typed length was shared between by guess, with their sum, which is what was typed.
 */
function stretchesOf(state) {
  const pipes = pipeIndex(state);
  const children = childMap(state);
  const stretches = [];
  const shares = [];
  for (const riser of state.pieces.filter((p) => p.kind === 'riser')) {
    const list = riserSpans(state, riser, pipes, children).map((span, i) => ({ ...span, pipe: riser.pipes[i] }));
    stretches.push(...grouped(list).filter(between2));
    for (const key of new Set(riser.pipes.map((p) => p.guess).filter(Boolean))) {
      const mine = list.filter((x) => x.pipe.guess === key);
      shares.push({ from: mine[0].from, to: mine.at(-1).to, total: sumOf(mine.map((x) => x.pipe)), parts: grouped(mine) });
    }
  }
  return { stretches, shares };
}

/**
 * The lengths of the shares of a typed length, where the floors say more than the guess: a part whose height is known gets
 * it and the others the rest, so that they still add up to what was typed. Without a part that is known, nothing.
 */
function shareOut({ total, parts }, between) {
  if (parts.length < 2) return [];
  const known = parts.map((s) => (between2(s) ? between(s.from, s.to) : null));
  if (known.every((height) => height === null)) return [];
  // With every part known, the last one takes what the others leave.
  if (known.every((height) => height !== null)) known[known.length - 1] = null;
  const rest = total - known.reduce((sum, height) => sum + (height ?? 0), 0);
  if (!(rest > 1e-9)) return [];
  const open = sumOf(parts.filter((_, i) => known[i] === null).flatMap((s) => s.pipes));
  const all = parts.flatMap((s, i) => {
    const height = known[i] ?? rest * (open ? sumOf(s.pipes) / open : 1 / known.filter((k) => k === null).length);
    const whole = sumOf(s.pipes);
    return s.pipes.map((p) => [p.id, round2(height * (whole ? p.length / whole : 1 / s.pipes.length))]);
  });
  // What rounding leaves goes to the last.
  all[all.length - 1][1] = round2(total - all.slice(0, -1).reduce((sum, [, length]) => sum + length, 0));
  return all;
}

/**
 * floor index -> (floor index -> metres up from the first to the second), for every pair of floors whose height is given:
 * both levels typed, else typed riser lengths between exactly the two that agree. Floors are counted from the bottom.
 */
function knownPairs(floors, { stretches, shares }) {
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
  // A share is a guess and says nothing by itself; the shares of a typed length together do.
  const given = [
    ...stretches.filter((s) => s.pipes.every((p) => p.length !== null && !p.guess)).map((s) => ({ ...s, total: sumOf(s.pipes) })),
    ...shares.filter(between2),
  ];
  for (const { from, to, total } of given) {
    const [low, high] = [at.get(from), at.get(to)].sort((a, b) => a - b);
    if (typed(low) && typed(high)) continue;
    const key = `${low} ${high}`;
    lengths.set(key, [...(lengths.get(key) ?? []), total]);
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
 *   riser pipes that can be known, and for the guessed ones about which the floors say more than the guess; `ffls`: floor
 *   id -> level, for floors without a typed one whose level follows
 */
export function riserHeights(state) {
  const { floors } = state;
  const found = stretchesOf(state);
  const pairs = knownPairs(floors, found);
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

  const lengths = new Map(found.shares.flatMap((share) => shareOut(share, between)));
  for (const { from, to, pipes } of found.stretches) {
    const blank = pipes.filter((p) => p.length === null);
    if (blank.length !== 1) continue;
    const height = between(from, to);
    if (height === null) continue;
    const left = round2(height - pipes.reduce((sum, p) => sum + (lengths.get(p.id) ?? p.length ?? 0), 0));
    if (left > 0) lengths.set(blank[0].id, left);
  }
  return { lengths, ffls: levelsFrom(floors, pairs) };
}
