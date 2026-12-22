// Tool registration, event routing and keyboard shortcuts. See docs/ARCHITECTURE.md, "Tools".
// The manager turns DOM pointer events into tool events (page-space point, snap hit, modifiers) and
// sends them to the active tool. It does not touch the DOM itself, so it can be tested in Node.

import { createEmitter } from '../core/emitter.js';

export const SNAP_RADIUS_PX = 10;
const TEXT_INPUT_TYPES = new Set(['text', 'number', 'search', 'email', 'url', 'tel', 'password', 'date', 'time']);

/**
 * True when a key press belongs to a field the user is typing in, or to an open dialog.
 * @param {any} target event target
 */
export function isTypingTarget(target) {
  if (!target || typeof target !== 'object') return false;
  const tag = typeof target.tagName === 'string' ? target.tagName.toUpperCase() : '';
  if (tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (tag === 'INPUT') return TEXT_INPUT_TYPES.has(String(target.type || 'text').toLowerCase());
  if (target.isContentEditable) return true;
  return typeof target.closest === 'function' && target.closest('dialog[open]') !== null;
}

/** Turns a key event into a combo such as "ctrl+shift+z" or "escape". */
export function comboOf(ev) {
  const key = ev.key === ' ' ? 'space' : String(ev.key).toLowerCase();
  const ctrl = ev.ctrlKey || ev.metaKey;
  // Shift on its own just types a capital or a symbol, so it only counts with Ctrl, Alt or a named key.
  const shift = ev.shiftKey && (ctrl || ev.altKey || key.length > 1);
  return [ctrl ? 'ctrl' : '', shift ? 'shift' : '', ev.altKey ? 'alt' : '', key].filter(Boolean).join('+');
}

/**
 * @param {{ viewport: ReturnType<typeof import('../view/viewport.js').createViewport>,
 *           snap: ReturnType<typeof import('../snap/index.js').createSnap> }} deps
 */
export function createToolManager({ viewport, snap }) {
  const emitter = createEmitter();
  /** @type {Map<string, any>} */
  const registry = new Map();
  /** @type {Map<string, () => void>} */
  const shortcuts = new Map();
  let ctx = null;
  let active = null;

  function toolEvent(ev, screen) {
    const page = viewport.toPage(screen);
    return {
      page,
      screen,
      // Only tools that declare `snaps: true` get a snap hit, and holding Alt switches snapping off for that event.
      snap: snap.query(page, SNAP_RADIUS_PX / viewport.scale, { enabled: !!(active && active.snaps) && !ev.altKey, ...(active?.snapOptions?.(ev) ?? {}) }),
      shift: !!ev.shiftKey,
      ctrl: !!(ev.ctrlKey || ev.metaKey),
      alt: !!ev.altKey,
      button: ev.button ?? 0,
      original: ev,
    };
  }

  const route = (name) => (ev, screen) => {
    const handler = active && active[name];
    if (typeof handler === 'function') handler.call(active, toolEvent(ev, screen));
  };

  const tools = {
    /** Gives tools what they need: `{ store, viewport, overlay, snap, toast, dialogs, status, tools }`. */
    setContext(c) {
      ctx = c;
    },
    register(tool) {
      if (!tool || typeof tool.id !== 'string' || !tool.id) throw new Error('A tool needs an id');
      if (registry.has(tool.id)) throw new Error(`Tool "${tool.id}" is already registered`);
      registry.set(tool.id, tool);
      emitter.emit('register', tool.id);
    },
    has: (id) => registry.has(id),
    ids: () => [...registry.keys()],
    get active() { return active; },

    /** Switches tool: the old one is deactivated first. Passing null leaves no tool active. */
    use(id) {
      const next = id === null ? null : registry.get(id);
      if (id !== null && !next) throw new Error(`No tool called "${id}"`);
      if (next === active) return;
      const previous = active;
      if (previous && typeof previous.deactivate === 'function') previous.deactivate();
      active = next;
      if (next && typeof next.activate === 'function') next.activate(ctx);
      emitter.emit('change', { id: next ? next.id : null, previous: previous ? previous.id : null });
    },

    /** Registers a keyboard shortcut, for example `addShortcut('ctrl+z', () => store.undo())`. */
    addShortcut(combo, fn) {
      shortcuts.set(combo.toLowerCase(), fn);
    },

    /** The names of all registered keyboard shortcuts (so the help can be checked against them). */
    shortcutCombos: () => [...shortcuts.keys()],

    pointerDown: route('pointerDown'),
    pointerMove: route('pointerMove'),
    pointerUp: route('pointerUp'),
    doubleClick: route('doubleClick'),
    /** An interrupted gesture (for example the browser took over the pointer). Tools without `pointerCancel` get `pointerUp`. */
    pointerCancel(ev, screen) {
      const name = active && typeof active.pointerCancel === 'function' ? 'pointerCancel' : 'pointerUp';
      route(name)(ev, screen);
    },

    /**
     * Sends a key press to the active tool, then to the shortcuts. Ignored while typing in a field.
     * @returns {boolean} whether it was handled
     */
    keyDown(ev) {
      if (isTypingTarget(ev.target)) return false;
      let handled = false;
      if (active && typeof active.key === 'function') handled = !!active.key(ev);
      if (!handled) {
        const fn = shortcuts.get(comboOf(ev));
        if (fn) {
          fn();
          handled = true;
        }
      }
      if (handled && typeof ev.preventDefault === 'function') ev.preventDefault();
      return handled;
    },

    /**
     * Undo and redo for the whole app. A tool with work in progress owns history: it may define `ownsHistory()`,
     * `canUndo()`, `canRedo()`, `undo()`, `redo()` and `undoLabel()`/`redoLabel()`. While `ownsHistory()` is true the
     * store is never touched, so nothing can change a route under an unfinished one. A tool can also offer history
     * when it does not own it (`canUndo()` true). Everything else goes to the store.
     */
    canUndo() {
      if (active?.canUndo?.()) return true;
      return active?.ownsHistory?.() ? false : !!ctx?.store.canUndo();
    },
    canRedo() {
      if (active?.canRedo?.()) return true;
      return active?.ownsHistory?.() ? false : !!ctx?.store.canRedo();
    },
    undo() {
      if (active?.canUndo?.()) return active.undo();
      return active?.ownsHistory?.() ? false : !!ctx?.store.undo();
    },
    redo() {
      if (active?.canRedo?.()) return active.redo();
      return active?.ownsHistory?.() ? false : !!ctx?.store.redo();
    },
    undoLabel() {
      if (active?.canUndo?.()) return active.undoLabel?.() ?? null;
      return active?.ownsHistory?.() ? null : ctx?.store.undoLabel() ?? null;
    },
    redoLabel() {
      if (active?.canRedo?.()) return active.redoLabel?.() ?? null;
      return active?.ownsHistory?.() ? null : ctx?.store.redoLabel() ?? null;
    },
    /** Tells listeners (the top bar) that a tool's own history changed. */
    notifyHistory() {
      emitter.emit('history');
    },
    /** True when the active tool holds work that is not in the store yet, for example an unfinished route. */
    hasUnsavedWork(docId) {
      return !!active?.hasUnsavedWork?.(docId);
    },

    on: emitter.on,
  };
  return tools;
}
