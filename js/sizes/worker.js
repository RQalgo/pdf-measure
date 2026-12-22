// Indexes the lines of a dense page for reading pipe sizes, so the window is not held up.

import { indexLines } from '../core/pipe-sizes.js';

self.onmessage = (ev) => {
  const index = indexLines(ev.data);
  self.postMessage(index, [index.leaders.buffer, index.lines.buffer, index.keys.buffer, index.starts.buffer, index.ids.buffer]);
};
