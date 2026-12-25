// Auto-trace: one click on a pipe makes routes of the whole run it belongs to, with its branches. There are three methods, each a tool with
// its own button, so that they can be compared on real drawings. The tool is on for the next click only: once routes are made it goes back to
// select. The work is done in js/auto; here are the click, the commit and the messages.

import { fileRoutes } from '../core/palette.js';
import { routesFromLines } from '../core/auto-routes.js';
import { lengthText } from '../core/route-text.js';
import { routeSummary } from '../core/totals.js';
import { toastWithUndo } from '../ui/undo-toast.js';

const REACH_PX = 8; // how far from the pipe a click may be
const MAX_REACH_PT = 12; // also when zoomed far out

/** `method` is what js/auto calls it. */
export const AUTO_TRACES = [
  { id: 'auto-1', number: 1, method: 'touch', about: 'follows lines that touch' },
  { id: 'auto-2', number: 2, method: 'reach', about: 'joins pipes that line up' },
  { id: 'auto-3', number: 3, method: 'picture', about: 'reads the picture, also of a scan' },
];

/**
 * @param {typeof AUTO_TRACES[number]} def
 * @param {{ auto: ReturnType<typeof import('../auto/index.js').createAutoTrace>, bar: ReturnType<typeof import('../ui/auto-bar.js').createAutoBar> }} deps
 */
export function createAutoTraceTool(def, { auto, bar }) {
  let ctx = null;
  let stageEl = null;
  /** The click being worked on; another object, or null, once it no longer counts. */
  let running = null;
  let cleanups = [];
  const name = `Auto-trace ${def.number}`;

  function page() {
    const { store } = ctx;
    const data = store.activePage();
    return data && { docId: store.activeDocId, pageIndex: store.activePageIndex, width: data.width, height: data.height };
  }

  function cancel() {
    if (!running) return;
    running = null;
    auto.release();
    bar.ready();
  }

  async function run(at) {
    const where = page();
    if (!where) return;
    const job = {};
    running = job;
    bar.busy('Reading the drawing\u2026', cancel);
    const radius = Math.min(MAX_REACH_PT, REACH_PX / ctx.viewport.scale);
    let found;
    try {
      found = await auto.trace(where, at, { method: def.method, bold: bar.bold, radius, onRead: () => running === job && bar.busy('Tracing\u2026', cancel) });
    } catch (err) {
      if (running !== job) return;
      running = null;
      bar.ready();
      if (err.name !== 'AbortError') {
        console.error(err);
        ctx.toast.error(`${name} could not read this page. Try another method, or trace by hand.`);
      }
      return;
    }
    if (running !== job) return;
    running = null;
    finish(where, found);
  }

  function finish(where, found) {
    const { store, toast } = ctx;
    const doc = store.getDoc(where.docId);
    const { routes, covered } = routesFromLines(found.routes, doc.pages[where.pageIndex], fileRoutes(doc));
    if (!routes.length) {
      bar.ready();
      if (covered) toast.info('This pipe already has routes. Undo or delete them to trace it again.');
      else if (!found.lines && def.method !== 'picture') toast.info('This page has no lines to follow. It may be a scan: try Auto-trace 3.');
      else toast.info('No pipe found here. Zoom in and click right on the pipe.');
      return;
    }
    store.commit(where.docId, 'Auto-trace', (draft) => {
      draft.pages[where.pageIndex].routes.push(...routes);
    });
    ctx.tools.use('select');
    store.setSelection({ type: 'route', id: routes[0].id });
    bar.review({ ...where, doubts: found.doubts, routeIds: routes.map((r) => r.id) });
    const data = store.activePage();
    const sums = routes.map((r) => routeSummary(data, r));
    const total = { metres: sums.reduce((t, s) => (s.metres === null ? null : t + s.metres), 0), paperMm: sums.reduce((t, s) => t + s.paperMm, 0) };
    const words = [`${name}: ${routes.length === 1 ? '1 route' : `${routes.length} routes`}, ${lengthText(total)}.`];
    if (found.doubts.length) words.push(found.doubts.length === 1 ? 'It stopped at 1 unclear spot.' : `It stopped at ${found.doubts.length} unclear spots.`);
    if (covered) words.push(covered === 1 ? '1 pipe that has a route already was left out.' : `${covered} pipes that have a route already were left out.`);
    if (found.left) words.push('There was more than it could take: click the rest again.');
    toastWithUndo(ctx, words.join(' '), { timeout: 12000 });
  }

  return {
    id: def.id,
    cursor: 'crosshair',

    activate(context) {
      ctx = context;
      stageEl = ctx.overlay.root.parentElement;
      stageEl.style.cursor = 'crosshair';
      bar.open(`${name}: ${def.about}`);
      const where = page();
      if (where) auto.prepare(where);
      cleanups.push(ctx.store.on('active', () => {
        cancel();
        const next = page();
        if (next) auto.prepare(next);
      }));
    },

    deactivate() {
      cancel();
      for (const fn of cleanups) fn();
      cleanups = [];
      stageEl.style.cursor = '';
      bar.close();
    },

    pointerDown(e) {
      if (e.button !== 0 || running) return;
      run(e.page);
    },

    key(e) {
      if (e.key !== 'Escape') return false;
      if (running) cancel();
      else ctx.tools.use('select');
      return true;
    },
  };
}
