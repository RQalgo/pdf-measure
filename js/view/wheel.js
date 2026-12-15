// Turns wheel events into zoom factors. Pure, so it is unit tested in Node.
//
// Mouse wheels send big steps (a notch is 100 px in Chrome, 3 lines in Firefox); trackpads and
// precision wheels send many small ones. Both go through the same exponential, so a given amount of
// wheel always zooms by the same ratio however it is sliced, and nothing jumps.

const LINE_PX = 33; // one wheel "line" in pixels
const PAGE_PX = 800; // one wheel "page" in pixels
const NOTCH_PX = 100;
export const NOTCH_FACTOR = 1.25; // one mouse-wheel notch zooms by this
const PINCH_GAIN = 5; // Ctrl+wheel is how browsers report trackpad pinch, in smaller numbers
export const MAX_EVENT_PX = 240; // one event never zooms by more than this many pixels' worth

/** Wheel delta in pixels, whatever unit the event used. @param {number} delta @param {number} mode 0 pixels, 1 lines, 2 pages */
export function wheelPixels(delta, mode) {
  return mode === 1 ? delta * LINE_PX : mode === 2 ? delta * PAGE_PX : delta;
}

/**
 * Zoom factor for one wheel event: above 1 zooms in (wheel up, negative deltaY).
 * @param {{ deltaY: number, deltaMode?: number, ctrlKey?: boolean }} ev
 */
export function wheelFactor({ deltaY, deltaMode = 0, ctrlKey = false }) {
  let px = wheelPixels(deltaY, deltaMode) * (ctrlKey ? PINCH_GAIN : 1);
  px = Math.max(-MAX_EVENT_PX, Math.min(MAX_EVENT_PX, px));
  return Math.exp((-px * Math.log(NOTCH_FACTOR)) / NOTCH_PX);
}
