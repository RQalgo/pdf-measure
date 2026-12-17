// The toast after a route was finished, extended or had an end moved: what happened to the tees around it and, when it now
// joins a route that reads at another scale, a button that gives it that scale. The toast stays until it is answered or the
// next edit. Shown together, the two make one toast.

import { junctionChange, junctionScaleClash } from '../core/junction-words.js';
import { matchScale } from '../core/scale-ops.js';

const STAYS_MS = 24 * 60 * 60 * 1000;

/**
 * Call right after the commit. `before` is the page as it was. Returns true when a toast was shown.
 * @param {{ store: any, toast: any }} ctx @param {any} before @param {string} routeId
 */
export function announceJunction({ store, toast }, before, routeId) {
  const docId = store.activeDocId;
  const after = store.activePage();
  const note = junctionChange(before, after, routeId);
  const clash = junctionScaleClash(before, after, routeId);
  if (!clash) {
    if (note) toast.info(note);
    return !!note;
  }
  const step = store.latestStepId(docId);
  const pageIndex = store.activePageIndex;
  let off = () => {};
  const close = toast.info([note, clash.text].filter(Boolean).join(' '), {
    timeout: STAYS_MS,
    action: {
      label: clash.label,
      run: () => {
        off();
        close();
        if (store.activeDocId !== docId || store.activePageIndex !== pageIndex || store.latestStepId(docId) !== step) return;
        store.commit(docId, clash.label, (doc) => matchScale(doc.pages[pageIndex], routeId, clash.otherId));
      },
    },
  });
  const offs = [store.on('page', () => { off(); close(); }), store.on('active', () => { off(); close(); })];
  off = () => { for (const f of offs.splice(0)) f(); };
  return true;
}
