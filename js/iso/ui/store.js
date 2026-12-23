// The state on screen, what is selected, and undo. A state is never changed, so undo is the list of the ones before.

import { findPipe, pieceAt, pieceOf, placeOf } from '../model.js';

const DEPTH = 200;

export function createStore(initial) {
  let state = initial;
  const past = [];
  const future = [];
  /**
   * A route or riser; one `pipe` of it, or one `point` of it (a corner, tee or end, as model-pull.js names a place). Several
   * routes are `pieces`, with no `piece`.
   * @type {{ piece: string|null, pipe: string|null, point?: { pipe: string, at: 'start'|'end' }, pieces?: string[] }|null}
   */
  let selection = null;
  const listeners = new Set();

  /** The selection, moved along with its pipe or dropped when what it names is gone. */
  function valid(sel) {
    if (!sel) return null;
    if (sel.pieces) return several(sel.pieces.filter((id) => pieceOf(state, id)));
    if (sel.point) {
      const point = placeOf(state, sel.point);
      if (point) return { piece: pieceAt(state, sel.piece, point), pipe: null, point };
    }
    if (sel.pipe) {
      const found = findPipe(state, sel.pipe);
      if (found) return { piece: found.piece.id, pipe: sel.pipe };
    }
    return pieceOf(state, sel.piece) ? { piece: sel.piece, pipe: null } : null;
  }

  /** The selection of these pieces. */
  function several(ids) {
    if (!ids.length) return null;
    return ids.length === 1 ? { piece: ids[0], pipe: null } : { piece: null, pipe: null, pieces: ids };
  }

  /** The ids of the pieces that are selected, one or several. */
  const chosen = () => selection?.pieces ?? (selection ? [selection.piece] : []);

  function changed() {
    selection = valid(selection);
    for (const listener of listeners) listener();
  }

  return {
    get state() { return state; },
    get selection() { return selection; },
    on: (listener) => listeners.add(listener),
    /** The same step of undo goes on: the length of a pipe just pulled belongs to the pulling. */
    amend(next) {
      if (next === state) return;
      state = next;
      future.length = 0;
      changed();
    },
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
    chosen,
    isSelected: (id) => chosen().includes(id),
    /** Adds a route to the selection, or takes it out. A riser is never one of several. */
    toggle(id) {
      if (pieceOf(state, id)?.kind !== 'route') return;
      const routes = chosen().filter((x) => pieceOf(state, x).kind === 'route');
      selection = several(routes.includes(id) ? routes.filter((x) => x !== id) : [...routes, id]);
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
