// Snap interface: a marker at the snap point, the Snap toggle in the top bar, and the status text.
// The snapping engine itself is snap/index.js; this file only shows it and switches it.
//
// The marker follows the pointer while the active tool declares `snaps: true`. Its shape tells the kind:
// square = end, X = crossing or tee, diamond = midline, circle = nearest point on a line.
// Holding Alt switches snapping off while it is held (the manager passes no snap hit then, and the marker hides).

import { SNAP_RADIUS_PX } from '../tools/manager.js';
import { icon } from './icons.js';
import { SNAP_KEY } from './shortcuts.js';
import { svg } from '../view/overlay.js';

const HALF = 6;

const MESSAGES = {
  loading: 'Reading lines…',
  ready: 'Snap ready',
  none: 'No lines to snap to on this page',
  failed: 'Couldn’t read lines on this page. Snapping is off here.',
};

/** Draws the marker shape for a snap kind into `g`, centred on (x, y). */
function drawShape(g, kind, x, y) {
  const h = HALF;
  const shapes = {
    end: () => svg('rect', { x: x - h + 1, y: y - h + 1, width: 2 * h - 2, height: 2 * h - 2 }),
    cross: () => svg('path', { d: `M${x - h} ${y - h}L${x + h} ${y + h}M${x + h} ${y - h}L${x - h} ${y + h}` }),
    mid: () => svg('path', { d: `M${x} ${y - h - 1}L${x + h + 1} ${y}L${x} ${y + h + 1}L${x - h - 1} ${y}Z` }),
    line: () => svg('circle', { cx: x, cy: y, r: h - 1 }),
  };
  for (const cls of ['snap-halo', 'snap-mark']) {
    const el = shapes[kind]();
    el.setAttribute('class', cls);
    g.appendChild(el);
  }
}

/**
 * @param {{ snap: ReturnType<typeof import('../snap/index.js').createSnap>,
 *           tools: ReturnType<typeof import('../tools/manager.js').createToolManager>,
 *           viewport: ReturnType<typeof import('../view/viewport.js').createViewport>,
 *           overlay: ReturnType<typeof import('../view/overlay.js').createOverlay>,
 *           store: ReturnType<typeof import('../core/store.js').createStore>,
 *           stageEl: HTMLElement, toolContainer: HTMLElement, statusBar: HTMLElement }} deps
 */
export function createSnapUi({ snap, tools, viewport, overlay, store, stageEl, toolContainer, statusBar }) {
  let pointer = null; // last pointer position, stage coordinates
  let altHeld = false;
  let hit = null;

  // ---- toggle button
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'btn btn-icon tool';
  button.id = 'btn-snap';
  button.dataset.action = 'snap';
  button.appendChild(icon('snap'));
  button.addEventListener('click', toggle);
  toolContainer.appendChild(button);

  // ---- status text, placed before the hint at the right of the bar
  const text = document.createElement('span');
  text.className = 'status-item';
  text.id = 'status-snap';
  statusBar.insertBefore(text, statusBar.querySelector('.status-hint'));

  function toggle() {
    snap.enabled = !snap.enabled;
  }

  function refreshControls() {
    const on = snap.enabled;
    button.setAttribute('aria-pressed', String(on));
    const label = `Snap to drawing lines: ${on ? 'on' : 'off'} (${SNAP_KEY.toUpperCase()})`;
    button.setAttribute('aria-label', label);
    button.title = `${label}. Hold Alt to snap off while you hold it.`;
    text.textContent = !store.activeDoc() ? '' : !on ? 'Snap off' : MESSAGES[snap.status];
  }

  function requery() {
    const wanted = pointer && !altHeld && tools.active && tools.active.snaps === true;
    hit = wanted ? snap.query(viewport.toPage(pointer), SNAP_RADIUS_PX / viewport.scale, { enabled: true, ...(tools.active.snapOptions?.() ?? {}) }) : null;
    overlay.invalidate('snap');
  }

  overlay.addLayer('snap', (g) => {
    if (!hit) return;
    const p = viewport.toScreen(hit);
    const group = svg('g', { 'data-kind': hit.kind }, g);
    drawShape(group, hit.kind, p.x, p.y);
  }, { z: 90 });

  const screenOf = (ev) => {
    const r = stageEl.getBoundingClientRect();
    return { x: ev.clientX - r.left, y: ev.clientY - r.top };
  };
  stageEl.addEventListener('pointermove', (ev) => {
    pointer = screenOf(ev);
    requery();
  });
  stageEl.addEventListener('pointerleave', () => {
    pointer = null;
    requery();
  });

  document.addEventListener('keydown', (ev) => {
    if (ev.key === 'Alt' && !altHeld) {
      altHeld = true;
      requery();
    }
  });
  document.addEventListener('keyup', (ev) => {
    if (ev.key !== 'Alt') return;
    altHeld = false;
    ev.preventDefault(); // keeps the browser menu from taking the focus when Alt is released
    requery();
  });
  window.addEventListener('blur', () => {
    altHeld = false;
    requery();
  });

  tools.addShortcut(SNAP_KEY, toggle);
  for (const event of ['status', 'enabled']) snap.on(event, () => {
    refreshControls();
    requery();
  });
  tools.on('change', requery);
  viewport.on('change', requery);
  for (const event of ['active', 'documents']) store.on(event, refreshControls);
  refreshControls();

  return {
    button,
    text,
    /** The snap hit the marker shows now, or null. */
    get hit() {
      return hit;
    },
  };
}
