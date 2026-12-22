// Made-up pages for the pipe size tests: lines with a width and a colour, and labels, as they are read from a PDF.
import { createEvidence } from '../../js/core/pipe-sizes.js';

export const PIPE = 0x0033bb;
export const INK = 0;

export const line = (x1, y1, x2, y2, width, colour = PIPE) => [x1, y1, x2, y2, width, colour];

/** A label 8 points high and reading along +x, its middle at (x, y). */
export const label = (dn, x, y) => ({ dn, text: `DN ${dn}`, x, y, ux: 1, uy: 0, half: 15, h: 8, up: 4, down: 4 });

export const evidence = (lines, labels = []) => createEvidence({ labels, lines: new Float32Array(lines.flat()) });

/** A route for guessSizes: straight stretches between the given points. */
export const stretched = (id, points, user = []) => ({
  id, stretches: points.slice(1).map((b, i) => ({ a: { x: points[i][0], y: points[i][1] }, b: { x: b[0], y: b[1] }, ...(user[i] ? { user: user[i] } : {}) })),
});
