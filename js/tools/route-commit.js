// One undo step that changes one route of the active page. Shared by the tools and menus that edit fittings.

/**
 * @param {ReturnType<typeof import('../core/store.js').createStore>} store
 * @param {string} label the undo label
 * @param {string} routeId @param {(route: import('../core/model.js').Route) => import('../core/model.js').Route} change returns the new route
 */
export function commitRoute(store, label, routeId, change) {
  return store.commit(store.activeDocId, label, (doc) => {
    const routes = doc.pages[store.activePageIndex].routes;
    const i = routes.findIndex((r) => r.id === routeId);
    if (i >= 0) routes[i] = change(routes[i]);
  });
}
