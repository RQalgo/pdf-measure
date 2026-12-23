// What the controls do: the model's answer is committed, and what it says is shown.

import { checks, findPipe, pieceOf, removePiece, removePipe } from '../model.js';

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
    /** Delete: the selected pipe, else the selected route or riser. */
    remove() {
      const sel = store.selection;
      if (!sel) return;
      const piece = pieceOf(store.state, sel.piece);
      if (sel.pipe && piece.kind === 'route') {
        const { index } = findPipe(store.state, sel.pipe);
        const next = piece.pipes[index + 1] ?? piece.pipes[index - 1];
        if (run(removePipe, sel.pipe) && next) store.select({ piece: sel.piece, pipe: next.id });
      } else run(removePiece, sel.piece);
    },
    /** The things to look at, those of the sheet itself among them. */
    checks: (found) => [...checks(store.state), ...found.messages.map((text) => ({ text, piece: null }))],
  };
}
