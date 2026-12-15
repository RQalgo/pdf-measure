// Cleans a raw segment list: removes exact duplicates and merges dashes that were drawn as separate
// short segments into one long line. Pure, so it runs in a worker or in Node tests.
//
// A run of collinear segments is merged only when it clearly is one dashed line: at least four pieces (three of the
// regular length), gaps equal to within 30 % and no longer than a dash, pieces (apart from a shorter first or last
// one) of equal length to within 30 %, at least half of the merged line drawn, and no piece joined to other
// geometry at either end (a piece that is part of a symbol or an outline is not a dash). Pieces that touch or overlap
// are never merged: that keeps solid hatching and tessellated outlines as they are. Irregular patterns such as
// dash-dot are left alone. A rule of thumb: better to miss a dashed line than to invent one. Because no gap is longer
// than a dash, the merged line never stands over a stretch of empty paper longer than one dash.

const DEDUPE_STEP_PT = 0.02;
const MAX_DASH_PT = 100;
const MIN_DASH_PT = 0.3;
const MIN_GAP_PT = 0.3;
const MAX_GAP_RATIO = 1; // a gap is at most this many dashes long
const MIN_PIECES = 4;
const MIN_FULL_PIECES = 3;
const MIN_DRAWN_SHARE = 0.5;
const JOIN_CELL_PT = 0.1; // two ends in the same or neighbouring cells of this size are joined
const REL_TOL = 0.3;
const ABS_TOL = 0.1;
const ANGLE_BINS_PER_RAD = 800;
const OFFSET_BINS_PER_PT = 20;
const OFFSET_SHIFT = 1 << 19;
const INDEX_RANGE = 2 ** 21;

/** Removes segments that are the same line twice, whichever way round they were drawn. */
export function dedupe(seg) {
  const n = seg.length / 4;
  if (n < 2) return seg;
  let size = 1;
  while (size < n * 2) size <<= 1;
  const table = new Int32Array(size);
  const keep = new Uint8Array(n);
  const q = new Int32Array(4);
  let kept = 0;
  const inv = 1 / DEDUPE_STEP_PT;
  const quant = (i, out) => {
    let ax = Math.round(seg[4 * i] * inv), ay = Math.round(seg[4 * i + 1] * inv);
    let bx = Math.round(seg[4 * i + 2] * inv), by = Math.round(seg[4 * i + 3] * inv);
    if (ax > bx || (ax === bx && ay > by)) [ax, ay, bx, by] = [bx, by, ax, ay];
    out[0] = ax; out[1] = ay; out[2] = bx; out[3] = by;
  };
  const other = new Int32Array(4);
  for (let i = 0; i < n; i++) {
    quant(i, q);
    let h = Math.imul(q[0], 0x9e3779b1) ^ Math.imul(q[1], 0x85ebca6b) ^ Math.imul(q[2], 0xc2b2ae35) ^ Math.imul(q[3], 0x27d4eb2f);
    h ^= h >>> 15;
    let slot = h & (size - 1);
    let duplicate = false;
    while (table[slot] !== 0) {
      quant(table[slot] - 1, other);
      if (other[0] === q[0] && other[1] === q[1] && other[2] === q[2] && other[3] === q[3]) {
        duplicate = true;
        break;
      }
      slot = (slot + 1) & (size - 1);
    }
    if (!duplicate) {
      table[slot] = i + 1;
      keep[i] = 1;
      kept += 1;
    }
  }
  if (kept === n) return seg;
  const out = new Float32Array(kept * 4);
  let o = 0;
  for (let i = 0; i < n; i++) {
    if (!keep[i]) continue;
    out.set(seg.subarray(4 * i, 4 * i + 4), o);
    o += 4;
  }
  return out;
}

/**
 * A function that says how many segment ends lie at (or right next to) a point, counting the end it was asked about.
 * Ends are put in cells of JOIN_CELL_PT and kept sorted, so a lookup is a few binary searches.
 */
function endTable(seg) {
  const n = seg.length / 2;
  const cell = (v) => Math.round(v / JOIN_CELL_PT) + 1;
  const keys = new Float64Array(n);
  for (let e = 0; e < n; e++) keys[e] = cell(seg[2 * e]) * INDEX_RANGE + cell(seg[2 * e + 1]);
  keys.sort();
  const lower = (key) => {
    let lo = 0, hi = n;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (keys[mid] < key) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  };
  return (x, y) => {
    let count = 0;
    const cx = cell(x), cy = cell(y);
    for (let dx = -1; dx <= 1; dx++) {
      const base = (cx + dx) * INDEX_RANGE + cy;
      count += lower(base + 2) - lower(base - 1);
    }
    return count;
  };
}

/** Merges regular dashes into long lines. */
export function mergeDashes(seg) {
  const n = seg.length / 4;
  // Candidates: short pieces, with a canonical direction, offset from the origin and extent along the line.
  const cand = [];
  for (let i = 0; i < n; i++) {
    const len = Math.hypot(seg[4 * i + 2] - seg[4 * i], seg[4 * i + 3] - seg[4 * i + 1]);
    if (len >= MIN_DASH_PT && len <= MAX_DASH_PT) cand.push(i);
  }
  const m = cand.length;
  if (m < MIN_PIECES || m >= INDEX_RANGE) return seg;
  const ux = new Float64Array(m), uy = new Float64Array(m), off = new Float64Array(m);
  const t0 = new Float64Array(m), t1 = new Float64Array(m);
  const flip = new Uint8Array(m);
  const keys = new Float64Array(m);
  for (let k = 0; k < m; k++) {
    const i = cand[k];
    let ax = seg[4 * i], ay = seg[4 * i + 1], bx = seg[4 * i + 2], by = seg[4 * i + 3];
    let dx = bx - ax, dy = by - ay;
    const len = Math.hypot(dx, dy);
    dx /= len; dy /= len;
    if (Math.abs(dx) < 1e-4) dx = 0;
    if (dx < 0 || (dx === 0 && dy < 0)) {
      dx = -dx; dy = -dy;
      [ax, ay, bx, by] = [bx, by, ax, ay];
      flip[k] = 1;
    }
    ux[k] = dx; uy[k] = dy;
    off[k] = -dy * ax + dx * ay;
    t0[k] = dx * ax + dy * ay;
    t1[k] = dx * bx + dy * by;
    const theta = Math.atan2(dy, dx);
    const tq = Math.round((theta + Math.PI / 2) * ANGLE_BINS_PER_RAD);
    const cq = Math.round(off[k] * OFFSET_BINS_PER_PT) + OFFSET_SHIFT;
    keys[k] = (tq * 2 * OFFSET_SHIFT + cq) * INDEX_RANGE + k;
  }
  keys.sort();
  const order = new Int32Array(m);
  for (let k = 0; k < m; k++) order[k] = keys[k] % INDEX_RANGE;
  const group = (k) => Math.floor(keys[k] / INDEX_RANGE);

  const merged = [];
  const used = new Uint8Array(n);
  let joinedAt = null;
  // Is an end of segment i joined to an end of another segment? Looks up a sorted list of all ends, built on first use.
  const joined = (i, which) => {
    if (!joinedAt) joinedAt = endTable(seg);
    return joinedAt(seg[4 * i + 2 * which], seg[4 * i + 2 * which + 1]) > 1;
  };
  let a = 0;
  while (a < m) {
    // Group = same angle bin, offsets in neighbouring bins.
    let b = a + 1;
    const angle = (g) => Math.floor(g / (2 * OFFSET_SHIFT));
    while (b < m && angle(group(b)) === angle(group(a)) && group(b) - group(b - 1) <= 1) b++;
    if (b - a >= MIN_PIECES) {
      const members = Array.from(order.subarray(a, b)).sort((p, q) => t0[p] - t0[q]);
      mergeGroup(members, cand, seg, t0, t1, off, flip, used, merged, joined);
    }
    a = b;
  }
  if (!merged.length) return seg;
  let kept = 0;
  for (let i = 0; i < n; i++) if (!used[i]) kept += 1;
  const out = new Float32Array((kept + merged.length / 4) * 4);
  let o = 0;
  for (let i = 0; i < n; i++) {
    if (used[i]) continue;
    out.set(seg.subarray(4 * i, 4 * i + 4), o);
    o += 4;
  }
  out.set(merged, o);
  return out;
}

function mergeGroup(members, cand, seg, t0, t1, off, flip, used, merged, joined) {
  const g = members.length;
  const len = (j) => t1[members[j]] - t0[members[j]];
  const gap = (j) => t0[members[j + 1]] - t1[members[j]]; // between piece j and j + 1
  const near = (value, ref) => Math.abs(value - ref) <= REL_TOL * ref + ABS_TOL;
  let k = 0;
  while (k + 2 < g) {
    const g0 = gap(k);
    const ref = len(k + 1);
    if (g0 < MIN_GAP_PT || g0 > MAX_GAP_RATIO * ref) { k += 1; continue; }
    if (len(k) > ref * (1 + REL_TOL) + ABS_TOL) { k += 1; continue; }
    // All pieces must lie on one line: the offsets of this group are within one bin, check the real spread.
    let end = k + 1;
    let full = 1 + (near(len(k), ref) ? 1 : 0); // pieces of the regular length
    for (let j = k + 2; j < g; j++) {
      const gj = gap(j - 1);
      if (!near(gj, g0) || gj < MIN_GAP_PT) break;
      if (near(len(j), ref)) {
        end = j;
        full += 1;
      } else {
        if (len(j) < ref) end = j; // a shorter last piece
        break;
      }
    }
    if (end - k + 1 < MIN_PIECES || full < MIN_FULL_PIECES) { k += 1; continue; }
    let drawn = 0;
    for (let j = k; j <= end; j++) drawn += len(j);
    if (drawn < MIN_DRAWN_SHARE * (t1[members[end]] - t0[members[k]])) { k += 1; continue; }
    let lo = Infinity, hi = -Infinity;
    for (let j = k; j <= end; j++) {
      lo = Math.min(lo, off[members[j]]);
      hi = Math.max(hi, off[members[j]]);
    }
    if (hi - lo > 2 / OFFSET_BINS_PER_PT) { k += 1; continue; }
    let attached = false;
    for (let j = k; j <= end && !attached; j++) attached = joined(cand[members[j]], 0) || joined(cand[members[j]], 1);
    if (attached) { k += 1; continue; }
    // Replace the run by one segment from the start of the first piece to the end of the last.
    const first = cand[members[k]], last = cand[members[end]];
    const ends = (idx, k2) => (flip[k2] ? [seg[4 * idx + 2], seg[4 * idx + 3], seg[4 * idx], seg[4 * idx + 1]] : [seg[4 * idx], seg[4 * idx + 1], seg[4 * idx + 2], seg[4 * idx + 3]]);
    const [sx, sy] = ends(first, members[k]);
    const [, , ex, ey] = ends(last, members[end]);
    merged.push(sx, sy, ex, ey);
    for (let j = k; j <= end; j++) used[cand[members[j]]] = 1;
    k = end + 1;
  }
}

/** Drops duplicates, then merges regular dashes. */
export function cleanSegments(seg) {
  return mergeDashes(dedupe(seg));
}
