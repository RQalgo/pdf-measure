// Auto-trace worker. It keeps the lines of one page, so a second click on the page answers at once.
//   in:  { type: 'page', key, width, height, lines }        lines as pdf/lines.js gives them with their looks, or null when there are none
//        { type: 'trace', id, at, bold, radius, mmPerPt }
//        { type: 'tile', request, image }                    the answer to a request for a part of the picture (null: could not be drawn)
//   out: { type: 'tile', request, x, y, size, scale }, { type: 'done', id, result } or { type: 'failed', id, message }

import { placesOf } from './places.js';
import { traceLines } from './trace-lines.js';
import { tracePicture } from './trace-picture.js';

const AROUND_PT = 60; // a drawing has lines this near to any of its pipes; a scan may have a few in its margin

let page = null;
let nextRequest = 1;
const waiting = new Map();

const tile = (x, y, size, scale) => new Promise((resolve, reject) => {
  const request = nextRequest++;
  waiting.set(request, (image) => (image ? resolve(image) : reject(new Error('A part of the page could not be drawn'))));
  self.postMessage({ type: 'tile', request, x, y, size, scale });
});

/** Follows the lines of the drawing. Where there are none, as on a scan, it reads the picture. */
async function trace({ at, bold, radius, mmPerPt }) {
  if (page.seg.length) page.places ??= placesOf(page);
  if (hasLines(page, at)) return traceLines(page, at, { bold, radius, mmPerPt });
  return tracePicture(page, at, { bold, radius, tile });
}

function hasLines({ seg }, { x, y }) {
  for (let i = 0; i < seg.length; i += 4) {
    if (Math.max(seg[i], seg[i + 2]) > x - AROUND_PT && Math.min(seg[i], seg[i + 2]) < x + AROUND_PT
      && Math.max(seg[i + 1], seg[i + 3]) > y - AROUND_PT && Math.min(seg[i + 1], seg[i + 3]) < y + AROUND_PT) return true;
  }
  return false;
}

self.onmessage = async ({ data }) => {
  if (data.type === 'tile') {
    waiting.get(data.request)?.(data.image);
    waiting.delete(data.request);
  } else if (data.type === 'page') {
    const none = { seg: new Float32Array(0), style: new Uint16Array(0), shape: new Int32Array(0), styles: [] };
    page = { ...(data.lines ?? none), width: data.width, height: data.height };
    page.places = data.lines ? undefined : [];
  } else if (data.type === 'trace') {
    try {
      self.postMessage({ type: 'done', id: data.id, result: await trace(data) });
    } catch (err) {
      self.postMessage({ type: 'failed', id: data.id, message: String((err && err.message) || err) });
    }
  }
};
