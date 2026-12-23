// The right bar: edits what is selected, and only that.

import {
  addRiser, detach, duplicate, endsOf, freeEnd, mirror, pieceOf, removePiece, renameRoute, reverse, riserFloors, riserHeights,
  riserSpans, setDn, setEndItem, setFloor, setLength, setRouteDn, setSquares, setStart, turn,
} from '../model.js';
import { positionsOf } from '../model-base.js';
import { perUnit } from '../layout.js';
import { MAX_METRES } from '../pipe-list.js';
import { DN_TYPED_MAX, nearestDn } from '../../core/dn-sizes.js';
import { icon } from '../../ui/icons.js';
import { arrowIcon } from './arrows.js';
import { el, focusKey, iconButton, redraw } from './dom.js';
import { short } from './numbers.js';

const NAMES = {
  N: 'North', NE: 'North-east', E: 'East', SE: 'South-east', S: 'South', SW: 'South-west', W: 'West', NW: 'North-west', Up: 'Up', Down: 'Down',
};
/** What can stand at an end: the word the model takes, its icon and its name. */
const STARTS = [['Start', 'endNone', 'Nothing'], ['Pump', 'pump', 'Pump'], ['Tank', 'tank', 'Tank']];
const ENDS = [['', 'endNone', 'Nothing'], ['Pump', 'pump', 'Pump'], ['Tank', 'tank', 'Tank'], ['Fitting', 'endFitting', 'Fitting']];

/**
 * @param {{ container: HTMLElement, store: ReturnType<typeof import('./store.js').createStore>,
 *   actions: ReturnType<typeof import('./actions.js').createActions>,
 *   toast: ReturnType<typeof import('../../ui/toast.js').createToast>,
 *   stage: ReturnType<typeof import('./stage.js').createStage>, flush: () => void }} deps
 *   `flush` draws the panels now, if that is still due
 */
export function createInspector({ container, store, actions, toast, stage, flush }) {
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
      if (Number(typed) > MAX_METRES) {
        toast.info(`A length can be ${MAX_METRES} m at most.`);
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

  // A guessed share of a length is shown as what is found: grey, and gone when one is typed.
  const lengthField = (pipe, label, next, found) => withUnit('m', field(`length:${pipe.id}`, pipe.length === null || pipe.guess ? '' : short(pipe.length), {
    label, next, mode: 'decimal', cls: 'length', apply: applyLength(pipe.id), placeholder: found === undefined ? null : short(found),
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

  /** What stands at one end of a piece, or what it is joined to there. */
  function endRow(piece, end) {
    const { item, joined } = endsOf(store.state, piece.id)[end];
    const title = end === 'start' ? 'Start' : 'End';
    const label = el('span', { class: 'end-name', text: title });
    if (joined) {
      const words = `Joined to ${joined.names.join(' and ')}`;
      return row('end-row', label, el('span', { class: 'joined', text: words, title: words }),
        iconButton('unjoin', `Unjoin the ${end}`, () => run(detach, piece.id, end)));
    }
    // A tee at the far end is none of the choices, so none shows as taken.
    const teed = end === 'end' && piece.pipes.at(-1).end.startsWith('Tee');
    const now = end === 'start' ? piece.start : item;
    const set = end === 'start' ? setStart : setEndItem;
    return row('end-row', label, ...(end === 'start' ? STARTS : ENDS).map(([value, name, words]) => iconButton(name, `${words} at the ${end}`,
      () => run(set, piece.id, value), { pressed: !teed && now === value, key: `${end}:${value}` })));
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
      iconButton('cut', 'Split the route', () => stage.pick({ kind: 'split', piece: piece.id }),
        { pressed: stage.picking() === 'split' }),
      iconButton('riser', 'Add a riser at the end', () => run(addRiser, piece.id), { disabled: !freeEnd(store.state, piece) }),
      iconButton('trash', 'Remove the route', () => run(removePiece, piece.id), { cls: 'danger' }));
    const pipes = piece.pipes.map((pipe, i) => {
      const line = row(`pipe-line${store.selection.pipe === pipe.id ? ' marked' : ''}`,
        el('span', { class: 'way', role: 'img', 'aria-label': NAMES[pipe.direction], title: NAMES[pipe.direction] }, [arrowIcon(pipe.direction)]),
        lengthField(pipe, `Length of pipe ${i + 1}, metres`, `dn:${pipe.id}`),
        dnField(`dn:${pipe.id}`, pipe.dn, `DN of pipe ${i + 1}`, (size) => run(setDn, pipe.id, size),
          piece.pipes[i + 1] && `length:${piece.pipes[i + 1].id}`));
      line.addEventListener('pointerenter', () => stage.mark(pipe.id));
      line.addEventListener('pointerleave', () => stage.mark(null));
      return line;
    });
    return [
      name,
      row('pair', floorSelect(piece), dnField('dn-all', one, 'DN of all pipes', (size) => run(setRouteDn, piece.id, size), null,
        sizes.size > 1 ? 'mixed' : null)),
      tools,
      endRow(piece, 'start'),
      endRow(piece, 'end'),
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

  /** A riser pipe's length: typed, or found from floor levels or another riser. */
  function riserPipe(piece, pipe, i, lengths) {
    const found = lengths.get(pipe.id);
    const { from, to } = riserSpans(store.state, piece)[i];
    const levelled = [from, to].every((id) => store.state.floors.find((f) => f.id === id)?.ffl != null);
    let back = null;
    let note = null;
    if (pipe.guess && found === undefined) {
      note = el('div', { class: 'note', text: 'Shared out by where it was joined' });
    } else if (pipe.length === null || pipe.guess) {
      if (found !== undefined) note = el('div', { class: 'note', text: `Automatic, from ${levelled ? 'the floor levels' : 'another riser'}` });
    } else if (riserHeights(setLength(store.state, pipe.id, null)).lengths.has(pipe.id)) {
      back = iconButton('endAuto', 'Back to automatic', () => run(setLength, pipe.id, null), { key: `auto:${pipe.id}` });
    }
    return row('riser-part',
      row(`pair${back ? ' with-back' : ''}`,
        lengthField(pipe, 'Riser length, metres', `dn:${pipe.id}`, found ?? (pipe.guess ? pipe.length : undefined)), back,
        dnField(`dn:${pipe.id}`, pipe.dn, 'DN', (size) => run(setDn, pipe.id, size), piece.pipes[i + 1] && `length:${piece.pipes[i + 1].id}`)),
      note,
      drawnLength(pipe, pipe.id));
  }

  function riser(piece) {
    const floorName = (id) => store.state.floors.find((f) => f.id === id)?.name ?? '?';
    const { from, to } = riserFloors(store.state, piece);
    const { lengths } = riserHeights(store.state);
    const ends = endsOf(store.state, piece.id);
    return [
      el('h2', { class: 'riser-title', text: 'Riser' }),
      row('from-to', el('span', { text: floorName(from) }), icon('to'), el('span', { text: floorName(to) })),
      ...piece.pipes.map((pipe, i) => riserPipe(piece, pipe, i, lengths)),
      ...['start', 'end'].filter((end) => !ends[end].joined).map((end) => endRow(piece, end)),
      row('tools', iconButton('trash', 'Remove the riser', () => run(removePiece, piece.id), { cls: 'danger' })),
    ];
  }

  function content() {
    const sel = store.selection;
    if (!sel) return [el('p', { class: 'quiet', text: 'Select a route or riser' })];
    const piece = pieceOf(store.state, sel.piece);
    return piece.kind === 'riser' ? riser(piece) : route(piece);
  }

  /** What was shown last, so the focus and the scrolling are kept only for the same thing. */
  let subject = '';

  function render() {
    const now = store.selection?.piece;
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
