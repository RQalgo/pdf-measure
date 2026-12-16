// A dialog opened by a click on the drawing must not appear while the mouse button is still down. The rest of the click
// (the mouse-up, the click itself, and the focus change the browser makes on mouse-down) would otherwise land on the dialog,
// take the focus off its field, and could even hit its backdrop. `afterRelease()` waits until the press is over.

let down = false;
const set = (value) => () => { down = value; };
if (typeof window !== 'undefined') {
  window.addEventListener('pointerdown', set(true), true);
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
