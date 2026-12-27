// What the tools that click points on the drawing have in common (trace, quick measure, setting a scale): following the
// pointer, snapping and the Shift lock, the marks at the pointer, the label beside it, and telling a double-click from two clicks.
//
// The tool keeps its own points and draws its own lines. It starts the picker in `activate`, stops it in `deactivate`,
// and hands it every pointer event.

import { constrain } from '../core/constrain.js';
import { distance } from '../core/geometry.js';
import { svg } from '../view/overlay.js';
import { SNAP_RADIUS_PX } from './manager.js';

const DUPLICATE_PX = 4; // a press this close (on screen) to the one before, soon after it, is the second half of a double-click
const DOUBLE_CLICK_MS = 500;
const LABEL_OFFSET_PX = 18;

/**
 * @param {{ layer: string, z: number, draw: (g: SVGGElement) => void,
 *   from: () => { from: {x:number,y:number}|null, prev?: {x:number,y:number}|null },
 *   snapOptions?: () => object, corners?: boolean, paused?: () => boolean }} options
 *   `layer`, `z`, `draw`: the overlay layer of the tool; `from`: the point the next one is measured from, and the one before it;
 *   `corners`: a locked direction may end on a corner of a route; `paused`: no preview while true
 */
export function createPointPicker({ layer, z, draw, from, snapOptions = () => ({}), corners = false, paused = () => false }) {
  let ctx = null;
  let stageEl = null;
  /** Last pointer state: { screen, shift, hit }, or null while the pointer is off the stage. */
  let cursor = null;
  let preview = null;
  /** Raw pointer position and time of the last press, to recognise the second press of a double-click. */
  let lastPress = null;
  let cleanups = [];

  const radiusPt = () => SNAP_RADIUS_PX / ctx.viewport.scale;
  const query = (pt) => ctx.snap.query(pt, radiusPt(), { enabled: true, ...snapOptions() });

  /** Where a click at the pointer puts a point. */
  function point() {
    return constrain({
      ...from(),
      cursor: ctx.viewport.toPage(cursor.screen),
      hit: cursor.hit,
      shift: cursor.shift,
      query,
      radiusPt: radiusPt(),
      corners: corners ? (pt) => ctx.snap.routeCorners(pt, radiusPt(), { enabled: true, ...snapOptions() }) : null,
    });
  }

  function refresh({ requery = false } = {}) {
    if (!cursor || paused()) preview = null;
    else {
      if (requery) cursor.hit = query(ctx.viewport.toPage(cursor.screen));
      preview = point();
    }
    ctx.overlay.invalidate(layer);
  }

  return {
    /** Where the pointer is on screen, or null while it is off the stage. */
    get screen() { return cursor?.screen ?? null; },
    /** The point a click would give, or null. */
    get preview() { return preview; },
    point,
    refresh,

    start(context) {
      ctx = context;
      stageEl = ctx.overlay.root.parentElement;
      stageEl.style.cursor = 'crosshair';
      ctx.overlay.addLayer(layer, draw, { z });
      const on = (target, type, fn) => {
        target.addEventListener(type, fn);
        cleanups.push(() => target.removeEventListener(type, fn));
      };
      on(stageEl, 'contextmenu', (ev) => ev.preventDefault());
      on(stageEl, 'pointerleave', () => {
        cursor = null;
        refresh();
      });
      // Shift is read from the event, never remembered: a key released while another tool was active must not stick.
      const shiftChanged = (ev) => {
        if (ev.key !== 'Shift' || !cursor) return;
        cursor.shift = ev.shiftKey;
        refresh();
      };
      on(window, 'keydown', shiftChanged);
      on(window, 'keyup', shiftChanged);
      on(window, 'blur', () => {
        if (cursor) cursor.shift = false;
      });
      cleanups.push(ctx.viewport.on('change', () => refresh({ requery: true })));
    },

    /** Something to undo when the picker stops, such as a store subscription of the tool. */
    whenStopped(fn) {
      cleanups.push(fn);
    },

    stop() {
      cursor = null;
      preview = null;
      lastPress = null;
      for (const fn of cleanups) fn();
      cleanups = [];
      ctx.overlay.removeLayer(layer);
      stageEl.style.cursor = '';
      ctx.status.hint('');
    },

    /** Takes over where the pointer is from a pointer event of the tool manager. */
    follow(e) {
      cursor = { screen: e.screen, shift: e.shift, hit: e.snap };
    },

    /** Forgets the pointer until it moves again, for when the page changes under it. */
    forget() {
      cursor = null;
    },

    /**
     * Whether this press is the second one of a double-click. Judged by where the pointer really was and when, not by where
     * the point ended up: Shift or a snap can put a point far from the pointer. To be asked once for every press.
     */
    isRepeat(e) {
      const previous = lastPress;
      lastPress = { screen: e.screen, time: e.original?.timeStamp ?? performance.now() };
      return !!previous && lastPress.time - previous.time < DOUBLE_CLICK_MS && distance(previous.screen, e.screen) < DUPLICATE_PX;
    },

    /** A square at a snapped point, a diamond while the direction is locked. */
    drawMarks(g) {
      const { x, y } = ctx.viewport.toScreen(preview);
      if (preview.snapped) {
        const square = { x: x - 6, y: y - 6, width: 12, height: 12, fill: 'none' };
        svg('rect', { ...square, stroke: '#ffffff', 'stroke-width': 4 }, g);
        svg('rect', { ...square, stroke: '#111827', 'stroke-width': 1.6 }, g);
      }
      if (preview.locked) {
        const diamond = { d: `M${x} ${y - 9}L${x + 9} ${y}L${x} ${y + 9}L${x - 9} ${y}Z`, fill: 'none' };
        svg('path', { ...diamond, stroke: '#ffffff', 'stroke-width': 4 }, g);
        svg('path', { ...diamond, stroke: '#111827', 'stroke-width': 1.4 }, g);
      }
    },

    /** Puts a label (`drawLabel`) below and right of the pointer, or on the other side near the edge of the stage. */
    placeLabel(label) {
      const at = cursor.screen;
      const dx = LABEL_OFFSET_PX + label.width / 2;
      const dy = LABEL_OFFSET_PX + label.height / 2;
      const right = at.x + dx + label.width / 2 <= ctx.viewport.stageWidth - 4;
      const below = at.y + dy + label.height / 2 <= ctx.viewport.stageHeight - 4;
      label.moveTo(right ? at.x + dx : at.x - dx, below ? at.y + dy : at.y - dy);
    },
  };
}
