// Worker for line clean-up: receives { id, segments }, answers { id, segments } with the buffer transferred back.
import { cleanSegments } from './lines-clean.js';

self.onmessage = (ev) => {
  const { id, segments } = ev.data;
  try {
    const out = cleanSegments(segments);
    self.postMessage({ id, segments: out }, [out.buffer]);
  } catch (err) {
    self.postMessage({ id, error: String((err && err.message) || err) });
  }
};
