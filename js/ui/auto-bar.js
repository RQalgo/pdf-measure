// The bar at the top left of the drawing for auto-trace. While one of its tools is on, it says which, has the Safe / Aggressive switch and
// shows progress with a Cancel button. After a trace that stopped at unclear spots it steps through them: they are ringed on the drawing until
// they are cleared, the routes are undone, or the next trace. Nothing of this is saved.

import { svg } from '../view/overlay.js';

const RING_PX = 13;
const SPOT_VIEW_PT = 130; // how much of the drawing around a spot is shown
const COLOR = '#d9480f';

const LEVELS = [
  { bold: false, label: 'Safe', title: 'Stops where it is not sure, and marks the spot' },
  { bold: true, label: 'Aggressive', title: 'Takes the best guess where it is not sure. Check the result' },
];

/**
 * @param {{ stageEl: HTMLElement, store: ReturnType<typeof import('../core/store.js').createStore>,
 *           overlay: ReturnType<typeof import('../view/overlay.js').createOverlay>, viewport: ReturnType<typeof import('../view/viewport.js').createViewport> }} deps
 */
export function createAutoBar({ stageEl, store, overlay, viewport }) {
  const el = document.createElement('div');
  el.className = 'auto-bar';
  el.hidden = true;
  stageEl.appendChild(el);
  // The stage would take presses on the bar for clicks on the drawing.
  for (const type of ['pointerdown', 'dblclick', 'wheel', 'contextmenu']) el.addEventListener(type, (ev) => ev.stopPropagation());

  let bold = false; // kept while the page is open
  let title = null; // of the tool that is on
  let work = null; // { text, cancel }
  let marks = null; // { docId, pageIndex, doubts, routeIds }
  let at = -1;

  function button(text, label, run, className = 'btn') {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = className;
    b.textContent = text;
    if (label) {
      b.title = label;
      b.setAttribute('aria-label', label);
    }
    b.addEventListener('click', run);
    return b;
  }
  function words(text, className) {
    const span = document.createElement('span');
    span.className = className;
    span.textContent = text;
    return span;
  }

  const here = () => marks && store.activeDocId === marks.docId && store.activePageIndex === marks.pageIndex;

  function show() {
    const parts = [];
    if (title) {
      parts.push(words(title, 'auto-title'));
      const group = document.createElement('div');
      group.className = 'auto-levels';
      group.setAttribute('role', 'group');
      group.setAttribute('aria-label', 'Where the drawing is unclear');
      for (const level of LEVELS) {
        const b = button(level.label, '', () => {
          bold = level.bold;
          show();
        });
        b.title = level.title;
        b.setAttribute('aria-pressed', String(bold === level.bold));
        b.disabled = !!work;
        group.appendChild(b);
      }
      parts.push(group);
      if (work) {
        const busy = words(work.text, 'auto-busy');
        busy.setAttribute('role', 'status');
        parts.push(busy, button('Cancel', '', work.cancel));
      } else parts.push(words('Click a pipe', 'auto-hint'));
    } else if (here()) {
      const n = marks.doubts.length;
      parts.push(words(at < 0 ? (n === 1 ? '1 unclear spot' : `${n} unclear spots`) : `Unclear spot ${at + 1} of ${n}`, 'auto-title'));
      parts.push(button('\u2039', 'Previous spot', () => go(-1), 'btn btn-icon'), button('\u203a', 'Next spot', () => go(1), 'btn btn-icon'));
      parts.push(button('Clear', 'Take the rings away', clear));
    }
    el.replaceChildren(...parts);
    el.hidden = !parts.length;
  }

  function go(step) {
    const n = marks.doubts.length;
    at = at < 0 ? (step > 0 ? 0 : n - 1) : (at + step + n) % n;
    const p = marks.doubts[at];
    viewport.fitRect({ x: p.x - SPOT_VIEW_PT / 2, y: p.y - SPOT_VIEW_PT / 2, width: SPOT_VIEW_PT, height: SPOT_VIEW_PT });
    show();
    overlay.invalidate('auto-marks');
  }

  function clear() {
    marks = null;
    at = -1;
    show();
    overlay.invalidate('auto-marks');
  }

  overlay.addLayer('auto-marks', (g) => {
    if (!here()) return;
    marks.doubts.forEach((p, i) => {
      const s = viewport.toScreen(p);
      const ring = { cx: s.x, cy: s.y, r: RING_PX, fill: 'none' };
      svg('circle', { ...ring, stroke: '#ffffff', 'stroke-width': 5 }, g);
      svg('circle', { ...ring, stroke: COLOR, 'stroke-width': i === at ? 3.5 : 2.2, class: 'auto-mark' }, g);
    });
  }, { z: 25 });

  store.on('page', () => {
    // Undone, or all deleted: the spots mean nothing any more.
    if (here() && !store.activePage().routes.some((r) => marks.routeIds.includes(r.id))) clear();
  });
  store.on('active', show);
  store.on('documents', () => {
    if (marks && !store.getDoc(marks.docId)) clear();
  });

  return {
    /** True for "Aggressive". */
    get bold() {
      return bold;
    },
    /** A tool is on. */
    open(text) {
      title = text;
      work = null;
      show();
    },
    ready() {
      work = null;
      show();
    },
    busy(text, cancel) {
      work = { text, cancel };
      show();
    },
    close() {
      title = null;
      work = null;
      show();
    },
    /** Shows where a finished trace stopped; without such spots the rings of the one before go. */
    review(found) {
      clear();
      if (!found.doubts.length) return;
      marks = found;
      show();
      overlay.invalidate('auto-marks');
    },
  };
}
