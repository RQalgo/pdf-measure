// Auto-trace method 3: from a click to routes, on the picture of the page. Tiles are asked for one by one, first the one with the click and
// then only those the route leads into. Works without a browser as long as `tile` gives pixels.

import { colorAt, drawingOf, linesInPicture } from './picture.js';
import { traceLines } from './trace-lines.js';

/** Lines read from pixels are less exact than drawn ones. */
const EXACT = { onLine: 0.4, touch: 0.6, weightNear: 0.35, corner: 1.2 };
const CLICK_PT = 3; // a click may fall into the gap between two dashes
export const TILE = { scale: 4, size: 480, overlap: 3 }; // pixels per point; points

/**
 * @param {{ width: number, height: number, places: object[] }} page
 * @param {{ x: number, y: number }} at
 * @param {{ bold: boolean, radius: number, tile: (x: number, y: number, size: number, scale: number) => Promise<{ data: Uint8ClampedArray,
 *   width: number, height: number }>, onTile?: (done: number) => void }} opts `tile` gives the picture of a square of the page
 */
export async function tracePicture(page, at, { bold, radius, tile, onTile }) {
  const { scale, size, overlap } = TILE;
  const key = (cx, cy) => `${cx},${cy}`;
  const cellOf = (v) => Math.floor(v / size);
  const read = new Set();
  const pieces = [];
  const inks = new Map();
  const onInk = (x, y) => !!inks.get(key(cellOf(x), cellOf(y)))?.(x, y);
  let color = null;
  let wanted = [[cellOf(at.x), cellOf(at.y)]];
  let result = { routes: [], doubts: [], left: 0 };
  while (wanted.length) {
    for (const [cx, cy] of wanted) {
      const x = cx * size - overlap, y = cy * size - overlap;
      const image = await tile(x, y, size + 2 * overlap, scale);
      color ??= colorAt(image, (at.x - x) * scale, (at.y - y) * scale, Math.max(CLICK_PT, radius) * scale);
      if (!color) return result;
      read.add(key(cx, cy));
      const { lines, ink } = linesInPicture(image, { color, scale, x, y });
      for (const v of lines) pieces.push(v);
      inks.set(key(cx, cy), ink);
      onTile?.(read.size);
    }
    const drawing = drawingOf(pieces, color, page.width, page.height);
    drawing.places = page.places;
    result = traceLines(drawing, at, { method: 'reach', bold, radius, exact: EXACT, onInk });
    // Where the route comes near a part that has not been read, that part is read too.
    const next = new Map();
    const near = 24;
    const ask = (x, y) => {
      for (const dx of [-near, near]) for (const dy of [-near, near]) {
        const px = x + dx, py = y + dy;
        if (px < 0 || py < 0 || px >= page.width || py >= page.height) continue;
        const c = [cellOf(px), cellOf(py)];
        if (!read.has(key(...c))) next.set(key(...c), c);
      }
    };
    for (const route of result.routes) {
      route.forEach((p, i) => {
        ask(p.x, p.y);
        const q = route[i + 1];
        if (!q) return;
        const steps = Math.ceil(Math.hypot(q.x - p.x, q.y - p.y) / near);
        for (let k = 1; k < steps; k++) ask(p.x + ((q.x - p.x) * k) / steps, p.y + ((q.y - p.y) * k) / steps);
      });
    }
    wanted = [...next.values()];
  }
  return result;
}
