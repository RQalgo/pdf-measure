// A toast with an Undo button that is only ever honest: Undo works while the change the toast is about is still the latest
// step of its file, that file is on screen and no route is being drawn. In any other case the toast closes itself and
// nothing is undone, so a later edit is never undone by mistake. Call it right after the commit.

/**
 * @param {{ toast: ReturnType<typeof import('./toast.js').createToast>,
 *           store: ReturnType<typeof import('../core/store.js').createStore>,
 *           tools: ReturnType<typeof import('../tools/manager.js').createToolManager> }} deps
 * @param {string} text @param {{ timeout?: number }} [options]
 */
export function toastWithUndo({ toast, store, tools }, text, { timeout = 8000 } = {}) {
  const docId = store.activeDocId;
  const step = store.latestStepId(docId);
  const valid = () => store.activeDocId === docId && step !== null && store.latestStepId(docId) === step && !tools.hasUnsavedWork();
  let offs = [];
  const closeToast = toast.info(text, {
    timeout,
    keep: /\bpage \d/i.test(text), // a message that names its page may stay while its Undo still works
    action: {
      label: 'Undo',
      run: () => {
        if (valid()) store.undo();
        close();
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
}
