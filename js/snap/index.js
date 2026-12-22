// Snapping: finds the best point on the page's drawing lines near the cursor.
// The shape is fixed in docs/ARCHITECTURE.md, "Snapping". Segments come from pdf/lines.js, the grid is built in a
// worker (grid.js), and queries run on the main thread in well under a millisecond (query.js).

import { createEmitter } from '../core/emitter.js';
import { extract as extractLines } from '../pdf/lines.js';
import { buildIndex } from './grid.js';
import { createQuery } from './query.js';
import { chooseSnap, ON_LINE, routeCornersNear, snapToRoutes } from './routes.js';

/**
 * @typedef {{ x: number, y: number, kind: 'end'|'cross'|'mid'|'line',
 *   line?: { x1: number, y1: number, x2: number, y2: number } }} SnapHit  `line` is the line (or midline) under a 'line' or 'mid' hit
 */

const CACHE_PAGES = 4;
const abortError = () => new DOMException('Snap index build was cancelled', 'AbortError');

/** Builds the index in a module worker, or on this thread where there are no workers (Node tests). */
function createBuilder() {
  let worker = null;
  let nextId = 1;
  /** @type {Map<number, { resolve: Function, reject: Function }>} */
  const jobs = new Map();

  /** Stops the worker and fails every job waiting on it with `error` (a cancellation unless said otherwise). */
  function stop(error = abortError()) {
    if (worker) worker.terminate();
    worker = null;
    const waiting = [...jobs.values()];
    jobs.clear();
    for (const job of waiting) job.reject(error);
  }

  function start() {
    worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
    worker.onmessage = (ev) => {
      const job = jobs.get(ev.data.id);
      if (!job) return;
      jobs.delete(ev.data.id);
      if (ev.data.error) job.reject(new Error(ev.data.error));
      else job.resolve(ev.data.index);
    };
    worker.onerror = (ev) => {
      stop(new Error(ev.message || 'Snap worker failed'));
    };
  }

  return {
    stop,
    build(segments, width, height, signal) {
      if (typeof Worker === 'undefined') return Promise.resolve(buildIndex(segments, width, height));
      if (!worker) start();
      return new Promise((resolve, reject) => {
        const id = nextId++;
        jobs.set(id, { resolve, reject });
        // A running build cannot be interrupted, so cancelling stops the worker; the next build starts a new one.
        if (signal) {
          signal.addEventListener('abort', () => {
            if (jobs.has(id)) stop();
          }, { once: true });
        }
        worker.postMessage({ id, segments, width, height }, [segments.buffer]);
      });
    },
  };
}

/**
 * @param {{ extract?: typeof extractLines }} [deps]
 */
export function createSnap({ extract = extractLines } = {}) {
  const emitter = createEmitter();
  const builder = createBuilder();
  /** Finished pages, least recently used first. @type {Map<string, { status: 'ready'|'none', query: Function|null, segments: Float32Array }>} */
  const cache = new Map();
  let enabled = true;
  let status = 'none';
  /** Gives the routes of the page that is shown, for snapping to them. @type {(() => { id: string, name: string, points: { x: number, y: number }[] }[])|null} */
  let routesOf = null;
  /** @type {{ key: string|null, status: string, query: Function|null, segments: Float32Array, done: Promise<void> }} */
  let current = null;
  let controller = null;

  const keyOf = (docId, pageIndex) => `${docId}\u0000${pageIndex}`;
  const empty = new Float32Array(0);

  function setStatus(next) {
    if (next === status) return;
    status = next;
    emitter.emit('status', status);
  }

  function stopLoading() {
    if (controller) controller.abort();
    controller = null;
  }

  function remember(key, entry) {
    cache.delete(key);
    cache.set(key, entry);
    while (cache.size > CACHE_PAGES) cache.delete(cache.keys().next().value);
  }

  /**
   * Reads the lines of a page and builds its index. With `open`, the lines come from a page of a short-lived document
   * that is closed right after (or at once when this is cancelled); without it, from the page given.
   */
  async function load(entry, key, page, { optionalContent, open, capture }, signal) {
    let taken = null; // what `capture` collects from the same pass, for the pipe sizes
    try {
      const source = open ? await open(signal) : { page, optionalContent, close() {} };
      if (signal.aborted) {
        source.close();
        return;
      }
      signal.addEventListener('abort', source.close, { once: true });
      let segments;
      let read = false;
      try {
        taken = capture?.() ?? null;
        // A read that is abandoned may never come back (the copy of the page is closed), so the capture ends right then.
        if (signal.aborted) taken?.cancel();
        else if (taken) signal.addEventListener('abort', taken.cancel, { once: true });
        segments = await extract(source.page, { signal, optionalContent: source.optionalContent, styled: taken?.styled });
        read = true;
      } finally {
        // The text is read while the index is built, so snapping does not wait for it; the copy of the page stays open until then.
        if (read && taken) taken.done(source.page, source.optionalContent, signal).finally(source.close);
        else {
          taken?.cancel();
          source.close();
        }
      }
      if (signal.aborted) return;
      let query = null;
      let result = segments;
      let next = 'none';
      if (segments.length) {
        const view = page.getViewport({ scale: 1 });
        const index = await builder.build(segments, view.width, view.height, signal);
        if (signal.aborted) return;
        query = createQuery(index);
        result = index.seg;
        next = 'ready';
      }
      Object.assign(entry, { status: next, query, segments: result });
      remember(key, { status: next, query, segments: result });
    } catch (err) {
      if (signal.aborted || (err && err.name === 'AbortError')) return;
      console.error('Reading lines failed:', err);
      entry.status = 'failed';
    }
    if (current === entry) setStatus(entry.status);
  }

  const snap = {
    /** 'loading' | 'ready' | 'none' (no usable lines, for example a scan) | 'failed' (the lines could not be read) */
    get status() {
      return status;
    },

    /** The snap toggle. Kept in memory only. */
    get enabled() {
      return enabled;
    },
    set enabled(value) {
      const next = !!value;
      if (next === enabled) return;
      enabled = next;
      emitter.emit('enabled', enabled);
    },

    /**
     * Shows a page: reads its lines in the background, or takes them from the cache. Passing null for the page
     * leaves nothing to snap to. Any read still running for another page is cancelled.
     * @param {string} docId
     * @param {number} pageIndex
     * @param {import('pdfjs-dist').PDFPageProxy | null} pdfPage
     * @param {{ optionalContent?: any, open?: (signal: AbortSignal) => Promise<{ page: any, optionalContent?: any, close: () => void }>,
   *   capture?: () => ReturnType<ReturnType<typeof import('../sizes/index.js').createSizes>['capture']> }} [opts]
     *   `optionalContent`: the document's optional content config (or a promise for it). `open`: opens a short-lived copy of
     *   the page to read the lines from (see pdf/lines-reader.js); `close` is called when the lines are read or the read is cancelled.
     *   `capture`: asks for the drawn widths and text of the same page to be kept (see sizes/index.js).
     */
    setPage(docId, pageIndex, pdfPage, opts = {}) {
      stopLoading();
      if (!pdfPage) {
        current = null;
        setStatus('none');
        return;
      }
      const key = keyOf(docId, pageIndex);
      const cached = cache.get(key);
      if (cached) {
        remember(key, cached);
        current = { key, ...cached, done: Promise.resolve() };
        setStatus(cached.status);
        return;
      }
      controller = new AbortController();
      const entry = { key, status: 'loading', query: null, segments: empty, done: null };
      entry.done = load(entry, key, pdfPage, opts, controller.signal);
      current = entry;
      setStatus('loading');
    },

    /** A page is about to be shown but its lines are not being read yet: nothing to snap to, and the status says it is loading. */
    pending() {
      stopLoading();
      current = null;
      setStatus('loading');
    },

    /** Forgets everything held for a document (call when it is closed). */
    release(docId) {
      const prefix = `${docId}\u0000`;
      for (const key of [...cache.keys()]) if (key.startsWith(prefix)) cache.delete(key);
      if (current && current.key && current.key.startsWith(prefix)) {
        stopLoading();
        current = null;
        setStatus('none');
      }
    },

    /**
     * The best snap point within the radius, or null.
     * @param {{ x: number, y: number }} pagePt
     * @param {number} radiusPt search radius in page points
     * @param {{ enabled?: boolean, routes?: boolean|{ ignoreRoutes?: string[], extraEnds?: { x: number, y: number }[] } }} [opts]
     *   pass `enabled: false` to switch snapping off for this call. `routes` also snaps to the routes already on the page
     *   (see snap/routes.js): the nearer of a route and a drawing line wins, with a small bonus for the route; routes work on scans too. Off unless asked for.
     * @returns {SnapHit | null}
     */
    query(pagePt, radiusPt, { enabled: allowed = true, routes = false } = {}) {
      if (!allowed || !enabled) return null;
      const on = routes && routesOf ? routesOf() : null;
      const routeHit = on ? snapToRoutes(on, pagePt, radiusPt, routes === true ? {} : routes) : null;
      const drawHit = current && current.status === 'ready' ? current.query(pagePt.x, pagePt.y, radiusPt) : null;
      if (!on || !routeHit || !drawHit) return routeHit ?? drawHit;
      return chooseSnap(pagePt, radiusPt, routeHit, drawHit, on, current.query(pagePt.x, pagePt.y, radiusPt * ON_LINE) !== null);
    },

    /** The corners and ends of other routes within the radius of a point (same options as `query`'s `routes`); none when snapping is off. */
    routeCorners(pagePt, radiusPt, { enabled: allowed = true, routes = false } = {}) {
      if (!allowed || !enabled || !routes || !routesOf) return [];
      return routeCornersNear(routesOf(), pagePt, radiusPt, routes === true ? {} : routes);
    },

    /** Tells the snap where to find the routes of the page on show: `provider()` returns them. */
    setRoutes(provider) {
      routesOf = provider;
    },

    /** All line segments of the current page (x1, y1, x2, y2 each, page space); empty until they are read. */
    segments() {
      return current ? current.segments : empty;
    },

    /** Resolves when the current page has been read, or at once when there is nothing loading. */
    whenReady() {
      return current && current.done ? current.done : Promise.resolve();
    },

    on: emitter.on,
  };
  return snap;
}
