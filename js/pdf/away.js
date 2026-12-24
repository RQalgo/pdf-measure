// Gives memory back while the tab is not being looked at.
//
// A dense drawing keeps about 1 GB parsed (see release.js). With Isometric gen in a second tab, PDF Measure can sit
// hidden for a long time holding it. After two minutes out of sight the parsed drawings are released; the pictures on
// screen stay, so coming back shows the drawing at once and only the next sharp picture parses again.

export const AWAY_MS = 2 * 60 * 1000;

/**
 * @param {{ release: () => boolean, delay?: number, doc?: Pick<Document, 'visibilityState' | 'addEventListener'>,
 *           setTimer?: typeof setTimeout, clearTimer?: typeof clearTimeout }} deps
 *   `release()` returns false when something is still going on; it is then asked again after another delay.
 */
export function releaseWhenAway({ release, delay = AWAY_MS, doc = document, setTimer = (fn, ms) => setTimeout(fn, ms), clearTimer = (id) => clearTimeout(id) }) {
  let timer = null;
  const away = { delay };
  const wait = () => {
    timer = setTimer(() => {
      timer = null;
      if (!release()) wait();
    }, away.delay);
  };
  doc.addEventListener('visibilitychange', () => {
    if (timer !== null) clearTimer(timer);
    timer = null;
    if (doc.visibilityState === 'hidden') wait();
  });
  return away; // `delay` can be changed; it counts from the next time the tab is hidden
}
