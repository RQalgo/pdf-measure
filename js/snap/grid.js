// Uniform grid over line segments, stored in typed arrays so it can be built in a worker and handed
// to the main thread without copying.
//
// Every segment is listed in each grid cell it touches (found by walking the segment through the grid),
// so a query only looks at the cells around the cursor.

/**
 * @typedef {Object} SnapIndex
 * @property {Float32Array} seg x1, y1, x2, y2 per segment, page space
 * @property {Float32Array} len length of each segment
 * @property {number} n segment count
 * @property {number} cs cell size in points
 * @property {number} ox left edge of the grid
 * @property {number} oy top edge of the grid
 * @property {number} cols
 * @property {number} rows
 * @property {Int32Array} cellStart items of cell c are items[cellStart[c] .. cellStart[c + 1])
 * @property {Int32Array} items segment numbers
 */

const MARGIN_PT = 4;
const MIN_CELL_PT = 3;
const MAX_CELL_PT = 64;
const MAX_CELLS = 4_000_000;

/**
 * @param {Float32Array} seg
 * @param {number} width page width in points
 * @param {number} height page height in points
 * @returns {SnapIndex}
 */
export function buildIndex(seg, width, height) {
  const n = seg.length / 4;
  const ox = -MARGIN_PT, oy = -MARGIN_PT;
  const w = width + 2 * MARGIN_PT, h = height + 2 * MARGIN_PT;
  let cs = Math.sqrt((w * h) / Math.max(1, n / 2));
  cs = Math.min(MAX_CELL_PT, Math.max(MIN_CELL_PT, cs, Math.sqrt((w * h) / MAX_CELLS)));
  const cols = Math.max(1, Math.ceil(w / cs)), rows = Math.max(1, Math.ceil(h / cs));
  const len = new Float32Array(n);
  for (let i = 0; i < n; i++) len[i] = Math.hypot(seg[4 * i + 2] - seg[4 * i], seg[4 * i + 3] - seg[4 * i + 1]);

  const cellStart = new Int32Array(cols * rows + 1);
  let items = null;
  let fill = null;
  const inv = 1 / cs;

  // Visits every cell the segment passes through. `counting` fills cellStart[c + 1], otherwise items.
  function walk(i, counting) {
    let px = (seg[4 * i] - ox) * inv, py = (seg[4 * i + 1] - oy) * inv;
    let qx = (seg[4 * i + 2] - ox) * inv, qy = (seg[4 * i + 3] - oy) * inv;
    // Clip to the grid (Liang-Barsky) so far-away ends cost nothing.
    const dx0 = qx - px, dy0 = qy - py;
    let t0 = 0, t1 = 1;
    const clip = (p, q) => {
      if (p === 0) return q >= 0;
      const r = q / p;
      if (p < 0) {
        if (r > t1) return false;
        if (r > t0) t0 = r;
      } else {
        if (r < t0) return false;
        if (r < t1) t1 = r;
      }
      return true;
    };
    if (!(clip(-dx0, px) && clip(dx0, cols - px) && clip(-dy0, py) && clip(dy0, rows - py))) return;
    const ax = px + dx0 * t0, ay = py + dy0 * t0;
    const bx = px + dx0 * t1, by = py + dy0 * t1;
    px = ax; py = ay; qx = bx; qy = by;
    let cx = Math.min(cols - 1, Math.max(0, Math.floor(px))), cy = Math.min(rows - 1, Math.max(0, Math.floor(py)));
    const ex = Math.min(cols - 1, Math.max(0, Math.floor(qx))), ey = Math.min(rows - 1, Math.max(0, Math.floor(qy)));
    const dx = qx - px, dy = qy - py;
    const stepX = dx > 0 ? 1 : -1, stepY = dy > 0 ? 1 : -1;
    const dtx = dx !== 0 ? 1 / Math.abs(dx) : Infinity, dty = dy !== 0 ? 1 / Math.abs(dy) : Infinity;
    let tx = dx > 0 ? (cx + 1 - px) * dtx : dx < 0 ? (px - cx) * dtx : Infinity;
    let ty = dy > 0 ? (cy + 1 - py) * dty : dy < 0 ? (py - cy) * dty : Infinity;
    for (let guard = cols + rows + 4; guard > 0; guard--) {
      const cell = cy * cols + cx;
      if (counting) cellStart[cell + 1] += 1;
      else items[fill[cell]++] = i;
      if (cx === ex && cy === ey) break;
      if (tx < ty) {
        cx += stepX;
        tx += dtx;
      } else {
        cy += stepY;
        ty += dty;
      }
      if (cx < 0 || cy < 0 || cx >= cols || cy >= rows) break;
    }
  }

  for (let i = 0; i < n; i++) walk(i, true);
  for (let c = 0; c < cols * rows; c++) cellStart[c + 1] += cellStart[c];
  items = new Int32Array(cellStart[cols * rows]);
  fill = cellStart.slice(0, cols * rows);
  for (let i = 0; i < n; i++) walk(i, false);
  return { seg, len, n, cs, ox, oy, cols, rows, cellStart, items };
}
