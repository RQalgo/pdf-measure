// The sheet on screen: zoom and pan, the soft block of colour under every route, the round handles, and the two drags
// (moving a block, joining an end). The bands and handles are of the screen only; downloads are drawn from the sheet alone.

import { componentOf, dragPiece, freeze, join, pieceOf, sheetOf, tidy } from '../model.js';
import { itemNode } from '../draw-svg.js';
import { wheelFactor } from '../../view/wheel.js';
import { iconButton, el } from './dom.js';
import { blockColors } from './colors.js';

const NS = 'http://www.w3.org/2000/svg';
const PAD = 16;
const [SCALE_MIN, SCALE_MAX] = [0.25, 8];
/** Distances on screen, in pixels. */
const HANDLE = { full: 5.5, small: 3, reach: 10 };
/** The radius of a pump and of a fitting on the sheet, in grid squares. */
const SYMBOL = { Pump: 0.65, Fitting: 0.45, LargeFitting: 0.8 };
const BAND = { width: 14, reach: 9 };
const TARGET_REACH = 12;
const DRAG_FROM = 4;

function svgNode(tag, attributes = {}) {
  const node = document.createElementNS(NS, tag);
  for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, value);
  return node;
}

/** The nearest point of the segment to p: how far, and how far along from a (0 to 1). */
function nearest(p, a, b) {
  const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
  const length = dx * dx + dy * dy;
  const t = length ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / length)) : 0;
  return { t, distance: Math.hypot(p[0] - a[0] - dx * t, p[1] - a[1] - dy * t) };
}

/**
 * @param {{ container: HTMLElement, store: ReturnType<typeof import('./store.js').createStore>,
 *   toast: ReturnType<typeof import('../../ui/toast.js').createToast>,
 *   onJoined: (riser: string|null) => void }} deps
 */
export function createStage({ container, store, toast, onJoined }) {
  const svg = svgNode('svg', { class: 'iso-canvas' });
  const view = svgNode('g', { class: 'view' });
  const layers = Object.fromEntries(['paper', 'bands', 'drawing', 'table', 'overlay'].map((name) => [name, svgNode('g', { class: `iso-${name}` })]));
  view.append(...Object.values(layers));
  svg.append(view);
  const zoom = el('div', { class: 'zoom-controls iso-zoom' }, [
    iconButton('plus', 'Zoom in', () => zoomAt(1.25)),
    iconButton('minus', 'Zoom out', () => zoomAt(0.8)),
    iconButton('fit', 'Fit the sheet', () => { manual = false; place(); }),
    iconButton('tidy', 'Tidy: back to the automatic drawing', () => tidyUp()),
  ]);
  container.append(svg, zoom);

  function tidyUp() {
    const { placed, pieces } = store.state;
    manual = false;
    if (placed || pieces.some((p) => p.pipes.some((pipe) => pipe.squares !== null))) store.commit(tidy(store.state));
    else {
      place();
      toast.info('The drawing is the automatic one already.');
    }
  }

  let manual = false;
  let scale = 1;
  let shift = [0, 0];
  let hovered = null;
  /** The handle under the pointer, as "piece:end". */
  let over = null;
  /** What the pointer is doing. */
  let drag = null;
  let cache = { state: null, result: null };
  let shown = null;

  /** The sheet of the state on screen, made once. */
  function current() {
    if (cache.state !== store.state) cache = { state: store.state, result: sheetOf(store.state) };
    return cache.result;
  }

  function place() {
    const { width, height } = svg.getBoundingClientRect();
    if (!manual && width && height) {
      const page = current().sheet;
      scale = Math.max(SCALE_MIN, Math.min((width - 2 * PAD) / page.width, (height - 2 * PAD) / page.height));
      shift = [(width - page.width * scale) / 2, (height - page.height * scale) / 2];
    }
    view.setAttribute('transform', `translate(${shift[0]} ${shift[1]}) scale(${scale})`);
    if (shown) drawOverlay(shown);
  }

  function zoomAt(factor, point) {
    const { width, height } = svg.getBoundingClientRect();
    const [x, y] = point ?? [width / 2, height / 2];
    const next = Math.max(SCALE_MIN, Math.min(SCALE_MAX, scale * factor));
    shift = [x - ((x - shift[0]) * next) / scale, y - ((y - shift[1]) * next) / scale];
    scale = next;
    manual = true;
    place();
  }

  // ---------------------------------------------------------------- drawing

  const items = (list) => list.map((item) => itemNode(document, item));

  function drawBands({ state, result }) {
    const colors = blockColors(state);
    const paths = new Map(state.pieces.map((p) => [p.id, '']));
    for (const { piece, a, b } of result.pipes) paths.set(piece, `${paths.get(piece)}M${a[0]} ${a[1]}L${b[0]} ${b[1]}`);
    const selected = store.selection?.piece;
    layers.bands.replaceChildren(...state.pieces.map((piece) => svgNode('path', {
      class: ['band', piece.kind, piece.id === selected && 'selected', piece.id === hovered && 'hover'].filter(Boolean).join(' '),
      d: paths.get(piece.id), stroke: colors.get(piece.id), 'data-piece': piece.id,
    })));
  }

  /** The symbol at an end of a piece, or null. */
  function symbolAt(state, id, end) {
    const piece = pieceOf(state, id);
    if (end === 'start') return !piece.from && piece.start !== 'Start' ? piece.start : null;
    const word = piece.pipes.at(-1).end;
    if (word === 'Fitting') return state.pieces[0] === piece ? 'LargeFitting' : 'Fitting';
    return word === 'Pump' || word === 'Tank' ? word : null;
  }

  /**
   * A handle is a small ring at a plain end. It is full size where it is being used: under the pointer, on the selected
   * route, and where a dragged end can go. Round a pump or fitting it is always an unfilled ring, so the symbol is seen.
   */
  function handleNode({ state, result }, h) {
    const id = `${h.piece}:${h.end}`;
    const joining = drag?.mode === 'join' && !drag.own.has(h.piece) && (h.end === 'start' || result.pieces.find((p) => p.id === h.piece).end.free);
    const full = joining || id === over || store.selection?.piece === h.piece;
    const symbol = symbolAt(state, h.piece, h.end);
    let radius = (full ? HANDLE.full : HANDLE.small) / scale;
    // A tank is far bigger than a handle, so its end keeps the small ring, unfilled.
    if (symbol) radius = symbol === 'Tank' ? radius : SYMBOL[symbol] * result.sheet.square + 2 / scale;
    return svgNode('circle', {
      class: `handle${full ? ' full' : ''}${symbol ? ' round' : ''}`, cx: h.point[0], cy: h.point[1], r: radius,
      'data-piece': h.piece, 'data-end': h.end,
    });
  }

  /** Where the handles are: every free end, and both ends of the selected route. */
  function handles({ state, result }) {
    const selected = store.selection?.piece;
    return result.pieces.flatMap((piece) => ['start', 'end']
      .filter((end) => piece[end].free || (piece.id === selected && piece.kind === 'route'))
      .map((end) => ({ piece: piece.id, end, point: piece[end].point })))
      .filter((h) => pieceOf(state, h.piece));
  }

  function drawOverlay(picture) {
    const nodes = [];
    const pipe = store.selection?.pipe && picture.result.pipes.find((p) => p.id === store.selection.pipe);
    if (pipe) nodes.push(svgNode('line', { class: 'sel-pipe', x1: pipe.a[0], y1: pipe.a[1], x2: pipe.b[0], y2: pipe.b[1] }));
    if (drag?.mode !== 'move') {
      for (const h of handles(picture)) nodes.push(handleNode(picture, h));
    }
    if (drag?.mode === 'join') {
      const from = drag.from;
      const to = drag.target?.point ?? drag.pointer;
      nodes.push(svgNode('line', { class: 'rubber', x1: from[0], y1: from[1], x2: to[0], y2: to[1] }));
      if (drag.target) nodes.push(svgNode('circle', { class: 'target', cx: to[0], cy: to[1], r: 9 / scale }));
    }
    layers.overlay.replaceChildren(...nodes);
  }

  /** Draws a picture; during a drag only what moves. */
  function draw(picture, { moving = false } = {}) {
    const { sheet } = picture.result;
    const sameGrid = shown && shown.result.sheet.square === sheet.square
      && String(shown.result.sheet.origin) === String(sheet.origin);
    if (!moving || !sameGrid) layers.paper.replaceChildren(...items(sheet.items.slice(0, sheet.under)));
    layers.drawing.replaceChildren(...items(sheet.items.slice(sheet.under, sheet.over)));
    if (!moving) layers.table.replaceChildren(...items(sheet.items.slice(sheet.over)));
    shown = picture;
    drawBands(picture);
    drawOverlay(picture);
  }

  function render() {
    if (drag) return;
    const empty = !store.state.pieces.length;
    container.classList.toggle('empty', empty);
    svg.toggleAttribute('hidden', empty);
    zoom.hidden = empty;
    if (empty) {
      shown = null;
      manual = false;
      for (const layer of Object.values(layers)) layer.replaceChildren();
      return;
    }
    if (hovered && !pieceOf(store.state, hovered)) hovered = null;
    draw({ state: store.state, result: current() });
    place();
  }

  // ---------------------------------------------------------------- hits

  function sheetPoint(ev) {
    const rect = svg.getBoundingClientRect();
    return [(ev.clientX - rect.left - shift[0]) / scale, (ev.clientY - rect.top - shift[1]) / scale];
  }

  function handleAt(point) {
    const all = handles(shown).map((h) => ({ ...h, distance: Math.hypot(h.point[0] - point[0], h.point[1] - point[1]) * scale }))
      .filter((h) => h.distance <= HANDLE.reach)
      .sort((a, b) => a.distance - b.distance || (b.piece === store.selection?.piece) - (a.piece === store.selection?.piece));
    return all[0] ?? null;
  }

  /** The pipe whose block is under the point. */
  function pipeAt(point) {
    let best = null;
    for (const pipe of shown.result.pipes) {
      const distance = nearest(point, pipe.a, pipe.b).distance * scale;
      if (distance <= BAND.reach && (!best || distance < best.distance)) best = { ...pipe, distance };
    }
    return best;
  }

  /** The place a dragged end would join: the nearest one the model accepts, or why the nearest one is refused. */
  function joinTarget(point) {
    const { state, result } = shown;
    const { own } = drag;
    const found = [];
    const reach = (at) => Math.hypot(at[0] - point[0], at[1] - point[1]) * scale;
    for (const piece of result.pieces) {
      if (own.has(piece.id) || !piece.start.free) continue;
      found.push({ to: { piece: piece.id, at: 'start' }, point: piece.start.point, distance: reach(piece.start.point) });
    }
    for (const pipe of result.pipes) {
      if (own.has(pipe.piece)) continue;
      found.push({ to: { pipe: pipe.id, at: 'end' }, point: pipe.b, distance: reach(pipe.b) });
    }
    const near = found.filter((f) => f.distance <= TARGET_REACH).sort((a, b) => a.distance - b.distance);
    // Along a pipe only away from its ends.
    for (const pipe of result.pipes) {
      if (own.has(pipe.piece)) continue;
      const { t, distance } = nearest(point, pipe.a, pipe.b);
      if (distance * scale > BAND.reach) continue;
      const at = Math.max(0.05, Math.min(0.95, t));
      near.push({ to: { pipe: pipe.id, at }, point: [0, 1].map((k) => pipe.a[k] + (pipe.b[k] - pipe.a[k]) * at), distance: distance * scale });
    }
    let refused = null;
    for (const candidate of near) {
      // Trying a join costs a layout, so each place is tried once in a drag (along a pipe: each tenth of it).
      const key = `${candidate.to.piece ?? candidate.to.pipe}:${candidate.to.at === 'end' ? 'end' : Math.round(candidate.to.at * 10)}`;
      if (!drag.tried.has(key)) drag.tried.set(key, join(state, drag.piece, drag.end, candidate.to));
      const out = drag.tried.get(key);
      if (!out.message) return { target: { ...candidate, out }, refused: null };
      refused ??= out.message;
    }
    return { target: null, refused };
  }

  // ---------------------------------------------------------------- pointer

  svg.addEventListener('pointerdown', (ev) => {
    if (drag || (ev.button !== 0 && ev.button !== 1) || !shown) return;
    ev.preventDefault();
    // A field being typed in is taken over first, so the drag starts from what it says.
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    if (shown.state !== store.state) render();
    const point = sheetPoint(ev);
    const start = { x: ev.clientX, y: ev.clientY, pointer: point, moved: false, id: ev.pointerId, state: store.state, tried: new Map() };
    const handle = ev.button === 0 && handleAt(point);
    const pipe = ev.button === 0 && !handle && pipeAt(point);
    if (handle) drag = { ...start, mode: 'press-handle', piece: handle.piece, end: handle.end, from: handle.point };
    else if (pipe) drag = { ...start, mode: 'press', piece: pipe.piece, pipe: pipe.id };
    else drag = { ...start, mode: 'pan', shift: [...shift], deselect: ev.button === 0 };
    svg.setPointerCapture(ev.pointerId);
  });

  let frame = 0;
  let latest = null;

  svg.addEventListener('pointermove', (ev) => {
    if (!drag) return hover(ev);
    latest = ev;
    drag.moved ||= Math.hypot(ev.clientX - drag.x, ev.clientY - drag.y) > DRAG_FROM;
    if (drag.moved) frame ||= requestAnimationFrame(follow);
  });

  function hover(ev) {
    if (!shown) return;
    const point = sheetPoint(ev);
    const handle = handleAt(point);
    const piece = handle ? null : pipeAt(point)?.piece ?? null;
    svg.style.cursor = handle ? 'crosshair' : piece ? 'move' : 'grab';
    const id = handle ? `${handle.piece}:${handle.end}` : null;
    if (id !== over) {
      over = id;
      drawOverlay(shown);
    }
    if (piece === hovered) return;
    hovered = piece;
    for (const band of layers.bands.children) band.classList.toggle('hover', band.dataset.piece === piece);
  }

  /** One step of a drag, once per frame at most. */
  function follow() {
    frame = 0;
    if (!drag || !latest) return;
    if (drag.mode === 'pan') {
      manual = true;
      shift = [drag.shift[0] + latest.clientX - drag.x, drag.shift[1] + latest.clientY - drag.y];
      place();
      svg.style.cursor = 'grabbing';
      return;
    }
    if (drag.mode === 'press-handle') {
      drag.mode = 'join';
      drag.own = new Set(componentOf(shown.state, pieceOf(shown.state, drag.piece)).map((p) => p.id));
    }
    if (drag.mode === 'press') startMove();
    const point = sheetPoint(latest);
    if (drag.mode === 'join') {
      drag.pointer = point;
      Object.assign(drag, joinTarget(point));
      drawOverlay(shown);
      return;
    }
    const { grid } = drag.sheetBefore;
    const delta = [Math.round((point[0] - drag.start[0]) / grid.x), Math.round((point[1] - drag.start[1]) / grid.y)];
    if (String(delta) === String(drag.delta)) return;
    drag.delta = delta;
    drag.preview = dragPiece(drag.base, drag.piece, delta);
    draw({ state: drag.preview, result: sheetOf(drag.preview, { follow: drag.sheetBefore.sheet }) }, { moving: true });
  }

  function startMove() {
    // A frozen drawing looks as the one on screen does, so what is on screen serves as the picture from before.
    const sheetBefore = current();
    const base = freeze(store.state, sheetBefore.sheet);
    Object.assign(drag, { mode: 'move', base, sheetBefore, start: drag.pointer, delta: [0, 0], preview: base });
    hovered = drag.piece;
    draw({ state: base, result: sheetBefore }, { moving: true });
  }

  /** Ends the drag without doing anything. */
  function cancel() {
    if (!drag) return false;
    cancelAnimationFrame(frame);
    frame = 0;
    if (svg.hasPointerCapture(drag.id)) svg.releasePointerCapture(drag.id);
    drag = null;
    shown = null;
    render();
    return true;
  }

  svg.addEventListener('pointerup', (ev) => {
    if (!drag || ev.pointerId !== drag.id) return;
    latest = ev;
    if (drag.moved) {
      cancelAnimationFrame(frame);
      follow();
    }
    const done = drag;
    cancel();
    // Something else, such as routes arriving from PDF Measure, changed the sheet during the drag: the drag is dropped.
    if (done.state !== store.state) return;
    if (done.mode === 'pan') {
      if (!done.moved && done.deselect && store.selection) store.select(null);
    } else if (done.mode === 'press') {
      // The first click takes the block, the next one a pipe of it.
      const again = store.selection?.piece === done.piece && pieceOf(store.state, done.piece).kind === 'route';
      store.select({ piece: done.piece, pipe: again ? done.pipe : null });
    } else if (done.mode === 'press-handle') {
      store.select({ piece: done.piece, pipe: null });
    } else if (done.mode === 'move') {
      if (done.preview !== done.base) store.commit(done.preview, { piece: done.piece, pipe: null });
    } else if (done.target) {
      const { out } = done.target;
      store.commit(out.state, { piece: out.riser ?? done.piece, pipe: null });
      // Among other things, that a pump was left out where its route now starts at a tee.
      if (out.note) toast.info(out.note, { timeout: 9000, keep: true });
      onJoined(out.riser);
    } else if (done.refused) toast.info(done.refused);
  });
  svg.addEventListener('pointercancel', cancel);
  svg.addEventListener('pointerleave', () => {
    if (drag || (!hovered && !over)) return;
    hovered = null;
    over = null;
    if (shown) drawOverlay(shown);
    for (const band of layers.bands.children) band.classList.remove('hover');
  });
  svg.addEventListener('wheel', (ev) => {
    ev.preventDefault();
    const rect = svg.getBoundingClientRect();
    zoomAt(wheelFactor(ev), [ev.clientX - rect.left, ev.clientY - rect.top]);
  }, { passive: false });
  new ResizeObserver(() => { if (shown) place(); }).observe(container);

  return { render, current, cancel };
}
