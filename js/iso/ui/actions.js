// What the controls do: the model's answer is committed, and what it says is shown.

import { checks, removePiece } from '../model.js';

/** @param {{ store: ReturnType<typeof import('./store.js').createStore>, toast: ReturnType<typeof import('../../ui/toast.js').createToast> }} deps */
export function createActions({ store, toast }) {
  /**
   * Runs an action of the model on the state. An action gives a state, or { state, message } when it can refuse.
   * @returns the new state, or null when it refused
   */
  function run(action, ...args) {
    const out = action(store.state, ...args);
    if (out.pieces) {
      store.commit(out);
      return out;
    }
    if (out.message) {
      toast.info(out.message);
      return null;
    }
    store.commit(out.state);
    if (out.note) toast.info(out.note, { timeout: 8000 });
    return out.state;
  }

  return {
    run,
    /** Delete: the selected route or riser. */
    remove() {
      if (store.selection) run(removePiece, store.selection.piece);
    },
    /** The things to look at, those of the sheet itself among them. */
    checks: (found) => [...checks(store.state), ...found.messages.map((text) => ({ text, piece: null }))],
  };
}
