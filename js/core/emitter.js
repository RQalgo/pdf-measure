// Tiny event emitter shared by the store, the viewport and the tool manager.

/**
 * @returns {{ on(event: string, cb: Function): () => void, emit(event: string, payload?: any): void }}
 */
export function createEmitter() {
  /** @type {Map<string, Set<Function>>} */
  const listeners = new Map();
  return {
    on(event, cb) {
      let set = listeners.get(event);
      if (!set) listeners.set(event, (set = new Set()));
      set.add(cb);
      return () => set.delete(cb);
    },
    emit(event, payload) {
      const set = listeners.get(event);
      if (!set) return;
      for (const cb of [...set]) {
        try {
          cb(payload);
        } catch (err) {
          // One broken listener must not stop the others or corrupt the caller's state.
          console.error(`Listener for "${event}" failed:`, err);
        }
      }
    },
  };
}
