// Lending a scale from another page or file. Nothing here ever happens by itself: a page without a scale shows what other
// pages could lend (grouped, in core/scale-ops.js `suggestScales`) and each is one click. A lent scale is a copy (a typed
// ratio, no reference line), so changing it on one page never changes another. A lend is one undo step.

import { suggestScales } from '../core/scale-ops.js';

/**
 * @param {{ store: ReturnType<typeof import('../core/store.js').createStore>,
 *           actions: ReturnType<typeof import('./scale-actions.js').createScaleActions> }} deps
 */
export function createCarryOver({ store, actions }) {
  return {
    /** What the active page could be lent, when it has no scale: `{ here, others }` as `suggestScales` gives it. */
    suggestions() {
      const page = store.activePage();
      if (!page || page.activeScaleId !== null) return { here: [], others: [] };
      return suggestScales(store.project, { docId: store.activeDocId, pageIndex: store.activePageIndex });
    },

    /** Gives the active page the scale of a suggestion. */
    apply(suggestion) {
      const from = suggestion.source.docId === store.activeDocId ? suggestion.pagesText : `${suggestion.source.docName}, ${suggestion.pagesText}`;
      return actions.useScale(suggestion.n, from);
    },
  };
}
