// Worker that builds the snap grid. Receives { id, segments, width, height } with the buffer transferred,
// answers { id, index } with every array of the index transferred back.
import { buildIndex } from './grid.js';

self.onmessage = (ev) => {
  const { id, segments, width, height } = ev.data;
  try {
    const index = buildIndex(segments, width, height);
    self.postMessage({ id, index }, [index.seg.buffer, index.len.buffer, index.cellStart.buffer, index.items.buffer]);
  } catch (err) {
    self.postMessage({ id, error: String((err && err.message) || err) });
  }
};
