// The state on screen, what is selected, and undo. A state is never changed, so undo is the list of the ones before.

import { findPipe, pieceOf } from '../model.js';

const DEPTH = 200;

export function createStore(initial) {
  let state = initial;
  const past = [];
  const future = [];
  /** @type {{ piece: string, pipe: string|null }|null} */
  let selection = null;
  const listeners = new Set();

  /** The selection, moved along with its pipe or dropped when what it names is gone. */
  function valid(sel) {
    if (!sel) return null;
    if (sel.pipe) {
      const found = findPipe(state, sel.pipe);
      if (found) return { piece: found.piece.id, pipe: sel.pipe };
    }
    return pieceOf(state, sel.piece) ? { piece: sel.piece, pipe: null } : null;
  }

  function changed() {
    selection = valid(selection);
    for (const listener of listeners) listener();
  }

  return {
    get state() { return state; },
    get selection() { return selection; },
    on: (listener) => listeners.add(listener),
    /** A new state, as one step of undo. Nothing happens to the history when it is the same state. */
    commit(next, select) {
      if (next !== state) {
        past.push(state);
        if (past.length > DEPTH) past.shift();
        future.length = 0;
        state = next;
      }
      if (select !== undefined) selection = select;
      changed();
    },
    /** Another sheet altogether, such as a loaded one: there is nothing to undo or select. */
    reset(next) {
      state = next;
      past.length = 0;
      future.length = 0;
      selection = null;
      changed();
    },
    select(sel) {
      selection = sel;
      changed();
    },
    canUndo: () => past.length > 0,
    canRedo: () => future.length > 0,
    undo() {
      if (!past.length) return;
      future.push(state);
      state = past.pop();
      changed();
    },
    redo() {
      if (!future.length) return;
      past.push(state);
      state = future.pop();
      changed();
    },
  };
}
