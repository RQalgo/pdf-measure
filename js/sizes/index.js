// The pipe sizes of the open files: keeps what was read from a page (drawn line widths and size labels), works out the
// sizes of its routes from that (core/size-rows.js), and reads pages that have not been read yet. Nothing here is saved.

import { createEmitter } from '../core/emitter.js';
import { createEvidence, indexLines } from '../core/pipe-sizes.js';
import { pageScaleOf } from '../core/scale-ops.js';
import { pageSizes } from '../core/size-rows.js';
import { createStyledLines, extract } from '../pdf/lines.js';
import { sizeLabels } from '../pdf/size-labels.js';

const CACHE_PAGES = 4;
/** Indexing more lines than this would hold up the window, so it is done in a worker. */
const WORKER_LINES = 50_000;

/** `indexLines`, off this thread for a dense page. */
function indexOf(lines) {
  if (lines.length / 6 < WORKER_LINES || typeof Worker === 'undefined') return Promise.resolve(indexLines(lines));
  const worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
  return new Promise((resolve, reject) => {
    worker.onmessage = (ev) => resolve(ev.data);
    worker.onerror = (ev) => reject(new Error(ev.message || 'Pipe size worker failed'));
    worker.postMessage(lines, [lines.buffer]);
  }).finally(() => worker.terminate());
}

/** What is known of a page that cannot be read: nothing, so only sizes set by the user show. */
const nothing = () => createEvidence({ labels: [], lines: new Float32Array(0) });

/** `work`, or null as soon as `signal` aborts: a PDF.js call on a copy of a page that has been closed may never settle. */
function unlessAborted(work, signal) {
  return new Promise((resolve, reject) => {
    const stop = () => resolve(null);
    if (signal.aborted) stop();
    else signal.addEventListener('abort', stop, { once: true });
    work.then(resolve, reject).finally(() => signal.removeEventListener('abort', stop));
  });
}

/** The evidence of an open page whose lines went into `styled`. */
async function evidenceOf(page, optionalContent, styled) {
  page.cleanup(); // lets go of the parsed drawing before the text is read: on a dense sheet it is large
  const [content, config] = await Promise.all([page.getTextContent({ includeMarkedContent: true }), optionalContent]);
  const isVisible = config && typeof config.isVisible === 'function' ? (props) => config.isVisible(props) : undefined;
  const labels = sizeLabels(content, page.getViewport({ scale: 1 }).transform, isVisible);
  // Without a label the lines say nothing about sizes, so they are not kept.
  return labels.length ? createEvidence({ labels, index: await indexOf(styled.finish()) }) : nothing();
}

/**
 * @param {{ open: (docId: string, pageIndex: number, signal: AbortSignal) => Promise<{ page: any, optionalContent?: any, close: () => void }> }} deps
 *   `open` gives a short-lived copy of a page to read (pdf/lines-reader.js)
 */
export function createSizes({ open }) {
  const emitter = createEmitter();
  /** What was read per page, least recently used first. */
  const evidence = new Map();
  /** The sizes last worked out per page, kept when the evidence is dropped. @type {Map<string, { signature: string, value: ReturnType<typeof pageSizes> }>} */
  const results = new Map();
  /** Reads under way along with snapping; `end` settles `under`. @type {Map<string, { under: Promise<void>, end: () => void }>} */
  const captures = new Map();
  /** One per document, to stop its reads when it is closed. @type {Map<string, AbortController>} */
  const controllers = new Map();
  let queue = Promise.resolve();

  const keyOf = (docId, pageIndex) => `${docId}\u0000${pageIndex}`;

  const signalOf = (docId) => {
    if (!controllers.has(docId)) controllers.set(docId, new AbortController());
    return controllers.get(docId).signal;
  };

  function keep(docId, pageIndex, read) {
    const key = keyOf(docId, pageIndex);
    evidence.delete(key);
    evidence.set(key, read);
    while (evidence.size > CACHE_PAGES) evidence.delete(evidence.keys().next().value);
    results.delete(key);
    emitter.emit('ready', { docId, pageIndex });
  }

  /**
   * The sizes of the routes of a page, by route id, or null while the page has not been read.
   * @param {string} docId @param {number} pageIndex @param {import('../core/model.js').PageData} page
   */
  function sizesFor(docId, pageIndex, page) {
    const key = keyOf(docId, pageIndex);
    const n = pageScaleOf(page)?.n ?? null;
    const signature = JSON.stringify([n, page.scales, page.routes.map((r) => [r.id, r.scaleId, r.points, r.bends, r.markers])]);
    const last = results.get(key);
    if (last?.signature === signature) return last.value;
    const read = evidence.get(key);
    if (!read) return null;
    const value = pageSizes(read, page, n);
    results.set(key, { signature, value });
    return value;
  }

  async function readPage(docId, pageIndex, signal) {
    if (signal.aborted || evidence.has(keyOf(docId, pageIndex))) return;
    let source = null;
    let read;
    const all = async () => {
      source = await open(docId, pageIndex, signal);
      const styled = createStyledLines();
      await extract(source.page, { signal, optionalContent: source.optionalContent, styled });
      return evidenceOf(source.page, source.optionalContent, styled);
    };
    try {
      read = await unlessAborted(all(), signal);
    } catch (err) {
      if (!signal.aborted) console.warn('Reading pipe sizes failed:', err);
      read = nothing();
    } finally {
      source?.close();
    }
    if (!signal.aborted) keep(docId, pageIndex, read);
  }

  return {
    sizesFor,

    /**
     * For a page that is being read for snapping: `styled` collects its lines, then `done` reads its text (the page must
     * stay open until that resolves), or `cancel` gives up. Call `cancel` as soon as that read is abandoned: PDF.js calls on
     * a closed page may never settle, and `ensure` waits for this.
     */
    capture(docId, pageIndex) {
      const key = keyOf(docId, pageIndex);
      const styled = createStyledLines();
      let finish;
      const under = new Promise((resolve) => { finish = resolve; });
      const end = () => {
        if (captures.get(key)?.end === end) captures.delete(key);
        finish();
      };
      captures.set(key, { under, end });
      return {
        styled,
        async done(page, optionalContent, signal) {
          try {
            const read = await unlessAborted(evidenceOf(page, optionalContent, styled), signal);
            if (!signal.aborted) keep(docId, pageIndex, read);
          } catch (err) {
            if (!signal.aborted) console.warn('Reading pipe sizes failed:', err);
          } finally {
            end();
          }
        },
        cancel: end,
      };
    },

    /**
     * Reads the pages that have not been read, one at a time, and gives the sizes of each. A page that cannot be read
     * gets no sizes of its own. Stops when the document is closed.
     * @param {string} docId @param {number[]} pageIndexes @param {Record<number, import('../core/model.js').PageData>} pages
     * @returns {Promise<Map<number, ReturnType<typeof pageSizes>>>} by page index
     */
    async ensure(docId, pageIndexes, pages) {
      const signal = signalOf(docId);
      const out = new Map();
      for (const i of pageIndexes) {
        if (signal.aborted) break;
        let value = sizesFor(docId, i, pages[i]);
        const capture = captures.get(keyOf(docId, i));
        if (!value && capture) {
          await unlessAborted(capture.under, signal);
          if (signal.aborted) break;
          value = sizesFor(docId, i, pages[i]);
        }
        if (!value) {
          queue = queue.then(() => readPage(docId, i, signal));
          await queue;
          if (signal.aborted) break;
          value = sizesFor(docId, i, pages[i]);
        }
        if (value) out.set(i, value);
      }
      return out;
    },

    /** Stops reading and forgets everything held for a document (call when it is closed). */
    release(docId) {
      controllers.get(docId)?.abort();
      controllers.delete(docId);
      const prefix = `${docId}\u0000`;
      for (const [key, capture] of captures) if (key.startsWith(prefix)) capture.end();
      for (const map of [evidence, results]) for (const key of [...map.keys()]) if (key.startsWith(prefix)) map.delete(key);
    },

    on: emitter.on,
  };
}
