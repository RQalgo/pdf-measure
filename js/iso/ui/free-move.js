// A point picked up by a double click (docs/ISOMETRIC.md section 6): it follows the pointer with no button held, on the
// grid and on its level, until a click puts it down. Escape, a right click, any other key or a change of the sheet puts
// it back.

import { freeze, movePoint, pinned, sheetOf } from '../model.js';

const DOUBLE_CLICK = 500;
/** How far apart, in pixels, the two clicks of a double click may be. */
const SAME_SPOT = 4;
const HINT = 'Click where it goes, Escape puts it back';
const PASSIVE_KEYS = new Set(['Escape', 'Shift', 'Control', 'Alt', 'Meta']);

/**
 * @param {{ svg: SVGElement, hint: HTMLElement, store: ReturnType<typeof import('./store.js').createStore>,
 *   current: () => ReturnType<typeof sheetOf>, sheetPoint: (ev: MouseEvent) => number[],
 *   draw: (picture: { state: object, result: ReturnType<typeof sheetOf> }) => void, restore: () => void }} deps
 *   `draw` shows a picture while the point moves; `restore` draws the sheet as it is again
 */
export function createFreeMove({ svg, hint, store, current, sheetPoint, draw, restore }) {
  /** What is picked up, or null. */
  let held = null;
  /** The last click on a point. */
  let tapped = null;
  let frame = 0;
  let latest = null;

  /** Picks up the point at `place` of a piece; the pointer is where it was picked up from. */
  function start(place, piece, ev) {
    store.select({ piece, pipe: null, point: place });
    const before = current();
    // Placed by hand once here, so that nothing has to be laid out again at every step.
    const base = pinned(freeze(store.state, before.sheet));
    held = {
      place, piece, before, base, preview: base, delta: '0,0', from: sheetPoint(ev), state: store.state, selection: store.selection,
    };
    hint.textContent = HINT;
    hint.hidden = false;
    svg.style.cursor = 'crosshair';
    draw({ state: base, result: before });
  }

  /** Puts the point where the pointer says, or leaves it at the last place where it could be. */
  function follow() {
    frame = 0;
    if (!held || !latest) return;
    const { grid } = held.before;
    const point = sheetPoint(latest);
    const [dx, dy] = [(point[0] - held.from[0]) / grid.x, (point[1] - held.from[1]) / grid.y];
    const delta = [Math.round((dx - dy) / 2), Math.round((dx + dy) / 2)];
    if (String(delta) === held.delta) return;
    held.delta = String(delta);
    const out = movePoint(held.base, held.place, delta);
    svg.style.cursor = out.ok ? 'crosshair' : 'not-allowed';
    if (!out.ok || out.state === held.preview) return;
    held.preview = out.state;
    draw({ state: out.state, result: sheetOf(out.state, { follow: held.before.sheet }) });
  }

  /** Lets go without drawing anything. */
  function end() {
    cancelAnimationFrame(frame);
    frame = 0;
    held = null;
    latest = null;
    hint.hidden = true;
    svg.style.cursor = 'grab';
  }

  function cancel() {
    if (!held) return false;
    end();
    restore();
    return true;
  }

  window.addEventListener('keydown', (ev) => { if (held && !PASSIVE_KEYS.has(ev.key)) cancel(); }, true);

  return {
    cancel,
    active: () => Boolean(held),
    /**
     * A click on the point `found` (null for a click elsewhere); the second of two quick ones picks it up.
     * @param {{ place: object, piece: string }|null} found
     * @returns {boolean} whether it was picked up
     */
    tap(found, ev) {
      const again = found && tapped && ev.timeStamp - tapped.time < DOUBLE_CLICK && Math.hypot(ev.clientX - tapped.x, ev.clientY - tapped.y) <= SAME_SPOT;
      tapped = found && !again ? { time: ev.timeStamp, x: ev.clientX, y: ev.clientY } : null;
      if (again) start(found.place, found.piece, ev);
      return Boolean(again);
    },
    move(ev) {
      latest = ev;
      frame ||= requestAnimationFrame(follow);
    },
    /** Puts it down where the click is. */
    put(ev) {
      latest = ev;
      cancelAnimationFrame(frame);
      follow();
      const { preview, base, piece, place } = held;
      end();
      // A click where it was changes nothing, not even by placing the drawing by hand.
      if (preview === base) restore();
      else store.commit(preview, { piece, pipe: null, point: place });
    },
    /** Lets go when the sheet or the selection is no longer what it was picked up from. */
    check() {
      if (held && (store.state !== held.state || store.selection !== held.selection)) end();
    },
  };
}
