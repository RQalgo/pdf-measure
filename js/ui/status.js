// The hint in the live line over the drawing: the next step when it isn't obvious, or a problem. Nothing that is shown
// elsewhere on screen. With no file open there is nothing to say.

/**
 * @param {{ element: HTMLElement, store: ReturnType<typeof import('../core/store.js').createStore> }} deps
 */
export function createStatus({ element, store }) {
  const refresh = () => {
    element.hidden = !store.activeDoc();
  };
  store.on('active', refresh);
  store.on('documents', refresh);
  refresh();

  return {
    /** Shows a short hint. Pass '' to clear it. */
    hint(text) {
      if (element.textContent !== text) element.textContent = text;
    },
    /** The hint now, so that a passing message can put it back. */
    get text() {
      return element.textContent;
    },
  };
}
