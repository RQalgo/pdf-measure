// Auto-trace on the page: reads the lines of the page that is shown (once, when first needed), hands them to a worker and asks it for
// routes. The worker holds one page; another page, or cancelling, starts a new one.

import { extractStyled } from '../pdf/lines.js';

const abortError = () => new DOMException('Auto-trace was cancelled', 'AbortError');

/**
 * @param {{ openLines: (docId: string, pageIndex: number, signal: AbortSignal) => Promise<{ page: any, optionalContent?: any, close: () => void }>,
 *           drawTile: (docId: string, pageIndex: number, area: { x: number, y: number, size: number, scale: number }) => Promise<ImageData> }} deps
 *   `openLines` opens a short-lived copy of the page to read its lines from; `drawTile` gives a square of the page as pixels
 */
export function createAutoTrace({ openLines, drawTile }) {
  /** @type {{ key: string, worker: Worker, controller: AbortController, ready: Promise<number>, jobs: Map<number, any> } | null} */
  let held = null;
  let nextId = 1;

  function release() {
    if (!held) return;
    const { worker, controller, jobs } = held;
    held = null;
    controller.abort();
    worker.terminate();
    for (const job of jobs.values()) job.reject(abortError());
  }

  /** The worker with this page's lines; `ready` gives the number of lines. */
  function hold({ docId, pageIndex, width, height }) {
    const key = `${docId}\u0000${pageIndex}`;
    if (held?.key === key) return held;
    release();
    const worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
    const controller = new AbortController();
    const mine = { key, worker, controller, jobs: new Map(), ready: null };
    held = mine;
    worker.onmessage = async ({ data }) => {
      if (data.type === 'tile') {
        const image = await drawTile(docId, pageIndex, data).catch(() => null);
        if (held !== mine) return;
        const answer = image && { data: image.data, width: image.width, height: image.height };
        worker.postMessage({ type: 'tile', request: data.request, image: answer }, answer ? [answer.data.buffer] : []);
        return;
      }
      const job = mine.jobs.get(data.id);
      mine.jobs.delete(data.id);
      if (data.type === 'done') job?.resolve(data.result);
      else job?.reject(new Error(data.message));
    };
    worker.onerror = (ev) => {
      for (const job of mine.jobs.values()) job.reject(new Error(ev.message || 'Auto-trace stopped'));
      if (held === mine) held = null;
      worker.terminate();
    };
    mine.ready = (async () => {
      const source = await openLines(docId, pageIndex, controller.signal);
      let lines;
      try {
        lines = await extractStyled(source.page, { signal: controller.signal, optionalContent: source.optionalContent });
      } finally {
        source.close();
      }
      const count = lines.style.length;
      worker.postMessage({ type: 'page', width, height, lines: count ? lines : null }, count ? [lines.seg.buffer, lines.style.buffer, lines.shape.buffer] : []);
      return count;
    })();
    mine.ready.catch(() => {
      if (held === mine) release(); // the next click reads the page again
    });
    return mine;
  }

  return {
    /** Starts reading the page, so that the click has less to wait for. */
    prepare(page) {
      hold(page);
    },

    /**
     * @param {{ docId: string, pageIndex: number, width: number, height: number }} page
     * @param {{ x: number, y: number }} at page point of the click
     * @param {{ method: 'touch'|'reach'|'picture', bold: boolean, radius: number, onRead?: () => void }} opts `onRead`: the lines are in, tracing begins
     * @returns {Promise<{ routes: { x: number, y: number }[][], doubts: { x: number, y: number }[], left: number, lines: number }>}
     *   `lines`: how many lines the page has. Rejects with an AbortError when cancelled
     */
    async trace(page, at, { method, bold, radius, onRead }) {
      const mine = hold(page);
      const lines = await mine.ready;
      if (held !== mine) throw abortError();
      onRead?.();
      const id = nextId++;
      const result = await new Promise((resolve, reject) => {
        mine.jobs.set(id, { resolve, reject });
        mine.worker.postMessage({ type: 'trace', id, method, at, bold, radius });
      });
      return { ...result, lines };
    },

    /** Stops what is running and forgets the page. */
    release,
  };
}
