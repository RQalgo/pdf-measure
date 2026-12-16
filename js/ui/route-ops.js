// Splitting and merging routes as the person sees it: one undo step each, a toast that says what happened and offers Undo,
// and the right selection afterwards. The tools, the route details block and the right-click menu all go through here.
// The maths is in core/route-edit.js.

import { formatMetres, formatPaperMm } from '../core/format.js';
import { metres, ptToMm } from '../core/scale.js';
import { mergeRoutes, splitRoute } from '../core/route-edit.js';

/** "1.20 m", or paper millimetres when the route has no scale. */
export function lengthWords(page, route, lengthPt) {
  const scale = page.scales.find((s) => s.id === route.scaleId);
  return scale ? formatMetres(metres(lengthPt, scale.n)) : `${formatPaperMm(ptToMm(lengthPt))} on paper`;
}

/** What an elbow lost at a cut is called: "The 90° elbow at the cut is no longer counted." or null when none was lost. */
export function lostWords({ count90, count45 }) {
  const parts = [];
  if (count90) parts.push(count90 === 1 ? 'The 90° elbow' : `${count90} 90° elbows`);
  if (count45) parts.push(count45 === 1 ? `${parts.length ? 'the' : 'The'} 45° elbow` : `${count45} 45° elbows`);
  if (!parts.length) return null;
  const plural = count90 + count45 > 1;
  return `${parts.join(' and ')} at the cut ${plural ? 'are' : 'is'} no longer counted.`;
}

/**
 * @param {{ store: ReturnType<typeof import('../core/store.js').createStore>,
 *           tools: ReturnType<typeof import('../tools/manager.js').createToolManager>,
 *           toast: ReturnType<typeof import('./toast.js').createToast> }} deps
 */
export function createRouteOps({ store, tools, toast }) {
  const page = () => store.activePage();
  const route = (id) => page()?.routes.find((r) => r.id === id) ?? null;
  const undo = { label: 'Undo', run: () => store.undo() };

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
      const out = splitRoute(original, at, { page: current });
      if (!out) {
        toast.info('That is the end of the route, so there is nothing to split. Click further along it.');
        return false;
      }
      store.commit(store.activeDocId, 'Split route', (doc) => {
        const routes = doc.pages[store.activePageIndex].routes;
        routes.splice(routes.findIndex((r) => r.id === routeId), 1, out.first, out.second);
      });
      store.setSelection({ type: 'route', id: out.first.id });
      leaveTool();
      toast.info([`Split into ${out.first.name} and ${out.second.name}.`, lostWords(out.lost)].filter(Boolean).join(' '), { timeout: 8000, action: undo });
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
        merged = mergeRoutes(a, b, { aEnd, bEnd, join: 'straight' });
      } catch (err) {
        if (!(err instanceof RangeError)) throw err;
        toast.error(err.message);
        return false;
      }
      store.commit(store.activeDocId, 'Merge routes', (doc) => {
        const p = doc.pages[store.activePageIndex];
        p.routes = p.routes.flatMap((r) => (r.id === aId ? [merged.route] : r.id === bId ? [] : [r]));
      });
      store.setSelection({ type: 'route', id: aId });
      leaveTool();
      const added = merged.added > 0 ? ` The join adds ${lengthWords(page(), merged.route, merged.added)}.` : '';
      toast.info(`Joined ${b.name} to ${a.name}.${added}`, { timeout: 8000, action: undo });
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
