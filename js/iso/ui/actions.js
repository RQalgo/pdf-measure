// What the controls do: the model's answer is committed, and what it says is shown.

import { PATH_LOST, checks, clearPath, deletePipe, removePieces } from '../model.js';

/** @param {{ store: ReturnType<typeof import('./store.js').createStore>, toast: ReturnType<typeof import('../../ui/toast.js').createToast> }} deps */
export function createActions({ store, toast }) {
  /**
   * Runs an action of the model on the state. An action gives a state, or { state, message } when it can refuse.
   * @returns the new state, or null when it refused
   */
  /** Says it when an action took the path of the table with it. */
  function tellPath(before, action) {
    if (before.path && !store.state.path && action !== clearPath) toast.info(PATH_LOST, { timeout: 8000 });
  }

  function run(action, ...args) {
    const before = store.state;
    const out = action(before, ...args);
    if (out.pieces) {
      store.commit(out);
      tellPath(before, action);
      return out;
    }
    if (out.message) {
      toast.info(out.message);
      return null;
    }
    store.commit(out.state);
    if (out.note) toast.info(out.note, { timeout: 8000 });
    tellPath(before, action);
    return out.state;
  }

  return {
    run,
    /**
     * Delete: the one selected pipe, or the selected route or riser, or all the selected routes in one step. With a corner
     * or an end selected, nothing.
     */
    remove() {
      const sel = store.selection;
      if (!sel || sel.point) return;
      if (sel.pipe) run(deletePipe, sel.pipe);
      else run(removePieces, store.chosen());
    },
    /** The things to look at, those of the sheet itself among them. */
    checks: (found) => [...checks(store.state), ...found.messages.map((text) => ({ text, piece: null }))],
  };
}
