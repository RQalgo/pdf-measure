// Splitting and merging routes as the person sees it: one undo step each, a toast that says what happened and offers Undo,
// and the right selection afterwards. The tools, the route details block and the right-click menu all go through here.
// The maths is in core/route-edit.js.

import { formatMetres, formatPaperMm } from '../core/format.js';
import { metres, ptToMm } from '../core/scale.js';
import { deletionTeeNote, elbowTotals, joinElbowNote, splitElbowNote, teeChange, teeTotals } from '../core/elbow-words.js';
import { fileRoutes } from '../core/palette.js';
import { mergeRoutes, splitRoute } from '../core/route-edit.js';
import { pruneScales } from '../core/scale-ops.js';
import { toastWithUndo } from './undo-toast.js';

/** "1.20 m", or paper millimetres when the route has no scale. */
export function lengthWords(page, route, lengthPt) {
  const scale = page.scales.find((s) => s.id === route.scaleId);
  return scale ? formatMetres(metres(lengthPt, scale.n)) : `${formatPaperMm(ptToMm(lengthPt))} on paper`;
}

/** A sentence when closing up ends that were a hair apart changed the length shown, else ''. */
export function closedWords(page, { route, closedBy }) {
  if (!closedBy) return '';
  const words = lengthWords(page, route, Math.abs(closedBy));
  return /^0\.0+ /.test(words) ? '' : `Closing up the small gap ${closedBy > 0 ? 'adds' : 'takes off'} ${words}.`;
}

const ROW_MS = 2000;
/** Routes deleted one right after another on one page: how many, the page as it was before the first, and the latest step. */
let row = null;

/**
 * Deletes a route as one undo step (of the page on show unless `pageIndex` says another page of the file). A route on another
 * page always gets a toast naming the page, with Undo; on this page one appears when the deletion takes tees off other routes
 * (it was a branch, or one of three ends meeting). Undo of a change on another page shows that page, as undo always does.
 * Several in a row on this page get one toast that counts them, and its Undo brings them all back.
 * @param {{ store: ReturnType<typeof import('../core/store.js').createStore>,
 *           tools: ReturnType<typeof import('../tools/manager.js').createToolManager>,
 *           toast: ReturnType<typeof import('./toast.js').createToast> }} deps
 * @param {string} routeId @param {{ pageIndex?: number, docId?: string }} [options] the file must be the one on show
 */
export function deleteRoute({ store, tools, toast }, routeId, { pageIndex = store.activePageIndex, docId = store.activeDocId } = {}) {
  const doc = store.getDoc(docId);
  if (!doc || docId !== store.activeDocId || !doc.pages[pageIndex]) return;
  const before = doc.pages[pageIndex];
  const goesOn = row && row.docId === docId && row.pageIndex === pageIndex && row.step === store.latestStepId(docId) && Date.now() - row.time < ROW_MS;
  const name = before.routes.find((r) => r.id === routeId)?.name;
  store.commit(doc.id, 'Delete route', (d) => {
    const p = d.pages[pageIndex];
    p.routes = p.routes.filter((r) => r.id !== routeId);
    pruneScales(p);
  });
  row = { docId, pageIndex, first: goesOn ? row.first : before, count: goesOn ? row.count + 1 : 1, step: store.latestStepId(docId), time: Date.now() };
  const note = deletionTeeNote(row.first, doc.pages[pageIndex]);
  const away = pageIndex !== store.activePageIndex;
  if (row.count > 1) {
    const text = `Deleted ${row.count} routes${away ? ` on page ${pageIndex + 1}` : ''}.`;
    toastWithUndo({ toast, store, tools }, [text, note].filter(Boolean).join(' '), { keep: away, steps: row.count });
    return;
  }
  if (note || away) toastWithUndo({ toast, store, tools }, [away && name ? `Deleted ${name} on page ${pageIndex + 1}.` : '', note].filter(Boolean).join(' '), { keep: away });
}

/**
 * @param {{ store: ReturnType<typeof import('../core/store.js').createStore>,
 *           tools: ReturnType<typeof import('../tools/manager.js').createToolManager>,
 *           toast: ReturnType<typeof import('./toast.js').createToast> }} deps
 */
export function createRouteOps({ store, tools, toast }) {
  const page = () => store.activePage();
  const route = (id) => page()?.routes.find((r) => r.id === id) ?? null;

  /** Leaves the split or merge tool, which have done their job or been cancelled. */
  const leaveTool = () => {
    if (tools.active?.id === 'split' || tools.active?.id === 'merge') tools.use('select');
  };

  const ops = {
    /**
     * Cuts a route at a corner id or `{ pointId, t }`. Selects the first part.
     * @returns {boolean} false when the cut is at an end of the route, so nothing was split
     */
    split(routeId, at) {
      const current = page();
      const original = route(routeId);
      if (!original) return false;
      const out = splitRoute(original, at, { page: fileRoutes(store.activeDoc()) });
      if (!out) {
        toast.info('That is the end of the route, so there is nothing to split. Click further along it.');
        return false;
      }
      const before = current;
      store.commit(store.activeDocId, 'Split route', (doc) => {
        const routes = doc.pages[store.activePageIndex].routes;
        routes.splice(routes.findIndex((r) => r.id === routeId), 1, out.first, out.second);
      });
      store.setSelection({ type: 'route', id: out.first.id });
      leaveTool();
      const after = page();
      const note = splitElbowNote(elbowTotals(before, [routeId]), elbowTotals(after, [out.first.id, out.second.id]));
      toastWithUndo({ toast, store, tools }, [`Split into ${out.first.name} and ${out.second.name}.`, note, teeChange(teeTotals(before), teeTotals(after))].filter(Boolean).join(' '));
      return true;
    },

    /**
     * Joins route `bId` onto `aId` at the given ends, adding a straight piece when they are apart (the caller has shown
     * and confirmed its length). The result is `aId`, selected.
     * @returns {boolean}
     */
    merge(aId, bId, { aEnd, bEnd }) {
      const a = route(aId);
      const b = route(bId);
      if (!a || !b) return false;
      let merged;
      try {
        merged = mergeRoutes(a, b, { aEnd, bEnd, join: 'straight', page: page() });
      } catch (err) {
        if (!(err instanceof RangeError)) throw err;
        toast.error(err.message);
        return false;
      }
      const before = page();
      store.commit(store.activeDocId, 'Merge routes', (doc) => {
        const p = doc.pages[store.activePageIndex];
        p.routes = p.routes.flatMap((r) => (r.id === aId ? [merged.route] : r.id === bId ? [] : [r]));
        pruneScales(p);
      });
      store.setSelection({ type: 'route', id: aId });
      leaveTool();
      const added = merged.added > 0 ? ` The join adds ${lengthWords(page(), merged.route, merged.added)}.` : '';
      const after = page();
      const note = joinElbowNote(elbowTotals(before, [aId, bId]), elbowTotals(after, [aId]));
      toastWithUndo({ toast, store, tools }, [`Joined ${b.name} to ${a.name}.${added}`, closedWords(after, merged), note, teeChange(teeTotals(before), teeTotals(after))].filter(Boolean).join(' '));
      return true;
    },

    /** The route that Split and Merge act on: the selected one (or the one a fitting or corner belongs to). */
    selectedRouteId() {
      const sel = store.selection;
      if (!sel || sel.type === 'measure') return null;
      return sel.type === 'route' ? sel.id : sel.routeId;
    },

    /** Starts the split tool on a route (the selected one by default). */
    startSplit(routeId = ops.selectedRouteId()) {
      if (!routeId || !route(routeId)) {
        toast.info('Select a route first, then split it.');
        return;
      }
      if (tools.active?.ownsHistory?.() || tools.hasUnsavedWork()) return;
      tools.use('split');
      tools.active.begin(routeId);
    },

    /** Starts the merge tool on a route (the selected one by default). */
    startMerge(routeId = ops.selectedRouteId()) {
      if (!routeId || !route(routeId)) {
        toast.info('Select a route first, then merge it with another.');
        return;
      }
      if (page().routes.length < 2) {
        toast.info('There is no other route on this page to join it to.');
        return;
      }
      if (tools.active?.ownsHistory?.() || tools.hasUnsavedWork()) return;
      tools.use('merge');
      tools.active.begin(routeId);
    },
  };
  return ops;
}
