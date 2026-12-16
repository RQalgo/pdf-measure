// A dialog opened by a click on the drawing must not appear while the mouse button is still down. The rest of the click
// (the mouse-up, the click itself, and the focus change the browser makes on mouse-down) would otherwise land on the dialog,
// take the focus off its field, and could even hit its backdrop. `afterRelease()` waits until the press is over.

let down = false;
/** Where and when the last press began, if it was on the drawing. A press on a button or in another dialog gives null. */
let last = null;
const set = (value) => () => { down = value; };
if (typeof window !== 'undefined') {
  window.addEventListener('pointerdown', (ev) => {
    down = true;
    const onDrawing = ev.target instanceof Element && ev.target.closest('#stage');
    last = onDrawing ? { x: ev.clientX, y: ev.clientY, time: performance.now() } : null;
  }, true);
  for (const type of ['pointerup', 'pointercancel']) window.addEventListener(type, set(false), true);
  window.addEventListener('blur', set(false));
}

/** Resolves at once when no button is down, else just after the click that ends the press has been delivered. */
export function afterRelease() {
  if (!down) return Promise.resolve();
  return new Promise((resolve) => {
    const done = () => {
      window.removeEventListener('pointerup', done, true);
      window.removeEventListener('pointercancel', done, true);
      setTimeout(resolve, 0);
    };
    window.addEventListener('pointerup', done, true);
    window.addEventListener('pointercancel', done, true);
  });
}

const GUARD_MS = 500;
const GUARD_PX = 40;

/**
 * Call right after a dialog opens, and call the function it returns when the dialog closes. If a click on the drawing opened
 * it, presses near that click are swallowed for half a second: the second half of a double-click would otherwise land on the
 * dialog, its backdrop or its Cancel button, take the focus off the field, or cancel the pick without a word. Keys and
 * presses elsewhere are not affected, nor are dialogs opened from a button or from another dialog.
 */
export function guardOpeningClick() {
  if (!last || performance.now() - last.time > 1000) return () => {};
  const at = last;
  const until = performance.now() + GUARD_MS;
  const types = ['pointerdown', 'pointerup', 'mousedown', 'mouseup', 'click', 'dblclick'];
  const swallow = (ev) => {
    if (performance.now() > until) {
      for (const type of types) window.removeEventListener(type, swallow, true);
      return;
    }
    if (Math.hypot(ev.clientX - at.x, ev.clientY - at.y) > GUARD_PX) return;
    ev.preventDefault(); // a prevented mousedown does not move the focus
    ev.stopImmediatePropagation();
  };
  for (const type of types) window.addEventListener(type, swallow, true);
  const stop = () => { for (const type of types) window.removeEventListener(type, swallow, true); };
  setTimeout(stop, GUARD_MS + 50);
  return stop; // call when the dialog closes, so a press after that is never swallowed
}
