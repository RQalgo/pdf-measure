// What stands round the selected point or pipe on the sheet (docs/ISOMETRIC.md section 6): the arrows that pipes are
// pulled out with, the small choice of its fitting, and the length box of a pipe just pulled. None of it is in a download.

import { setFitting, setLength } from '../model.js';
import { COS30, STEPS } from '../layout.js';
import { icon } from '../../ui/icons.js';
import { el, iconButton } from './dom.js';
import { parseLength } from './numbers.js';

const NS = 'http://www.w3.org/2000/svg';
/** Sizes on screen, in pixels, at any zoom. */
const RADIUS = 14;
const OUT = 42;
const FURTHER = 17;
const EDGE = RADIUS + 3;
const DIAGONAL = new Set(['NE', 'SE', 'SW', 'NW']);

const END_CHOICES = {
  '': ['endNone', 'Nothing here'], Start: ['endNone', 'Nothing here'], Pump: ['pump', 'Pump here'], Tank: ['tank', 'Tank here'],
  Fitting: ['endFitting', 'Fitting here'],
};
const WORDS = { corner: { 90: '90\u00b0', 45: '45\u00b0', None: 'Not a bend' }, tee: { Tee: 'Tee', None: 'None' } };

/** The way a direction runs on the sheet, one long. */
export function sheetWay(direction) {
  const [x, y] = [STEPS[direction][0] * COS30, STEPS[direction][1] / 2];
  const length = Math.hypot(x, y);
  return [x / length, y / length];
}

const gap = ([px, py], [ax, ay], [bx, by]) => {
  const [dx, dy] = [bx - ax, by - ay];
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(px - ax - t * dx, py - ay - t * dy);
};
const apart = ([ax, ay], [bx, by]) => Math.hypot(ax - bx, ay - by);
const within = (value, low, high) => Math.max(low, Math.min(Math.max(low, high), value));

/**
 * Where the arrows go, in screen pixels: each out along its direction, further where it would lie on a pipe or on another
 * arrow, a little to the side if that is not enough, and always inside the window.
 */
function arrange(anchor, directions, lines, width, height) {
  const placed = [];
  for (const direction of directions) {
    const [ux, uy] = sheetWay(direction);
    const at = (turn, out) => {
      const [c, s] = [Math.cos(turn), Math.sin(turn)];
      return [within(anchor[0] + (ux * c - uy * s) * out, EDGE, width - EDGE), within(anchor[1] + (ux * s + uy * c) * out, EDGE, height - EDGE)];
    };
    const room = (p) => Math.min(
      ...lines.map(([a, b]) => gap(p, a, b) - RADIUS - 3),
      ...placed.map((other) => apart(p, other.point) - 2 * RADIUS - 3),
      apart(p, anchor) - RADIUS - 8,
    );
    let best = null;
    for (const turn of [0, 0.3, -0.3, 0.6, -0.6]) {
      for (let k = 0; k < 4 && !(best?.room >= 0); k++) {
        const point = at(turn, OUT + k * FURTHER);
        const free = room(point);
        if (!best || free > best.room) best = { point, room: free };
      }
    }
    placed.push({ direction, point: best.point });
  }
  return placed;
}

function svgNode(tag, attributes = {}, children = []) {
  const node = document.createElementNS(NS, tag);
  for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, value);
  node.append(...children);
  return node;
}

function arrowNode({ direction, point }, scale, shift) {
  const [ux, uy] = sheetWay(direction);
  const at = (along, across) => `${(ux * along - uy * across).toFixed(1)} ${(uy * along + ux * across).toFixed(1)}`;
  const title = svgNode('title');
  title.textContent = 'Pull out a pipe';
  const [x, y] = [(point[0] - shift[0]) / scale, (point[1] - shift[1]) / scale];
  return svgNode('g', { class: `pull-arrow${DIAGONAL.has(direction) ? ' half' : ''}`, 'data-direction': direction, transform: `translate(${x} ${y}) scale(${1 / scale})` }, [
    svgNode('g', { class: 'fade' }, [
      title, svgNode('circle', { r: RADIUS }),
      svgNode('path', { d: `M${at(-6.5, 0)}L${at(6.5, 0)}M${at(1.5, -5)}L${at(6.5, 0)}L${at(1.5, 5)}` }),
    ]),
  ]);
}

/**
 * @param {{ container: HTMLElement, layer: SVGGElement, store: ReturnType<typeof import('./store.js').createStore>,
 *   toast: ReturnType<typeof import('../../ui/toast.js').createToast>, redraw: () => void }} deps
 *   `redraw` asks the stage to draw its overlay again
 */
export function createPull({ container, layer, store, toast, redraw }) {
  const popup = el('div', { class: 'fit-pop', role: 'group', 'aria-label': 'Fitting', hidden: true });
  container.append(popup);
  /** The arrows on screen, and what they were drawn for, so they only change when that does. */
  let arrows = [];
  let drawnFor = '';
  let shownFor = '';
  /** The length box of the pipe just pulled. */
  let box = null;

  function hide() {
    if (drawnFor) layer.replaceChildren();
    arrows = [];
    drawnFor = '';
    shownFor = '';
    popup.hidden = true;
  }

  function choose(place, value) {
    const out = setFitting(store.state, place, value);
    if (out.message) toast.info(out.message);
    else store.commit(out.state);
    if (out.note) toast.info(out.note, { timeout: 8000 });
  }

  function fillPopup(place, fitting) {
    const ends = fitting.type === 'end' || fitting.type === 'start';
    popup.classList.toggle('words', !ends);
    popup.replaceChildren(...fitting.choices.map((value) => {
      const pressed = fitting.value === value;
      if (ends) {
        const [name, label] = END_CHOICES[value];
        return iconButton(name, label, () => choose(place, value), { pressed, key: `fit:${value}` });
      }
      return el('button', {
        type: 'button', class: 'fit-word', 'aria-pressed': String(pressed), 'data-key': `fit:${value}`, text: WORDS[fitting.type][value],
        on: { click: () => choose(place, value) },
      });
    }));
  }

  /** Beside the point, where it covers no arrow and as little of the pipes as can be. */
  function placePopup(anchor, lines, width, height) {
    popup.hidden = false;
    const { offsetWidth: w, offsetHeight: h } = popup;
    const spots = [];
    for (const out of [24, 60, 96, 132]) {
      spots.push([out, out], [-w - out, out], [out, -h - out], [-w - out, -h - out], [out, -h / 2], [-w - out, -h / 2], [-w / 2, out], [-w / 2, -h - out]);
    }
    let best = null;
    for (const [dx, dy] of spots) {
      const [x, y] = [within(anchor[0] + dx, 4, width - w - 4), within(anchor[1] + dy, 4, height - h - 4)];
      const covers = (p, r) => p[0] > x - r && p[0] < x + w + r && p[1] > y - r && p[1] < y + h + r;
      // Near counts too: a choice far from its point reads as another's.
      let cost = arrows.filter((a) => covers(a.point, RADIUS)).length * 100 + (covers(anchor, 8) ? 1000 : 0) + Math.hypot(dx + w / 2, dy + h / 2) / 4;
      for (const [a, b] of lines) for (let t = 0; t <= 1; t += 0.05) if (covers([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], 2)) cost += 1;
      if (!best || cost < best.cost) best = { x, y, cost };
    }
    popup.style.left = `${best.x}px`;
    popup.style.top = `${best.y}px`;
  }

  /**
   * Draws the arrows and the pop-up of the selected thing, or takes them away.
   * @param {null|{ place: object, anchor: number[], directions: string[], fitting: object|null, lines: number[][][],
   *   scale: number, shift: number[], width: number, height: number }} view `anchor` and `lines` in screen pixels
   */
  function draw(view) {
    if (box || !view) {
      hide();
      return;
    }
    const { place, anchor, directions, fitting, lines, scale, shift, width, height } = view;
    const key = JSON.stringify([place, directions, anchor.map(Math.round), scale, width, height]);
    if (key !== drawnFor) {
      arrows = arrange(anchor, directions, lines, width, height);
      // Only what is newly selected fades in; zooming and Shift just move and change it.
      const fresh = JSON.stringify(place) !== shownFor;
      layer.classList.toggle('fresh', fresh);
      layer.replaceChildren(...arrows.map((a) => arrowNode(a, scale, shift)));
      drawnFor = key;
      shownFor = JSON.stringify(place);
    }
    if (!fitting) {
      popup.hidden = true;
      return;
    }
    const what = JSON.stringify([place, fitting]);
    if (popup.dataset.for !== what) {
      const focused = popup.contains(document.activeElement) && document.activeElement.getAttribute('data-key');
      fillPopup(place, fitting);
      popup.dataset.for = what;
      if (focused) popup.querySelector(`[data-key="${focused}"]`)?.focus();
    }
    placePopup(anchor, lines, width, height);
  }

  // ---------------------------------------------------------------- the length box

  function closeBox() {
    if (!box) return;
    const { node } = box;
    box = null;
    node.remove();
    redraw();
  }

  /** Takes what is in the box; the pipe and its length are one step of undo. */
  function take(fromKey) {
    if (!box) return;
    const { pipe, state, input } = box;
    const { value, error } = parseLength(input.value);
    if (error) {
      toast.info(error);
      // Enter on a length that is none leaves the box open to be put right.
      if (fromKey) return;
    }
    closeBox();
    if (!error && value !== null && store.state === state) store.amend(setLength(state, pipe, value));
  }

  /** Opens the box at the end `at` of the pipe just added. `point` gives where that is, in screen pixels. */
  function ask(pipe, point) {
    closeBox();
    const input = el('input', {
      class: 'in', 'aria-label': 'Length of the new pipe, metres', placeholder: '?', inputmode: 'decimal', autocomplete: 'off', spellcheck: 'false',
    });
    const node = el('span', { class: 'with-unit pull-box' }, [input, el('span', { class: 'unit', 'aria-hidden': 'true', text: 'm' })]);
    container.append(node);
    box = { pipe, state: store.state, input, node, point };
    input.addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter') {
        ev.preventDefault();
        take(true);
      } else if (ev.key === 'Escape') {
        ev.preventDefault();
        const made = box.state;
        closeBox();
        if (store.state === made) store.undo();
      }
    });
    input.addEventListener('blur', () => take(false));
    hide();
    placeBox();
    input.focus();
    redraw();
  }

  /** Keeps the box by its point; it goes when the sheet is no longer the one it was opened on. */
  function placeBox() {
    if (!box) return;
    if (box.state !== store.state) {
      closeBox();
      return;
    }
    const point = box.point();
    if (!point) return;
    const { clientWidth: width, clientHeight: height } = container;
    box.node.style.left = `${within(point[0] + 12, 4, width - box.node.offsetWidth - 4)}px`;
    // Below the point, as the names of points stand above theirs.
    box.node.style.top = `${within(point[1] + 10, 4, height - box.node.offsetHeight - 4)}px`;
  }

  return {
    draw, ask, placeBox,
    boxOpen: () => Boolean(box),
    /** The direction of the arrow under a point in screen pixels, or null. */
    arrowAt: (point) => arrows.find((a) => apart(a.point, point) <= RADIUS)?.direction ?? null,
  };
}
