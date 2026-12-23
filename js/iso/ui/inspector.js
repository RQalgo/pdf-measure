// The right bar: edits what is selected, and only that.

import {
  addRiser, cut, duplicate, findPipe, freeEnd, insertAfter, insertBefore, mirror, pieceOf, removePiece, renameRoute, reverse,
  riserFloors, setBranch, setDirection, setDn, setEnd, setFloor, setLength, setRouteDn, setSquares, setStart, split, turn,
  unjoin,
} from '../model.js';
import { positionsOf } from '../model-base.js';
import { perUnit } from '../layout.js';
import { DIRECTIONS } from '../pipe-list.js';
import { DN_TYPED_MAX, nearestDn } from '../../core/dn-sizes.js';
import { icon } from '../../ui/icons.js';
import { arrowIcon } from './arrows.js';
import { el, focusKey, iconButton, redraw } from './dom.js';

/** The pad as the directions lie on the sheet. */
const PAD = [['W', 'NW', 'N', 'Up'], ['SW', null, 'NE', null], ['S', 'SE', 'E', 'Down']];
const NAMES = {
  N: 'North', NE: 'North-east', E: 'East', SE: 'South-east', S: 'South', SW: 'South-west', W: 'West', NW: 'North-west', Up: 'Up', Down: 'Down',
};
const ENDS = [
  ['', 'endAuto', 'Automatic'], ['Elbow 90', 'end90', '90\u00b0 elbow'], ['Elbow 45', 'end45', '45\u00b0 elbow'], ['None', 'endNone', 'No fitting'],
  ['Tee', 'endTee', 'Tee'], ['Pump', 'pump', 'Pump'], ['Tank', 'tank', 'Tank'], ['Fitting', 'endFitting', 'Fitting'],
];
const STARTS = [['Start', 'endNone', 'Nothing at the start'], ['Pump', 'pump', 'Pump at the start'], ['Tank', 'tank', 'Tank at the start']];

/**
 * @param {{ container: HTMLElement, store: ReturnType<typeof import('./store.js').createStore>,
 *   actions: ReturnType<typeof import('./actions.js').createActions>,
 *   toast: ReturnType<typeof import('../../ui/toast.js').createToast>, flush: () => void }} deps
 *   `flush` draws the panels now, if that is still due
 */
export function createInspector({ container, store, actions, toast, flush }) {
  const run = actions.run;

  /** A text box that takes its value on Enter or on leaving. Enter goes on to the box of `next`. */
  function field(key, value, { label, apply, next, placeholder, cls = '', mode }) {
    let taken = value;
    const input = el('input', {
      class: `in ${cls}`.trim(), value, placeholder, 'aria-label': label, title: label, 'data-key': key, inputmode: mode,
      autocomplete: 'off', spellcheck: 'false', 'data-shown': value,
    });
    const commit = () => {
      if (input.value === taken) return;
      const typed = input.value;
      taken = typed;
      if (apply(typed) === false) {
        input.value = value;
        taken = value;
      }
    };
    input.addEventListener('change', commit);
    input.addEventListener('keydown', (ev) => {
      if (ev.key !== 'Enter') return;
      ev.preventDefault();
      commit();
      // Enter keeps the focus in this bar, so it is drawn now and the next field is the one that stays.
      flush();
      const after = next && focusKey(container, next);
      if (!after) focusKey(container, key);
    });
    input.addEventListener('focus', () => input.select());
    return input;
  }

  /** Metres as typed; false when it is no length. */
  function applyLength(pipeId) {
    return (text) => {
      const typed = text.trim();
      if (typed && !/^(\d+(\.\d*)?|\.\d+)$/.test(typed)) {
        toast.info(typed.includes(',') ? 'Use a point for decimals, for example 3.2.' : 'Enter a length in metres, for example 3.2.');
        return false;
      }
      run(setLength, pipeId, typed ? Number(typed) : null);
      return true;
    };
  }

  /** A DN as typed, taken to the nearest standard size. */
  function dnFrom(text) {
    const typed = text.trim();
    if (!typed) return { size: null };
    const n = /^\d+$/.test(typed) ? Number(typed) : NaN;
    const size = n > DN_TYPED_MAX && n <= 2400 ? n : nearestDn(n);
    if (!size) {
      toast.info('Enter a DN, for example 100.');
      return null;
    }
    if (size !== n) toast.info(`DN ${n} is not a standard size, so DN ${size} is used.`);
    return { size };
  }

  /** A box with its unit inside it. */
  const withUnit = (unit, input) => el('span', { class: `with-unit ${unit === 'DN' ? 'before' : 'after'}` },
    [input, el('span', { class: 'unit', 'aria-hidden': 'true', text: unit })]);

  const dnField = (key, value, label, apply, next, placeholder) => withUnit('DN', field(key, value ?? '', {
    label, next, placeholder, mode: 'numeric', cls: 'dn',
    apply: (text) => {
      const read = dnFrom(text);
      if (!read) return false;
      apply(read.size);
      return true;
    },
  }));

  const lengthField = (pipe, label, next) => withUnit('m', field(`length:${pipe.id}`, pipe.length === null ? '' : String(pipe.length), {
    label, next, mode: 'decimal', cls: 'length', apply: applyLength(pipe.id),
  }));

  const row = (cls, ...children) => el('div', { class: cls }, children);

  function floorSelect(piece) {
    const { floors } = store.state;
    const select = el('select', { class: 'in', 'aria-label': 'Floor', title: 'Floor', 'data-key': 'floor' }, [
      el('option', { value: '', text: 'No floor' }),
      ...[...floors].reverse().map((f) => el('option', { value: f.id, text: f.name })),
      el('option', { value: 'new', text: 'New floor' }),
    ]);
    select.value = piece.floor ?? '';
    select.addEventListener('change', () => {
      run(setFloor, piece.id, select.value === 'new' ? { new: '' } : select.value || null);
    });
    return select;
  }

  function route(piece) {
    const sizes = new Set(piece.pipes.map((p) => p.dn));
    const one = sizes.size === 1 ? piece.pipes[0].dn : null;
    const name = field('name', piece.name, {
      label: 'Route name', cls: 'heading',
      apply: (text) => {
        if (!text.trim()) return false;
        run(renameRoute, piece.id, text);
        return true;
      },
    });
    const tools = row('tools',
      iconButton('turnLeft', 'Turn a quarter left', () => run(turn, piece.id, -1)),
      iconButton('turnRight', 'Turn a quarter right', () => run(turn, piece.id, 1)),
      iconButton('mirror', 'Mirror', () => run(mirror, piece.id)),
      iconButton('reverse', 'Reverse the flow', () => run(reverse, piece.id)),
      iconButton('duplicate', 'Duplicate', () => {
        const out = run(duplicate, piece.id);
        if (out) store.select({ piece: out.pieces.at(-1).id, pipe: null });
      }),
      piece.from ? iconButton('unjoin', 'Unjoin', () => run(unjoin, piece.id)) : null,
      freeEnd(store.state, piece) ? iconButton('riser', 'Add a riser at the end', () => run(addRiser, piece.id)) : null,
      iconButton('trash', 'Remove the route', () => run(removePiece, piece.id), { cls: 'danger' }));
    const start = piece.from ? null : row('choices', ...STARTS.map(([value, name_, label]) => iconButton(name_, label,
      () => run(setStart, piece.id, value), { pressed: piece.start === value, key: `start:${value}` })));
    const pipes = piece.pipes.map((pipe, i) => row('pipe-line',
      iconButton(arrowIcon(pipe.direction), `Pipe ${i + 1}, ${NAMES[pipe.direction]}`,
        () => store.select({ piece: piece.id, pipe: pipe.id }), { key: `pipe:${pipe.id}` }),
      lengthField(pipe, `Length of pipe ${i + 1}, metres`, `dn:${pipe.id}`),
      dnField(`dn:${pipe.id}`, pipe.dn, `DN of pipe ${i + 1}`, (size) => run(setDn, pipe.id, size),
        piece.pipes[i + 1] && `length:${piece.pipes[i + 1].id}`)));
    return [
      name,
      row('pair', floorSelect(piece), dnField('dn-all', one, 'DN of all pipes', (size) => run(setRouteDn, piece.id, size), null,
        sizes.size > 1 ? 'mixed' : null)),
      tools,
      start,
      row('pipe-list', ...pipes),
    ];
  }

  /** Minus and plus on the drawn length, which leaves the metres alone. */
  function drawnLength(pipe, key) {
    const now = () => pipe.squares ?? (positionsOf(store.state).get(pipe.id).steps / perUnit(pipe.direction) || 1);
    return row('drawn', el('span', { class: 'drawn-name', text: 'Drawn', title: 'How long the pipe is drawn; its metres stay' }),
      iconButton('minus', 'Draw it shorter', () => run(setSquares, pipe.id, now() - 1), { key: `${key}:shorter` }),
      iconButton('plus', 'Draw it longer', () => run(setSquares, pipe.id, now() + 1), { key: `${key}:longer` }));
  }

  function pipePanel(piece, pipe) {
    const dirButton = (direction) => iconButton(arrowIcon(direction), NAMES[direction], () => run(setDirection, pipe.id, direction),
      { pressed: pipe.direction === direction, key: `dir:${direction}` });
    const pad = row('pad', ...PAD.flat().map((d) => (d ? dirButton(d) : el('span'))));
    const tee = pipe.end.startsWith('Tee');
    let branch = null;
    if (tee) {
      branch = el('select', { class: 'in', 'aria-label': 'Branch direction', title: 'Branch direction', 'data-key': 'branch' }, [
        el('option', { value: '', text: 'Branch: as joined' }),
        ...DIRECTIONS.map((d) => el('option', { value: d, text: `Branch: ${NAMES[d].toLowerCase()}` })),
      ]);
      branch.value = pipe.branch;
      branch.addEventListener('change', () => run(setBranch, pipe.id, branch.value));
    }
    const back = el('button', { type: 'button', class: 'back', 'data-key': 'back', on: { click: () => store.select({ piece: piece.id, pipe: null }) } },
      [icon('back'), el('span', { text: piece.name })]);
    /** After a new pipe appears, it is the one to edit. */
    const add = (action, offset) => () => {
      const out = run(action, pipe.id);
      if (!out) return;
      const found = findPipe(out, pipe.id);
      store.select({ piece: piece.id, pipe: found.piece.pipes[found.index + offset].id });
    };
    return [
      back,
      pad,
      row('pair', lengthField(pipe, 'Length, metres', `dn:${pipe.id}`), dnField(`dn:${pipe.id}`, pipe.dn, 'DN', (size) => run(setDn, pipe.id, size))),
      el('div', { class: 'caption', text: 'End' }),
      el('div', { class: 'ends', role: 'group', 'aria-label': 'End' }, ENDS.map(([value, name, label]) => iconButton(name, label,
        () => run(setEnd, pipe.id, value), { pressed: tee ? value === 'Tee' : pipe.end === value, key: `end:${value}` }))),
      branch,
      drawnLength(pipe, pipe.id),
      row('tools',
        iconButton('insertBefore', 'New pipe before', add(insertBefore, -1)),
        iconButton('insertAfter', 'New pipe after', add(insertAfter, 1)),
        iconButton('split', 'Split in two', add(split, -1)),
        iconButton('cut', 'Cut the route after this pipe', () => run(cut, pipe.id)),
        iconButton('trash', 'Delete the pipe', () => actions.remove(), { cls: 'danger' })),
    ];
  }

  function riser(piece) {
    const floorName = (id) => store.state.floors.find((f) => f.id === id)?.name ?? '?';
    const { from, to } = riserFloors(store.state, piece);
    return [
      el('h2', { class: 'riser-title', text: 'Riser' }),
      row('from-to', el('span', { text: floorName(from) }), icon('to'), el('span', { text: floorName(to) })),
      ...piece.pipes.map((pipe, i) => row('riser-part',
        row('pair',
          lengthField(pipe, 'Riser length, metres', `dn:${pipe.id}`),
          dnField(`dn:${pipe.id}`, pipe.dn, 'DN', (size) => run(setDn, pipe.id, size),
            piece.pipes[i + 1] && `length:${piece.pipes[i + 1].id}`)),
        drawnLength(pipe, pipe.id))),
      row('tools', iconButton('trash', 'Remove the riser', () => run(removePiece, piece.id), { cls: 'danger' })),
    ];
  }

  function content() {
    const sel = store.selection;
    if (!sel) return [el('p', { class: 'quiet', text: 'Select a route, pipe or riser' })];
    const piece = pieceOf(store.state, sel.piece);
    if (piece.kind === 'riser') return riser(piece);
    return sel.pipe ? pipePanel(piece, findPipe(store.state, sel.pipe).pipe) : route(piece);
  }

  /** What was shown last, so the focus and the scrolling are kept only for the same thing. */
  let subject = '';

  function render() {
    const now = `${store.selection?.piece}/${store.selection?.pipe}`;
    if (now !== subject) {
      container.replaceChildren();
      subject = now;
    }
    redraw(container, ...content());
  }

  return {
    render,
    focusLength(pipeId) { focusKey(container, `length:${pipeId}`); },
  };
}
