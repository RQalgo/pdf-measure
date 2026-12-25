// Auto-trace worker. It keeps the lines of one page, so a second click on the page answers at once.
//   in:  { type: 'page', key, width, height, lines }        lines as pdf/lines.js gives them with their looks, or null when there are none
//        { type: 'trace', id, method, at, bold, radius }     method 'touch', 'reach' or 'picture'
//        { type: 'tile', request, image }                    the answer to a request for a part of the picture (null: could not be drawn)
//   out: { type: 'tile', request, x, y, size, scale }, { type: 'done', id, result } or { type: 'failed', id, message }

import { placesOf } from './places.js';
import { traceLines } from './trace-lines.js';
import { tracePicture } from './trace-picture.js';

let page = null;
let nextRequest = 1;
const waiting = new Map();

const tile = (x, y, size, scale) => new Promise((resolve, reject) => {
  const request = nextRequest++;
  waiting.set(request, (image) => (image ? resolve(image) : reject(new Error('A part of the page could not be drawn'))));
  self.postMessage({ type: 'tile', request, x, y, size, scale });
});

async function trace({ method, at, bold, radius }) {
  if (page.seg.length) page.places ??= placesOf(page);
  if (method === 'picture') return tracePicture(page, at, { bold, radius, tile });
  return traceLines(page, at, { method, bold, radius });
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
