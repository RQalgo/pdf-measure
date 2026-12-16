// The toast for a route end that stops just short of another route: it looks joined but counts no tee. "Join" moves the end onto
// the route, as one undo step. Shown after finishing a route, extending one, or moving a corner.

import { junctionChange, nearMissNote } from '../core/junction-words.js';
import { nearMiss } from '../core/junctions.js';
import { movePoint } from '../core/route-edit.js';

/** How far (screen pixels) an end may stop short of another route and still be called a near miss. */
export const NEAR_MISS_PX = 10;

/**
 * Says so when an end of the route stops just short of another route, with a Join button. Call right after the commit.
 * Returns true when a toast was shown.
 * @param {{ store: any, toast: any, tools: any, viewport: { scale: number } }} ctx
 * @param {string} routeId @param {('start'|'end')[]} ends the ends that were just drawn or moved
 */
export function reportNearMiss({ store, toast, tools, viewport }, routeId, ends) {
  const docId = store.activeDocId;
  const page = store.activePage();
  const route = page?.routes.find((r) => r.id === routeId);
  if (!route) return false;
  const miss = nearMiss(page, route, ends, NEAR_MISS_PX / viewport.scale);
  if (!miss) return false;
  const pointId = (miss.end === 'start' ? route.points[0] : route.points.at(-1)).id;
  const step = store.latestStepId(docId);
  const valid = () => store.activeDocId === docId && step !== null && store.latestStepId(docId) === step && !tools.hasUnsavedWork();
  let off = () => {};
  const close = toast.info(nearMissNote(route, miss.other), {
    timeout: 10000,
    action: {
      label: 'Join',
      run: () => {
        off();
        close();
        if (!valid()) return;
        const before = store.activePage();
        store.commit(docId, 'Join route end', (doc) => {
          const routes = doc.pages[store.activePageIndex].routes;
          const i = routes.findIndex((r) => r.id === routeId);
          if (i >= 0) routes[i] = movePoint(routes[i], pointId, { x: miss.x, y: miss.y });
        });
        const note = junctionChange(before, store.activePage(), routeId);
        if (note) toast.info(note);
      },
    },
  });
  // The toast goes as soon as its change is no longer the latest.
  const offs = [store.on('page', () => { if (!valid()) { off(); close(); } }), store.on('active', () => { off(); close(); })];
  off = () => { for (const f of offs.splice(0)) f(); };
  return true;
}
