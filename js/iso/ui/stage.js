// The sheet on screen: zoom and pan, the soft block of colour under every route, the round handles, the three drags
// (moving a block, moving an end, moving a label) and picking a point for the table or a split. The bands, handles and
// marks are of the screen only; downloads are drawn from the sheet alone.

import { componentOf, detach, dragPiece, findPipe, freeze, moveEnd, moveLabel, pieceOf, pointOf, setPath, sheetOf, splitRoute, tidy } from '../model.js';
import { itemNode } from '../draw-svg.js';
import { labelBox } from '../sheet.js';
import { wheelFactor } from '../../view/wheel.js';
import { iconButton, el } from './dom.js';
import { metresOf } from './numbers.js';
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
/** How near, in pixels, the pointer takes a point when picking, and a corner when splitting. */
const PICK_REACH = 14;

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
 *   onLength: (pipeId: string) => void, onMode: () => void }} deps
 *   `onLength` asks for the length field of a pipe to be made ready; `onMode` says that picking began or ended
 */
export function createStage({ container, store, toast, onLength, onMode }) {
  const svg = svgNode('svg', { class: 'iso-canvas' });
  const view = svgNode('g', { class: 'view' });
  const layers = Object.fromEntries(['paper', 'bands', 'chosen', 'drawing', 'table', 'overlay'].map((name) => [name, svgNode('g', { class: `iso-${name}` })]));
  view.append(...Object.values(layers));
  svg.append(view);
  const zoom = el('div', { class: 'zoom-controls iso-zoom' }, [
    iconButton('plus', 'Zoom in', () => zoomAt(1.25)),
    iconButton('minus', 'Zoom out', () => zoomAt(0.8)),
    iconButton('fit', 'Fit the sheet', () => { manual = false; place(); }),
    iconButton('tidy', 'Tidy: back to the automatic drawing', () => tidyUp()),
  ]);
  const hint = el('div', { class: 'iso-hint', role: 'status', hidden: true });
  const tip = el('div', { class: 'iso-tip', hidden: true });
  container.append(svg, hint, tip, zoom);

  function tidyUp() {
    const { placed, pieces, labels } = store.state;
    manual = false;
    if (placed || Object.keys(labels).length || pieces.some((p) => p.pipes.some((pipe) => pipe.squares !== null))) store.commit(tidy(store.state));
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
  /** The key of the label under the pointer. */
  let overLabel = null;
  /** The pipe that the right bar points at. */
  let marked = null;
  /** @type {{ kind: 'path', from: object|null }|{ kind: 'split', piece: string }|null} */
  let picking = null;
  /** The point that a click would take while picking. */
  let spot = null;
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
    layers.bands.replaceChildren(...state.pieces.filter((piece) => paths.get(piece.id)).map((piece) => svgNode('path', {
      class: ['band', piece.kind, store.isSelected(piece.id) && 'selected', piece.id === hovered && 'hover'].filter(Boolean).join(' '),
      d: paths.get(piece.id), stroke: colors.get(piece.id), 'data-piece': piece.id,
    })));
  }

  /** The symbol at an end of a piece, or null. */
  function symbolAt(state, id, end) {
    const piece = pieceOf(state, id);
    if (end === 'start') return piece.from || piece.start === 'Start' ? null : piece.start === 'Pump' && piece.startSet ? 'Set' : piece.start;
    const word = piece.pipes.at(-1).end;
    // A set of pumps is round its manifold, where the handle is a plain ring.
    if (word === 'Pump' && piece.pipes.at(-1).set) return 'Set';
    if (word === 'Fitting') return state.pieces[0] === piece ? 'LargeFitting' : 'Fitting';
    return word === 'Pump' || word === 'Tank' ? word : null;
  }

  /**
   * A handle is a small ring at a plain end. It is full size where it is being used: under the pointer, on the selected
   * piece, and where a dragged end can go. Round a pump or fitting it is always an unfilled ring, so the symbol is seen.
   */
  function handleNode({ state, result }, h) {
    const id = `${h.piece}:${h.end}`;
    const joining = drag?.mode === 'join' && !drag.own.has(h.piece) && (h.end === 'start' || result.pieces.find((p) => p.id === h.piece).end.free);
    const full = joining || id === over || store.isSelected(h.piece);
    const symbol = symbolAt(state, h.piece, h.end);
    let radius = (full ? HANDLE.full : HANDLE.small) / scale;
    // A tank is far bigger than a handle, so its end keeps the small ring, unfilled.
    if (symbol) radius = SYMBOL[symbol] ? SYMBOL[symbol] * result.sheet.square + 2 / scale : radius;
    return svgNode('circle', {
      class: `handle${full ? ' full' : ''}${symbol ? ' round' : ''}`, cx: h.point[0], cy: h.point[1], r: radius,
      'data-piece': h.piece, 'data-end': h.end,
    });
  }

  /**
   * Where the handles are: every free end, and both ends of the selected piece and of the one under the pointer. Where
   * two meet, the selected piece's is the last, so it lies on top.
   */
  function handles({ state, result }) {
    const selected = (id) => store.isSelected(id);
    const rank = (h) => (selected(h.piece) ? 2 : h.piece === hovered ? 1 : 0);
    return result.pieces.flatMap((piece) => ['start', 'end']
      .filter((end) => piece[end].free || selected(piece.id) || piece.id === hovered)
      .map((end) => ({ piece: piece.id, end, point: piece[end].point })))
      .filter((h) => pieceOf(state, h.piece))
      .sort((a, b) => rank(a) - rank(b));
  }

  /** Where a place is on the sheet, or null when its pipe doesn't show. */
  function pointOfPlace(result, { pipe, at }) {
    const found = result.pipes.find((p) => p.id === pipe);
    return found ? found[at === 'end' ? 'b' : 'a'] : null;
  }

  /** The A and B of the two ends of the table. */
  function pathMarks({ state, result }) {
    const chosen = picking?.kind === 'path' ? [picking.from] : [state.path?.from, state.path?.to];
    return chosen.flatMap((place, i) => {
      const point = place && pointOfPlace(result, place);
      if (!point) return [];
      // Below and left of the point: the names of points stand above them.
      const [x, y] = [point[0] - 11 / scale, point[1] + 11 / scale];
      const letter = svgNode('text', { class: 'mark-letter', x, y: y + 3.6 / scale, 'font-size': 10.5 / scale });
      letter.textContent = 'AB'[i];
      return [svgNode('circle', { class: 'mark', cx: x, cy: y, r: 8 / scale, 'data-mark': 'AB'[i] }), letter];
    });
  }

  function drawOverlay(picture) {
    const nodes = [];
    const id = marked ?? store.selection?.pipe;
    const pipe = id && picture.result.pipes.find((p) => p.id === id);
    // The mark lies under the drawing, so the pipe and its arrow stay as sharp on it.
    layers.chosen.replaceChildren(...(pipe ? [svgNode('line', { class: 'sel-pipe', x1: pipe.a[0], y1: pipe.a[1], x2: pipe.b[0], y2: pipe.b[1] })] : []));
    if (drag?.mode !== 'move' && !picking) {
      for (const h of handles(picture)) nodes.push(handleNode(picture, h));
    }
    if (drag?.mode === 'join') {
      const from = drag.from;
      const to = drag.target?.point ?? drag.pointer;
      nodes.push(svgNode('line', { class: 'rubber', x1: from[0], y1: from[1], x2: to[0], y2: to[1] }));
      if (drag.target) nodes.push(svgNode('circle', { class: 'target', cx: to[0], cy: to[1], r: 9 / scale }));
    }
    if (drag?.mode !== 'move') nodes.push(...pathMarks(picture));
    const box = drag?.mode === 'label' ? drag.box : picture.result.sheet.labels.find((l) => l.key === overLabel)?.box;
    if (box) nodes.push(svgNode('rect', { class: 'label-box', x: box.left - 1.5, y: box.top - 1, width: box.right - box.left + 3, height: box.bottom - box.top + 2, rx: 2 }));
    if (spot) nodes.push(svgNode('circle', { class: 'target spot', cx: spot.point[0], cy: spot.point[1], r: 7 / scale }));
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
    if (marked && !current().pipes.some((p) => p.id === marked)) marked = null;
    spot = null;
    tip.hidden = true;
    // Splitting is of the selected route: it ends when that is no longer the one, or is gone or hidden.
    if (picking?.kind === 'split' && (store.selection?.piece !== picking.piece || !current().pieces.some((p) => p.id === picking.piece))) stopPicking();
    if (picking?.from && !pointOfPlace(current(), picking.from)) stopPicking();
    const empty = !store.state.pieces.length;
    container.classList.toggle('empty', empty);
    svg.toggleAttribute('hidden', empty);
    zoom.hidden = empty;
    if (empty) {
      stopPicking();
      shown = null;
      manual = false;
      for (const layer of Object.values(layers)) layer.replaceChildren();
      return;
    }
    if (hovered && !current().pieces.some((p) => p.id === hovered)) hovered = null;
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

  /** The label under the point, with the piece it belongs to. */
  function labelAt(point) {
    const [x, y] = point;
    const slack = 1.5;
    const found = shown.result.sheet.labels.find(({ box }) => x >= box.left - slack && x <= box.right + slack
      && y >= box.top - slack && y <= box.bottom + slack);
    if (!found) return null;
    // Its pipe may be a hidden one: a point of the table's path where what shows begins.
    return { ...found, piece: findPipe(shown.state, found.key.split(':')[0]).piece.id };
  }

  /** Moves a dragged label: its text and outline only, the rest is placed round it when it is let go. */
  function dragLabel(point) {
    const { sheet } = shown.result;
    const { box } = drag.label;
    const centre = [(box.left + box.right) / 2 + point[0] - drag.start[0], (box.top + box.bottom) / 2 + point[1] - drag.start[1]];
    drag.box = labelBox(centre, box.right - box.left, box.bottom - box.top, sheet.area);
    for (let k = drag.label.parts[0]; k < drag.label.parts[1]; k++) {
      layers.drawing.children[k].setAttribute('transform', `translate(${drag.box.left - box.left} ${drag.box.top - box.top})`);
    }
    drawOverlay(shown);
  }

  /** The place of a label that was let go, kept in grid squares from what it belongs to. */
  function dropLabel({ label, box }) {
    const { square } = current().sheet;
    const offset = [(box.left + box.right) / 2 - label.at[0], (box.top + box.bottom) / 2 - label.at[1]]
      .map((d) => Math.round((d / square) * 1000) / 1000);
    store.commit(moveLabel(store.state, label.key, offset));
  }

  /**
   * What a dragged end may go to: the pieces that are not of its own part once it is off what it was joined to, and
   * which of their starts are free then.
   */
  function reachable(state, pieceId, end) {
    const piece = pieceOf(state, pieceId);
    const joined = end === 'start' ? Boolean(piece.from) : state.pieces.some((p) => p.from?.pipe === piece.pipes.at(-1).id);
    const off = joined ? detach(state, pieceId, end).state : state;
    // The far end of a riser that a join made takes the riser with it: it is the route's start that moves.
    const mover = pieceOf(off, pieceId) ?? pieceOf(off, piece.madeFor);
    const own = new Set([pieceId, ...componentOf(off, mover).map((p) => p.id)]);
    const starts = new Set(off.pieces.filter((p) => !p.from && !own.has(p.id)).map((p) => p.id));
    return { joined, own, starts };
  }

  /** The place a dragged end would go to: the nearest one the model accepts, or why the nearest one is refused. */
  function joinTarget(point) {
    const { state, result } = shown;
    const { own, starts } = drag;
    const reach = (at) => Math.hypot(at[0] - point[0], at[1] - point[1]) * scale;
    // Let go about where it was, a joined end stays.
    if (drag.joined && reach(drag.from) <= TARGET_REACH) return { target: null, refused: null, back: true };
    const found = [];
    for (const piece of result.pieces) {
      if (starts.has(piece.id)) found.push({ to: { piece: piece.id, at: 'start' }, point: piece.start.point, distance: reach(piece.start.point) });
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
      if (!drag.tried.has(key)) drag.tried.set(key, moveEnd(state, drag.piece, drag.end, candidate.to));
      const out = drag.tried.get(key);
      if (!out.message) return { target: { ...candidate, out }, refused: null, back: false };
      refused ??= out.message;
    }
    return { target: null, refused, back: false };
  }

  // ---------------------------------------------------------------- picking

  const HINTS = { from: 'Click the start of the table', to: 'Click the end of the table' };

  function showHint() {
    hint.hidden = !picking;
    if (!picking) return;
    hint.textContent = picking.kind === 'split' ? `Click where to split ${pieceOf(store.state, picking.piece).name}`
      : HINTS[picking.from ? 'to' : 'from'];
  }

  function stopPicking() {
    if (!picking) return false;
    picking = null;
    spot = null;
    tip.hidden = true;
    svg.style.cursor = 'grab';
    showHint();
    onMode();
    return true;
  }

  /** Starts picking the ends of the table or where to split; asked for the same again, it stops. */
  function pick(next) {
    cancel();
    const same = picking?.kind === next.kind;
    stopPicking();
    if (!same) {
      picking = next;
      hovered = null;
      over = null;
      overLabel = null;
      for (const band of layers.bands.children) band.classList.remove('hover');
      showHint();
      onMode();
    }
    if (shown) drawOverlay(shown);
  }

  /**
   * The end, corner or tee under the pointer. Where several pieces meet, it is taken as the own start of the one that was
   * joined last, so that it goes along when that one is moved.
   */
  function placeAt(point) {
    const { state, result } = shown;
    const all = [
      ...result.pieces.map((p) => ({ pipe: pieceOf(state, p.id).pipes[0].id, at: 'start', point: p.start.point, piece: p.id })),
      ...result.pipes.map((p) => ({ pipe: p.id, at: 'end', point: p.b, piece: p.piece })),
    ].map((c) => ({ ...c, distance: Math.hypot(c.point[0] - point[0], c.point[1] - point[1]) * scale }))
      .filter((c) => c.distance <= PICK_REACH)
      .sort((a, b) => a.distance - b.distance);
    if (!all.length) return null;
    const meeting = pointOf(state, all[0]);
    const order = (c) => (c.at === 'start' && pieceOf(state, c.piece).from ? state.pieces.findIndex((p) => p.id === c.piece) : -1);
    return all.filter((c) => pointOf(state, c) === meeting).sort((a, b) => order(b) - order(a))[0];
  }

  /** Where the route being split would be cut under the pointer, with the state after it; null off the route. */
  function cutAt(point) {
    const pipes = shown.result.pipes.filter((p) => p.piece === picking.piece);
    const off = (at) => Math.hypot(at[0] - point[0], at[1] - point[1]) * scale;
    const [corner] = pipes.slice(0, -1).filter((p) => off(p.b) <= PICK_REACH).sort((a, b) => off(a.b) - off(b.b));
    let found = corner && { pipe: corner.id, at: 'end', point: corner.b };
    if (!found) {
      let best = BAND.reach * 1.5;
      for (const p of pipes) {
        const { t, distance } = nearest(point, p.a, p.b);
        if (distance * scale > best) continue;
        best = distance * scale;
        found = { pipe: p.id, at: t, point: [0, 1].map((k) => p.a[k] + (p.b[k] - p.a[k]) * t) };
      }
    }
    if (!found) return null;
    const out = splitRoute(shown.state, found.pipe, found.at);
    return out.message ? null : { ...found, out };
  }

  function pickHover(ev) {
    const point = sheetPoint(ev);
    spot = picking.kind === 'split' ? cutAt(point) : placeAt(point);
    svg.style.cursor = spot ? 'pointer' : 'default';
    tip.hidden = picking.kind !== 'split' || !spot;
    if (!tip.hidden) {
      const parts = [picking.piece, spot.out.route].map((id) => metresOf(pieceOf(spot.out.state, id).pipes));
      tip.textContent = parts.join('  |  ');
      const rect = container.getBoundingClientRect();
      tip.style.left = `${ev.clientX - rect.left}px`;
      tip.style.top = `${ev.clientY - rect.top}px`;
    }
    drawOverlay(shown);
  }

  function take(ev) {
    pickHover(ev);
    if (!spot) return;
    const found = spot;
    if (picking.kind === 'split') {
      const { piece } = picking;
      stopPicking();
      store.commit(found.out.state, { piece, pipe: null });
      return;
    }
    const place = { pipe: found.pipe, at: found.at };
    if (!picking.from) {
      picking.from = place;
      showHint();
      drawOverlay(shown);
      return;
    }
    const out = setPath(store.state, picking.from, place);
    if (out.message) {
      toast.info(out.message);
      return;
    }
    stopPicking();
    store.commit(out.state);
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
    const handle = !picking && ev.button === 0 && handleAt(point);
    // A label wins over the route under it, a handle over a label.
    const label = !picking && ev.button === 0 && !handle && labelAt(point);
    const pipe = !picking && ev.button === 0 && !handle && pipeAt(point);
    // With Shift, Ctrl or Cmd a route is added to the selection or taken out, and nothing is dragged.
    const adding = !picking && ev.button === 0 && (ev.shiftKey || ev.ctrlKey || ev.metaKey);
    const under = adding && (pipeAt(point)?.piece ?? labelAt(point)?.piece ?? handleAt(point)?.piece);
    if (adding) drag = { ...start, mode: 'add', piece: under ?? null };
    else if (picking && ev.button === 0) drag = { ...start, mode: 'pick', shift: [...shift] };
    else if (label) drag = { ...start, mode: 'press-label', label, start: point, piece: pipe?.piece ?? label.piece, pipe: pipe?.id ?? null };
    else if (handle) drag = { ...start, mode: 'press-handle', piece: handle.piece, end: handle.end, from: handle.point };
    else if (pipe) drag = { ...start, mode: 'press', piece: pipe.piece, pipe: pipe.id };
    else drag = { ...start, mode: 'pan', shift: [...shift], deselect: ev.button === 0 };
    svg.setPointerCapture(ev.pointerId);
  });

  let frame = 0;
  let latest = null;

  svg.addEventListener('pointermove', (ev) => {
    if (!drag) return picking ? shown && pickHover(ev) : hover(ev);
    latest = ev;
    drag.moved ||= Math.hypot(ev.clientX - drag.x, ev.clientY - drag.y) > DRAG_FROM;
    if (drag.moved) frame ||= requestAnimationFrame(follow);
  });

  function hover(ev) {
    if (!shown) return;
    const point = sheetPoint(ev);
    const handle = handleAt(point);
    const label = handle ? null : labelAt(point);
    const piece = handle || label ? null : pipeAt(point)?.piece ?? null;
    svg.style.cursor = handle ? 'crosshair' : label || piece ? 'move' : 'grab';
    const key = label?.key ?? null;
    const id = handle ? `${handle.piece}:${handle.end}` : null;
    // On a handle the piece stays the one under the pointer, or the handle of a joined end would go as it is reached.
    const under = handle ? handle.piece : piece;
    if (id === over && under === hovered && key === overLabel) return;
    overLabel = key;
    over = id;
    hovered = under;
    for (const band of layers.bands.children) band.classList.toggle('hover', band.dataset.piece === under);
    drawOverlay(shown);
  }

  /** One step of a drag, once per frame at most. */
  function follow() {
    frame = 0;
    if (!drag || !latest || drag.mode === 'add') return;
    // A drag while picking pans.
    if (drag.mode === 'pick') Object.assign(drag, { mode: 'pan', deselect: false });
    if (drag.mode === 'pan') {
      manual = true;
      shift = [drag.shift[0] + latest.clientX - drag.x, drag.shift[1] + latest.clientY - drag.y];
      place();
      svg.style.cursor = 'grabbing';
      return;
    }
    if (drag.mode === 'press-handle') {
      drag.mode = 'join';
      Object.assign(drag, reachable(shown.state, drag.piece, drag.end));
    }
    if (drag.mode === 'press') startMove();
    const point = sheetPoint(latest);
    if (drag.mode === 'press-label') drag.mode = 'label';
    if (drag.mode === 'label') {
      dragLabel(point);
      return;
    }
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

  /** Stops picking or ends a drag without doing anything. */
  function escape() {
    return cancel() || stopPicking();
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
    if (done.mode === 'add') {
      if (done.piece) store.toggle(done.piece);
    } else if (done.mode === 'pick') take(ev);
    else if (done.mode === 'pan') {
      if (!done.moved && done.deselect && store.selection) store.select(null);
    } else if (done.mode === 'label') {
      dropLabel(done);
    } else if (done.mode === 'press' || done.mode === 'press-label') {
      // The first click takes the block, the next one a pipe of it.
      const again = done.pipe && store.selection?.piece === done.piece && pieceOf(store.state, done.piece).kind === 'route';
      store.select({ piece: done.piece, pipe: again ? done.pipe : null });
      if (again) onLength(done.pipe);
    } else if (done.mode === 'press-handle') {
      store.select({ piece: done.piece, pipe: null });
    } else if (done.mode === 'move') {
      if (done.preview !== done.base) store.commit(done.preview, { piece: done.piece, pipe: null });
    } else if (done.target) {
      const { out } = done.target;
      // Only a riser whose length nothing says is to be looked at.
      const ask = out.riser && !out.riserKnown ? out.riser : null;
      store.commit(out.state, { piece: ask ?? moved(out.state, done), pipe: null });
      // Among other things, that a pump was left out where its route now starts at a tee.
      if (out.note) toast.info(out.note, { timeout: 9000, keep: true });
      if (ask) onLength(pieceOf(out.state, ask).pipes[0].id);
    } else if (done.refused) toast.info(done.refused);
    else if (done.joined && !done.back && done.moved) comeOff(done, sheetPoint(ev));
  });

  /** The piece that stands for the dragged one afterwards. */
  const moved = (state, done) => (pieceOf(state, done.piece) ? done.piece : pieceOf(done.state, done.piece).madeFor);

  /** A joined end let go on empty paper comes off there. */
  function comeOff(done, point) {
    const { grid } = current();
    const shiftBy = [Math.round((point[0] - done.from[0]) / grid.x), Math.round((point[1] - done.from[1]) / grid.y)];
    const out = moveEnd(store.state, done.piece, done.end, null, shiftBy);
    store.commit(out.state, { piece: moved(out.state, done), pipe: null });
    if (out.note) toast.info(out.note, { timeout: 9000, keep: true });
  }
  // On a Mac, Ctrl and a click would also open the menu.
  svg.addEventListener('contextmenu', (ev) => { if (ev.ctrlKey) ev.preventDefault(); });
  svg.addEventListener('pointercancel', cancel);
  svg.addEventListener('pointerleave', () => {
    if (!drag && spot) {
      spot = null;
      tip.hidden = true;
      drawOverlay(shown);
    }
    if (drag || (!hovered && !over && !overLabel)) return;
    hovered = null;
    over = null;
    overLabel = null;
    if (shown) drawOverlay(shown);
    for (const band of layers.bands.children) band.classList.remove('hover');
  });
  svg.addEventListener('wheel', (ev) => {
    ev.preventDefault();
    const rect = svg.getBoundingClientRect();
    zoomAt(wheelFactor(ev), [ev.clientX - rect.left, ev.clientY - rect.top]);
  }, { passive: false });
  new ResizeObserver(() => { if (shown) place(); }).observe(container);

  return {
    render, current, cancel, escape, pick,
    /** Before another sheet is shown: nothing under way, and the whole of it in view. */
    fresh() {
      cancel();
      stopPicking();
      manual = false;
    },
    /** What is being picked: 'path', 'split' or null. */
    picking: () => picking?.kind ?? null,
    /** Marks a pipe on the sheet while it is pointed at in the right bar. */
    mark(pipeId) {
      if (pipeId === marked) return;
      marked = pipeId;
      if (shown && !drag) drawOverlay(shown);
    },
  };
}
