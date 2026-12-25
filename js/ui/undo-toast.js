// A toast with an Undo button that is only ever honest: Undo works while the change the toast is about is still the latest
// step of its file, that file is on screen and no route is being drawn. In any other case the toast closes itself and
// nothing is undone (with a route being drawn when it starts, it waits, see below), so a later edit is never undone by mistake. Call it right after the commit.

/**
 * @param {{ toast: ReturnType<typeof import('./toast.js').createToast>,
 *           store: ReturnType<typeof import('../core/store.js').createStore>,
 *           tools: ReturnType<typeof import('../tools/manager.js').createToolManager> }} deps
 * @param {string} text @param {{ timeout?: number, keep?: boolean, steps?: number }} [options] `steps`: how many of the latest steps Undo takes back
 */
export function toastWithUndo({ toast, store, tools }, text, { timeout = 8000, pollMs = 250, keep = false, steps = 1 } = {}) {
  const docId = store.activeDocId;
  const step = store.latestStepId(docId);
  if (tools.hasUnsavedWork()) return waitForRoute();
  const valid = () => store.activeDocId === docId && step !== null && store.latestStepId(docId) === step && !tools.hasUnsavedWork();
  let offs = [];
  const closeToast = toast.info(text, {
    timeout,
    keep, // true for a change on another page: it stays while its Undo still works
    action: {
      label: 'Undo',
      run: () => {
        const ok = valid();
        close();
        for (let i = 0; ok && i < steps; i++) store.undo();
      },
    },
  });
  function close() {
    for (const off of offs) off();
    offs = [];
    closeToast();
  }
  // The toast goes as soon as its change is no longer the latest.
  const check = () => {
    if (!valid()) close();
  };
  offs = [store.on('page', check), store.on('active', check)];
  return close;

  /**
   * A route is being drawn, and undoing now would end it (undo shows the page it changed). So no button: the toast says so and
   * stays until the route is finished or cancelled. If nothing else was changed meanwhile, the usual toast with Undo takes over.
   */
  function waitForRoute() {
    const closeWaiting = toast.info(`${text} Finish or cancel the route you are drawing to undo this.`, { timeout: 10 * 60 * 1000 });
    const timer = setInterval(() => {
      const stale = store.activeDocId !== docId || store.latestStepId(docId) !== step;
      if (!stale && tools.hasUnsavedWork()) return;
      clearInterval(timer);
      closeWaiting();
      if (!stale) toastWithUndo({ toast, store, tools }, text, { timeout, pollMs, keep, steps });
    }, pollMs);
    return () => {
      clearInterval(timer);
      closeWaiting();
    };
  }
}
