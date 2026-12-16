// Snap queries over a SnapIndex. Pure and synchronous: it finds the best snap point near a position.
//
// Everything is judged relative to the search radius R, so the result does not depend on the zoom,
// the paper size or the pipe size. A hit has a score (lower is better): its distance in units of R times a
// factor for its kind, plus a penalty for very short segments (text outlines, hatching, symbols).
//
//   kind    factor  what
//   end     0.25    a corner: two or more lines end at the same point
//   cross   0.30    two lines cross, or a line end touches another line (a tee)
//   cross   0.10    two midlines cross (the corner of a double-line pipe)
//   end     0.50    the free end of a single line
//   mid     0.35    midline between two near-parallel lines that face each other
//   line    1.00    nearest point on a line
//
// 'line' and 'mid' hits also carry a flat cost of 0.35, so a corner near the cursor beats a line under it (a free
// end must be within 0.7 R, a crossing within 1.2 R), and corners are easy to catch while sliding along a line.
//
// A midline is offered only between two lines that look like the two walls of one pipe (spacing small against their
// length, and their ends line up or both are joined to other lines), with the cursor in the middle half between them
// and no other line in the strip. Otherwise the nearest real line wins.
//
// Work per query is capped (MAX_SCAN segments, nearest cells first, tiny segments skipped in dense areas), so zoomed
// far out the cost stays flat.
//
// A line that lies between two parallel lines (a drawn centreline, the axis of a double-line pipe) gets factor
// 0.2 for 'line', 0.05 for its corners and 0.1 for its other ends and crossings, so it beats the walls on either
// side, their corners, and the computed midline. Midlines that would involve it are dropped.

const F_JOINT = 0.25, F_CROSS = 0.3, F_MIDCROSS = 0.1, F_END = 0.5, F_MID = 0.35, F_LINE = 1;
const F_CENTRE_LINE = 0.2, F_CENTRE_JOINT = 0.05, F_CENTRE_POINT = 0.1;
const LINE_BASE = 0.35; // a flat cost on 'line' and 'mid' hits: a corner within about 0.8 radius beats a line right under the cursor
const GATHER = 2; // lines up to this many radii away take part in mid and cross tests (the far wall of a wide pipe)
const POOL = 24;
const MIN_POOL_LEN = 0.5; // in radii: shorter segments only count as 'line' and 'end'
const SHORT_FULL = 1.2; // in radii: segments at least this long get no penalty
const SHORT_PENALTY = 1.2;
const SIN_PARALLEL = 0.05;
const MID_MIN = 0.12, MID_MAX = 4; // spacing range for a midline, in radii
const MID_OVERLAP = 0.6; // in radii
const TOUCH_PT = 0.25; // a line end this close to another line, or past its end, still touches it
const JOIN_PT = 0.05; // ends this close are the same point
const SMOOTH_COS = -Math.cos((20 * Math.PI) / 180); // a turn under 20 degrees at a joint of two similar-sized lines is not a corner
const SMOOTH_RATIO = 3; // ... but where a long line meets a short chord (the start of an arc), it is worth a snap
const MAX_MIDS = 8;
const MAX_PAIRS = 64;
const SPACING_RATIO = 0.4; // walls of one pipe are closer than this fraction of their length
const ALIGN_REL = 0.03; // ... and either end together (to within this fraction of the length) or both joined to other lines
const BAND_LO = 0.25, BAND_HI = 0.75; // a midline is offered only when the cursor is nearer to it than to either wall
const INSIDE_LO = 0.02, INSIDE_HI = 0.98; // a line this far across the strip between two walls lies between them
const CLEAR_FRACTION = 0.8; // no line of any length within this fraction of half the spacing of a midline
const MAX_CLEAR_CELLS = 2500;
const MAX_SCAN = 4000; // line segments looked at per query; nearest cells first
const DENSE_SCAN = 1000; // past this many, segments shorter than DENSE_SKIP radii (under a pixel) are skipped
const DENSE_SKIP = 0.1;

const penalty = (len, R) => (len >= SHORT_FULL * R ? 0 : SHORT_PENALTY * (1 - len / (SHORT_FULL * R)));

/**
 * @param {import('./grid.js').SnapIndex} index
 * @returns {(x: number, y: number, R: number) => ({ x: number, y: number, kind: 'end'|'cross'|'mid'|'line' } | null)}
 */
export function createQuery(index) {
  const { seg, len, n, cs, ox, oy, cols, rows, cellStart, items } = index;
  const stamp = new Int32Array(n);
  let tick = 0;

  // Pool of long-enough segments near the cursor.
  const pId = new Int32Array(POOL);
  const pD = new Float64Array(POOL);
  const pScore = new Float64Array(POOL);
  const pUx = new Float64Array(POOL), pUy = new Float64Array(POOL);
  const pCentre = new Uint8Array(POOL);
  let pCount = 0, pWorst = 0;

  // Best ends, up to four.
  const eId = new Int32Array(4), eWhich = new Uint8Array(4);
  const eScore = new Float64Array(4);
  let eCount = 0;

  // Midlines found this query.
  const mX = new Float64Array(MAX_MIDS), mY = new Float64Array(MAX_MIDS);
  const mUx = new Float64Array(MAX_MIDS), mUy = new Float64Array(MAX_MIDS);
  const mLo = new Float64Array(MAX_MIDS), mHi = new Float64Array(MAX_MIDS), mS = new Float64Array(MAX_MIDS);
  const mPen = new Float64Array(MAX_MIDS);
  let mCount = 0;

  // Centrelines found this query: lines a and b have line c between them.
  const kA = new Int32Array(MAX_PAIRS), kB = new Int32Array(MAX_PAIRS), kC = new Int32Array(MAX_PAIRS);
  const kCount = new Uint8Array(POOL);
  let nCentred = 0;

  // Parallel pairs found this query.
  const qA = new Int32Array(MAX_PAIRS), qB = new Int32Array(MAX_PAIRS);
  const qT = new Float64Array(MAX_PAIRS), qO = new Float64Array(MAX_PAIRS);
  const qLo = new Float64Array(MAX_PAIRS), qHi = new Float64Array(MAX_PAIRS), qBand = new Uint8Array(MAX_PAIRS);

  let bestScore = Infinity, bestX = 0, bestY = 0, bestKind = '';
  const bestLine = new Float64Array(4);
  let bestHasLine = false;
  /** `line` is [x1, y1, x2, y2] of the line or midline the hit lies on, for 'line' and 'mid' hits. */
  const offer = (score, x, y, kind, x1, y1, x2, y2) => {
    if (score < bestScore) {
      bestScore = score; bestX = x; bestY = y; bestKind = kind;
      bestHasLine = x1 !== undefined;
      if (bestHasLine) {
        bestLine[0] = x1; bestLine[1] = y1; bestLine[2] = x2; bestLine[3] = y2;
      }
    }
  };

  /**
   * What else meets the end `which` of segment i: 0 = nothing (a free end), 1 = a corner (two or more lines end
   * here, or two of different size, or turning by 20 degrees or more), -1 = a smooth joint of two similar lines
   * (the inside of a flattened curve), which is not worth a snap.
   */
  function jointKind(i, which) {
    const ex = seg[4 * i + 2 * which], ey = seg[4 * i + 2 * which + 1];
    const ox2 = seg[4 * i + 2 * (1 - which)], oy2 = seg[4 * i + 2 * (1 - which) + 1];
    const cx = Math.min(cols - 1, Math.max(0, Math.floor((ex - ox) / cs)));
    const cy = Math.min(rows - 1, Math.max(0, Math.floor((ey - oy) / cs)));
    const c = cy * cols + cx;
    let others = 0, nx = 0, ny = 0;
    for (let k = cellStart[c]; k < cellStart[c + 1]; k++) {
      const j = items[k];
      if (j === i) continue;
      for (let w = 0; w < 2; w++) {
        if (Math.abs(seg[4 * j + 2 * w] - ex) <= JOIN_PT && Math.abs(seg[4 * j + 2 * w + 1] - ey) <= JOIN_PT) {
          others += 1;
          nx = seg[4 * j + 2 * (1 - w)] - ex;
          ny = seg[4 * j + 2 * (1 - w) + 1] - ey;
        }
      }
    }
    if (others === 0) return 0;
    if (others > 1) return 1;
    const ax = ox2 - ex, ay = oy2 - ey;
    const la = Math.hypot(ax, ay), lb = Math.hypot(nx, ny);
    if (la < 1e-9 || lb < 1e-9) return 1;
    const similar = Math.max(la, lb) <= SMOOTH_RATIO * Math.min(la, lb);
    return similar && (ax * nx + ay * ny) / (la * lb) < SMOOTH_COS ? -1 : 1;
  }

  // State of the query in progress, shared with the cell scan.
  let R2 = 0, G2 = 0, poolMin = 0, lineBest = Infinity, lineBestI = -1, lineBestX = 0, lineBestY = 0, eWorst = 0;
  let qx0 = 0, qy0 = 0, qR = 0;

  /** Looks at every segment of a cell; returns how many it held. */
  function scanCell(cell, scannedSoFar) {
    const x = qx0, y = qy0, R = qR;
    const skipBelow = scannedSoFar > DENSE_SCAN ? DENSE_SKIP * R : 0;
    const from = cellStart[cell], to = cellStart[cell + 1];
    for (let k = from; k < to; k++) {
      const i = items[k];
      if (stamp[i] === tick) continue;
      stamp[i] = tick;
      const l = len[i];
      if (l < skipBelow) continue;
      const ax = seg[4 * i], ay = seg[4 * i + 1], bx = seg[4 * i + 2], by = seg[4 * i + 3];
      const dx = bx - ax, dy = by - ay;
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (l * l)));
      const px = ax + t * dx - x, py = ay + t * dy - y;
      const d2 = px * px + py * py;
      if (d2 > G2) continue;
      const pen = penalty(l, R);
      const d = Math.sqrt(d2);
      if (d2 <= R2) {
        const s = d / R * F_LINE + LINE_BASE + pen;
        if (s < lineBest) {
          lineBest = s; lineBestI = i; lineBestX = x + px; lineBestY = y + py;
        }
      }
      // Ends within the radius.
      for (let w = 0; w < 2; w++) {
        const qx = (w ? bx : ax) - x, qy = (w ? by : ay) - y;
        const q2 = qx * qx + qy * qy;
        if (q2 > R2) continue;
        const s = Math.sqrt(q2) / R + pen; // refined once the kind of end is known
        if (eCount < 4) {
          eId[eCount] = i; eWhich[eCount] = w; eScore[eCount] = s;
          eCount += 1;
          if (eCount === 4) {
            eWorst = 0;
            for (let e = 1; e < 4; e++) if (eScore[e] > eScore[eWorst]) eWorst = e;
          }
        } else if (s < eScore[eWorst]) {
          eId[eWorst] = i; eWhich[eWorst] = w; eScore[eWorst] = s;
          eWorst = 0;
          for (let e = 1; e < 4; e++) if (eScore[e] > eScore[eWorst]) eWorst = e;
        }
      }
      // Pool for mid and cross tests.
      if (l >= poolMin) {
        const s = d / R + pen;
        if (pCount < POOL) {
          pId[pCount] = i; pD[pCount] = d; pScore[pCount] = s;
          pCount += 1;
          if (pCount === POOL) {
            pWorst = 0;
            for (let e = 1; e < POOL; e++) if (pScore[e] > pScore[pWorst]) pWorst = e;
          }
        } else if (s < pScore[pWorst]) {
          pId[pWorst] = i; pD[pWorst] = d; pScore[pWorst] = s;
          pWorst = 0;
          for (let e = 1; e < POOL; e++) if (pScore[e] > pScore[pWorst]) pWorst = e;
        }
      }
    }
    return to - from;
  }

  /** True when no segment other than `skipA` and `skipB` comes within `r` of the point: nothing lies between the walls there. */
  function stripIsClear(mx, my, r, skipA, skipB) {
    const c0 = Math.max(0, Math.floor((mx - r - ox) / cs)), c1 = Math.min(cols - 1, Math.floor((mx + r - ox) / cs));
    const r0 = Math.max(0, Math.floor((my - r - oy) / cs)), r1 = Math.min(rows - 1, Math.floor((my + r - oy) / cs));
    if ((c1 - c0 + 1) * (r1 - r0 + 1) > MAX_CLEAR_CELLS) return false;
    const r2 = r * r;
    for (let rr = r0; rr <= r1; rr++) {
      for (let cc = c0; cc <= c1; cc++) {
        const cell = rr * cols + cc;
        for (let k = cellStart[cell], end = cellStart[cell + 1]; k < end; k++) {
          const i = items[k];
          if (i === skipA || i === skipB) continue;
          const ax = seg[4 * i], ay = seg[4 * i + 1], dx = seg[4 * i + 2] - ax, dy = seg[4 * i + 3] - ay;
          const t = Math.max(0, Math.min(1, ((mx - ax) * dx + (my - ay) * dy) / (len[i] * len[i])));
          const px = ax + t * dx - mx, py = ay + t * dy - my;
          if (px * px + py * py < r2) return false;
        }
      }
    }
    return true;
  }

  return function query(x, y, R) {
    if (!(R > 0) || n === 0) return null;
    tick += 1;
    if (tick === 0x7fffffff) {
      stamp.fill(0);
      tick = 1;
    }
    const G = GATHER * R;
    const c0 = Math.max(0, Math.floor((x - G - ox) / cs)), c1 = Math.min(cols - 1, Math.floor((x + G - ox) / cs));
    const r0 = Math.max(0, Math.floor((y - G - oy) / cs)), r1 = Math.min(rows - 1, Math.floor((y + G - oy) / cs));
    pCount = 0; eCount = 0; mCount = 0;
    bestScore = Infinity; bestKind = '';
    R2 = R * R; G2 = G * G; poolMin = MIN_POOL_LEN * R;
    lineBest = Infinity; lineBestI = -1; eWorst = 0;
    qx0 = x; qy0 = y; qR = R;

    // Cells in rings around the cursor, nearest first, until the budget is used.
    const cc = Math.floor((x - ox) / cs), rr = Math.floor((y - oy) / cs);
    const kMax = Math.max(c1 - cc, cc - c0, r1 - rr, rr - r0);
    let scanned = 0;
    for (let k = 0; k <= kMax && scanned < MAX_SCAN; k++) {
      const ra = Math.max(r0, rr - k), rb = Math.min(r1, rr + k);
      for (let r = ra; r <= rb; r++) {
        if (r === rr - k || r === rr + k) {
          for (let c = Math.max(c0, cc - k), ce = Math.min(c1, cc + k); c <= ce; c++) scanned += scanCell(r * cols + c, scanned);
        } else {
          if (cc - k >= c0 && cc - k <= c1) scanned += scanCell(r * cols + cc - k, scanned);
          if (k > 0 && cc + k >= c0 && cc + k <= c1) scanned += scanCell(r * cols + cc + k, scanned);
        }
      }
    }

    // Unit directions of the pool.
    for (let a = 0; a < pCount; a++) {
      const i = pId[a];
      pUx[a] = (seg[4 * i + 2] - seg[4 * i]) / len[i];
      pUy[a] = (seg[4 * i + 3] - seg[4 * i + 1]) / len[i];
      pCentre[a] = 0;
    }

    // Midlines between pairs of near-parallel lines that look like the two walls of one pipe. A line lying exactly
    // between the pair is a drawn centreline: it is flagged, and the pair gets no midline. Any other line in the strip
    // also cancels the pair. First find the pairs, then emit the midlines.
    let nPairs = 0;
    nCentred = 0;
    kCount.fill(0, 0, pCount);
    for (let a = 0; a < pCount; a++) {
      const ia = pId[a];
      const ax = seg[4 * ia], ay = seg[4 * ia + 1];
      const ux = pUx[a], uy = pUy[a], nx = -uy, ny = ux;
      const tCur = (x - ax) * ux + (y - ay) * uy;
      const oCur = (x - ax) * nx + (y - ay) * ny;
      for (let b = a + 1; b < pCount; b++) {
        const ib = pId[b];
        if (Math.abs(ux * pUy[b] - uy * pUx[b]) > SIN_PARALLEL) continue;
        // B's ends in A's frame: position along A and offset across A.
        const e0x = seg[4 * ib] - ax, e0y = seg[4 * ib + 1] - ay;
        const e1x = seg[4 * ib + 2] - ax, e1y = seg[4 * ib + 3] - ay;
        let tb0 = e0x * ux + e0y * uy, tb1 = e1x * ux + e1y * uy;
        let ob0 = e0x * nx + e0y * ny, ob1 = e1x * nx + e1y * ny;
        if (tb0 > tb1) {
          [tb0, tb1] = [tb1, tb0];
          [ob0, ob1] = [ob1, ob0];
        }
        const lo = Math.max(0, tb0), hi = Math.min(len[ia], tb1);
        if (hi - lo < MID_OVERLAP * R) continue;
        const t = Math.max(lo, Math.min(hi, tCur));
        const o = tb1 > tb0 ? ob0 + ((ob1 - ob0) * (t - tb0)) / (tb1 - tb0) : (ob0 + ob1) / 2;
        const s = Math.abs(o);
        if (s < MID_MIN * R || s > MID_MAX * R) continue;
        // One pipe: close together for their length, ends lined up or both ends joined to other lines.
        const shorter = Math.min(len[ia], len[ib]);
        if (s > SPACING_RATIO * shorter) continue;
        const tol = TOUCH_PT + ALIGN_REL * shorter;
        const aligned = Math.abs(tb0) <= tol && Math.abs(tb1 - len[ia]) <= tol;
        if (!aligned && !(jointKind(ia, 0) && jointKind(ia, 1) && jointKind(ib, 0) && jointKind(ib, 1))) continue;
        let centred = false, between = false;
        for (let c = 0; c < pCount; c++) {
          if (c === a || c === b) continue;
          const ic = pId[c];
          const parallel = Math.abs(ux * pUy[c] - uy * pUx[c]) <= SIN_PARALLEL;
          if (!parallel && pD[c] > R) continue;
          const f0x = seg[4 * ic] - ax, f0y = seg[4 * ic + 1] - ay;
          const f1x = seg[4 * ic + 2] - ax, f1y = seg[4 * ic + 3] - ay;
          let tc0 = f0x * ux + f0y * uy, tc1 = f1x * ux + f1y * uy;
          let oc0 = f0x * nx + f0y * ny, oc1 = f1x * nx + f1y * ny;
          if (tc0 > tc1) {
            [tc0, tc1] = [tc1, tc0];
            [oc0, oc1] = [oc1, oc0];
          }
          // The point of C nearest to the cursor, which may lie a little beyond the walls' overlap.
          let tt;
          if (parallel) tt = Math.max(tc0, Math.min(tc1, t));
          else {
            // Nearest point to the cursor along C, in A's frame.
            const dtc = tc1 - tc0;
            const w = dtc > 1e-9 ? Math.max(0, Math.min(1, ((tCur - tc0) * dtc + (oCur - oc0) * (oc1 - oc0)) / (dtc * dtc + (oc1 - oc0) * (oc1 - oc0)))) : 0;
            tt = tc0 + w * dtc;
          }
          if (tt < lo - s - TOUCH_PT || tt > hi + s + TOUCH_PT) continue;
          const oc = tc1 > tc0 ? oc0 + ((oc1 - oc0) * (tt - tc0)) / (tc1 - tc0) : (oc0 + oc1) / 2;
          const ot = tb1 > tb0 ? ob0 + ((ob1 - ob0) * (tt - tb0)) / (tb1 - tb0) : (ob0 + ob1) / 2;
          if (parallel && Math.abs(oc - ot / 2) <= 0.12 * s + 0.1) {
            pCentre[c] = 1;
            centred = true;
            if (nCentred < MAX_PAIRS) {
              kA[nCentred] = a; kB[nCentred] = b; kC[nCentred] = c;
              nCentred += 1;
            }
            if (kCount[c] < 255) kCount[c] += 1;
          } else if (pD[c] <= R && tt >= lo - TOUCH_PT && tt <= hi + TOUCH_PT) {
            const f = oc / ot;
            if (f > INSIDE_LO && f < INSIDE_HI) between = true;
          }
        }
        if (centred || between || nPairs >= MAX_PAIRS) continue;
        qA[nPairs] = a; qB[nPairs] = b; qT[nPairs] = t; qO[nPairs] = o; qLo[nPairs] = lo - t; qHi[nPairs] = hi - t;
        const f = oCur / o;
        qBand[nPairs] = f > BAND_LO && f < BAND_HI ? 1 : 0;
        nPairs += 1;
      }
    }
    // Several equally spaced lines (a pipe along a grid line inside a wall) make every inner line the centre of some
    // pair. The line that is centre of the most pairs is the axis; a wall of a pair around it is not.
    for (let k = 0; k < nCentred; k++) {
      for (const wall of [kA[k], kB[k]]) {
        if (pCentre[wall] && kCount[wall] <= kCount[kC[k]]) pCentre[wall] = 0;
      }
    }
    for (let k = 0; k < nPairs && mCount < MAX_MIDS; k++) {
      const a = qA[k], b = qB[k];
      if (pCentre[a] || pCentre[b]) continue;
      const ia = pId[a];
      const ux = pUx[a], uy = pUy[a];
      const mx = seg[4 * ia] + ux * qT[k] - uy * (qO[k] / 2), my = seg[4 * ia + 1] + uy * qT[k] + ux * (qO[k] / 2);
      const d = Math.hypot(mx - x, my - y);
      const m = mCount++;
      mX[m] = mx; mY[m] = my; mUx[m] = ux; mUy[m] = uy;
      mLo[m] = qLo[k]; mHi[m] = qHi[k]; mS[m] = Math.abs(qO[k]);
      mPen[m] = penalty(Math.min(len[ia], len[pId[b]]), R);
      // The midline itself is offered only when nothing at all (a short mark, text) lies between the walls there; the
      // crossing of two midlines (a bend) does not need that, since the walls of the other pipe come in at a bend.
      const score = d / R * F_MID + LINE_BASE + mPen[m];
      if (d <= R && qBand[k] && score < bestScore && stripIsClear(mx, my, CLEAR_FRACTION * Math.abs(qO[k]) / 2, ia, pId[b])) {
        offer(score, mx, my, 'mid', mx + ux * mLo[m], my + uy * mLo[m], mx + ux * mHi[m], my + uy * mHi[m]);
      }
    }

    // Crossings and tees between pairs of non-parallel lines.
    for (let a = 0; a < pCount; a++) {
      const ia = pId[a];
      const ax = seg[4 * ia], ay = seg[4 * ia + 1];
      const adx = seg[4 * ia + 2] - ax, ady = seg[4 * ia + 3] - ay;
      const ea = TOUCH_PT / len[ia];
      for (let b = a + 1; b < pCount; b++) {
        const ib = pId[b];
        const bx = seg[4 * ib], by = seg[4 * ib + 1];
        const bdx = seg[4 * ib + 2] - bx, bdy = seg[4 * ib + 3] - by;
        const denom = adx * bdy - ady * bdx;
        if (Math.abs(denom) <= SIN_PARALLEL * len[ia] * len[ib]) continue;
        const wx = bx - ax, wy = by - ay;
        const ta = (wx * bdy - wy * bdx) / denom;
        const tb = (wx * ady - wy * adx) / denom;
        const eb = TOUCH_PT / len[ib];
        if (ta < -ea || ta > 1 + ea || tb < -eb || tb > 1 + eb) continue;
        // Two ends meeting is a corner, which is offered as an 'end'. A tee or a crossing is a 'cross'.
        const atEndA = ta * len[ia] <= TOUCH_PT || (1 - ta) * len[ia] <= TOUCH_PT;
        const atEndB = tb * len[ib] <= TOUCH_PT || (1 - tb) * len[ib] <= TOUCH_PT;
        if (atEndA && atEndB) continue;
        const px = ax + ta * adx, py = ay + ta * ady;
        const d = Math.hypot(px - x, py - y);
        if (d > R) continue;
        const f = pCentre[a] || pCentre[b] ? F_CENTRE_POINT : F_CROSS;
        offer(d / R * f + penalty(Math.min(len[ia], len[ib]), R), px, py, 'cross');
      }
    }

    // Two midlines crossing: the corner of a double-line pipe.
    for (let a = 0; a < mCount; a++) {
      for (let b = a + 1; b < mCount; b++) {
        const den = mUx[a] * mUy[b] - mUy[a] * mUx[b];
        if (Math.abs(den) <= SIN_PARALLEL) continue;
        const wx = mX[b] - mX[a], wy = mY[b] - mY[a];
        const ta = (wx * mUy[b] - wy * mUx[b]) / den;
        const tb = (wx * mUy[a] - wy * mUx[a]) / den;
        if (ta < mLo[a] - mS[a] - TOUCH_PT || ta > mHi[a] + mS[a] + TOUCH_PT) continue;
        if (tb < mLo[b] - mS[b] - TOUCH_PT || tb > mHi[b] + mS[b] + TOUCH_PT) continue;
        const px = mX[a] + ta * mUx[a], py = mY[a] + ta * mUy[a];
        const d = Math.hypot(px - x, py - y);
        if (d <= R) offer(d / R * F_MIDCROSS + Math.max(mPen[a], mPen[b]), px, py, 'cross');
      }
    }

    // Lines: the nearest point on the best line, and on each pool line with its centreline bonus.
    if (lineBestI >= 0) offer(lineBest, lineBestX, lineBestY, 'line', seg[4 * lineBestI], seg[4 * lineBestI + 1], seg[4 * lineBestI + 2], seg[4 * lineBestI + 3]);
    for (let a = 0; a < pCount; a++) {
      if (!pCentre[a] || pD[a] > R) continue;
      const i = pId[a];
      const ax = seg[4 * i], ay = seg[4 * i + 1];
      const t = Math.max(0, Math.min(len[i], (x - ax) * pUx[a] + (y - ay) * pUy[a]));
      offer(pD[a] / R * F_CENTRE_LINE + LINE_BASE + penalty(len[i], R), ax + pUx[a] * t, ay + pUy[a] * t, 'line', ax, ay, seg[4 * i + 2], seg[4 * i + 3]);
    }

    // Ends: corners and free ends, unless they are just a smooth joint of two lines.
    for (let e = 0; e < eCount; e++) {
      const i = eId[e], w = eWhich[e];
      let centre = false;
      for (let a = 0; a < pCount; a++) {
        if (pId[a] === i) {
          centre = pCentre[a] === 1;
          break;
        }
      }
      const joint = jointKind(i, w);
      if (joint < 0) continue;
      const factor = joint ? (centre ? F_CENTRE_JOINT : F_JOINT) : centre ? F_CENTRE_POINT : F_END;
      // eScore holds distance / R + penalty; the factor applies to the distance only.
      const pen = penalty(len[i], R);
      const ex = seg[4 * i + 2 * w], ey = seg[4 * i + 2 * w + 1];
      // A corner that is also a tee on another line is called an end, not a crossing.
      if (joint && bestKind === 'cross' && Math.abs(ex - bestX) <= JOIN_PT && Math.abs(ey - bestY) <= JOIN_PT) bestKind = 'end';
      offer((eScore[e] - pen) * factor + pen, ex, ey, 'end');
    }

    if (!bestKind) return null;
    const hit = { x: bestX, y: bestY, kind: bestKind };
    if (bestHasLine) hit.line = { x1: bestLine[0], y1: bestLine[1], x2: bestLine[2], y2: bestLine[3] };
    return hit;
  };
}
