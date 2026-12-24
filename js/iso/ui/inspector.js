// The right bar: edits what is selected, and only that.

import {
  deletePipe, detach, duplicate, endsOf, merge, mergeProblem, mirror, pieceOf, removePiece, renameRoute, reverse, riserFloors, riserHeights,
  riserSpans, setDn, setDrawn, setEndItem, setFloor, setItem, setLength, setRouteDn, setStart, turn,
} from '../model.js';
import { atEnd, atStart, PUMPS_MOST, SET_JOINS, SHAPES, SIZE_LEAST, SIZE_MOST, TANK, TANK_JOINS } from '../ends.js';
import { positionsOf } from '../model-base.js';
import { perUnit } from '../layout.js';
import { fileLetters, sourceText } from '../route-names.js';
import { icon } from '../../ui/icons.js';
import { shortenName } from '../../ui/names.js';
import { createSizeFields } from '../../ui/size-fields.js';
import { arrowIcon } from './arrows.js';
import { el, focusKey, iconButton, redraw } from './dom.js';
import { parseLength, short } from './numbers.js';

const NAMES = {
  N: 'North', NE: 'North-east', E: 'East', SE: 'South-east', S: 'South', SW: 'South-west', W: 'West', NW: 'North-west', Up: 'Up', Down: 'Down',
};
/** What can stand at an end: the word the model takes, its icon and its name. */
const STARTS = [['Start', 'endNone', 'Nothing'], ['Pump', 'pump', 'Pump'], ['Tank', 'tank', 'Tank']];
const ENDS = [['', 'endNone', 'Nothing'], ['Pump', 'pump', 'Pump'], ['Tank', 'tank', 'Tank'], ['Fitting', 'endFitting', 'Fitting']];

/** The DN of several pipes, as one change: [pipe id, size] each. */
const setSizes = (state, changes) => changes.reduce((s, [id, dn]) => setDn(s, id, dn), state);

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
      const { value, error } = parseLength(text);
      if (error) {
        toast.info(error);
        return false;
      }
      run(setLength, pipeId, value);
      return true;
    };
  }

  /** A box with its unit inside it. */
  const withUnit = (unit, control) => el('span', { class: 'with-unit' },
    [control, el('span', { class: 'unit', 'aria-hidden': 'true', text: unit })]);

  /**
   * The DN fields of a route or riser, with all that those of PDF Measure's breakdown do. `boxes` are one for each pipe
   * and `fill` is the button that fills the empty ones.
   */
  function dnFields(piece) {
    const sizes = createSizeFields({
      routeName: piece.name || 'the riser', toast, what: 'pipe', passShortcuts: true,
      onSet: (changes) => Boolean(run(setSizes, changes.map(({ index, dn }) => [piece.pipes[index].id, dn]))),
    });
    const boxes = piece.pipes.map((pipe, i) => {
      const { cell, input } = sizes.add(i + 1, pipe.dn, () => {});
      Object.assign(input, { placeholder: '' });
      input.dataset.key = `dn:${pipe.id}`;
      input.setAttribute('aria-label', piece.kind === 'riser' ? 'DN' : `DN of pipe ${i + 1}`);
      return withUnit('DN', cell);
    });
    sizes.ready();
    return { boxes, fill: sizes.fillButton };
  }

  /** One DN for all pipes of a route. */
  function dnOfAll(piece) {
    const found = new Set(piece.pipes.map((p) => p.dn));
    const sizes = createSizeFields({
      routeName: piece.name, toast, what: 'pipe', passShortcuts: true,
      onSet: ([{ dn }]) => Boolean(run(setRouteDn, piece.id, dn)),
    });
    const { cell, input } = sizes.add('all', found.size === 1 ? piece.pipes[0].dn : null, () => {});
    Object.assign(input, { placeholder: found.size > 1 ? 'mixed' : '', title: 'DN of all pipes' });
    input.dataset.key = 'dn-all';
    input.setAttribute('aria-label', 'DN of all pipes');
    sizes.ready();
    return withUnit('DN', cell);
  }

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

  /** What a tank or the pumps at an end are like, under that end's row; nothing for another end. */
  function itemRows(piece, end) {
    const { item, joined } = endsOf(store.state, piece.id)[end];
    if (joined || (item !== 'Tank' && item !== 'Pump')) return null;
    const now = end === 'start' ? atStart(piece) : atEnd(piece.pipes.at(-1));
    const change = (changes) => run(setItem, piece.id, end, changes);
    const at = `at the ${end}`;
    /** Minus and plus round a number. */
    const stepper = (label, key, value, least, most, off = false) => row('stepper', el('span', { class: 'item-name', text: label }),
      iconButton('minus', `Fewer: ${label.toLowerCase()} ${at}`, () => change({ [key]: value - 1 }), { disabled: off || value <= least, key: `${end}:${key}:less`, title: 'Fewer' }),
      el('span', { class: `stepped${off ? ' off' : ''}`, 'data-value': `${end}:${key}`, text: String(value) }),
      iconButton('plus', `More: ${label.toLowerCase()} ${at}`, () => change({ [key]: value + 1 }), { disabled: off || value >= most, key: `${end}:${key}:more`, title: 'More' }));
    /** One of a few words, side by side. */
    const choice = (label, key, words, value, off = false, why = null) => row('choice', el('span', { class: 'item-name', text: label }),
      el('div', { class: 'segments', role: 'group', 'aria-label': `${label} ${at}`, title: why }, words.map((word) => el('button', {
        type: 'button', 'aria-pressed': String(!off && value === word), disabled: off, 'data-key': `${end}:${key}:${word}`, text: word,
        on: { click: () => change({ [key]: word }) },
      }))));
    if (item === 'Pump') {
      const set = now.set ?? { pumps: 1, join: 'Centre' };
      return row('item-rows', stepper('Pumps', 'pumps', set.pumps, 1, PUMPS_MOST),
        set.pumps > 1 ? choice('Route joins the manifold at', 'join', SET_JOINS, set.join) : null);
    }
    const tank = now.tank ?? TANK;
    const { direction } = end === 'start' ? piece.pipes[0] : piece.pipes.at(-1);
    const vertical = direction === 'Up' || direction === 'Down';
    const size = (label, key, off) => stepper(label, key, tank[key], SIZE_LEAST, SIZE_MOST, off);
    return row('item-rows', choice('Shape', 'shape', SHAPES, tank.shape), size('Length', 'length'), size('Width', 'width', tank.shape === 'Round'),
      size('Height', 'height'), choice('Pipe joins at', 'join', TANK_JOINS, tank.join, vertical,
        vertical ? 'A pipe going up or down goes in through the lid or the bottom' : null));
  }

  /** The row of a pipe: it is marked on the sheet while pointed at, and a click or one of its fields selects the pipe. */
  function pipeRow(cls, piece, pipe, ...children) {
    const marked = store.selection.pipe === pipe.id;
    const node = el('div', { class: `${cls}${marked ? ' marked' : ''}`, 'data-pipe': pipe.id }, children);
    const take = () => {
      if (store.selection?.pipe !== pipe.id) store.select({ piece: piece.id, pipe: pipe.id });
    };
    node.addEventListener('click', take);
    node.addEventListener('focusin', take);
    return node;
  }

  /** The name at the top, the trash at its right; `before` and `after` are buttons beside the name. */
  const titleRow = (title, words, piece, { before = null, after = null } = {}) => row('title-row', before, title, after,
    iconButton('trash', words, () => run(removePiece, piece.id), { cls: 'danger' }));

  function route(piece) {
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
      iconButton('cut', 'Split the route', () => stage.pick({ kind: 'split', piece: piece.id }),
        { pressed: stage.picking() === 'split' }));
    const from = piece.source ? sourceText(piece.source, fileLetters(store.state.pieces), (s) => shortenName(s, 40)) : null;
    const dn = dnFields(piece);
    const squares = drawnSquares();
    const pipes = piece.pipes.map((pipe, i) => {
      const next = piece.pipes[i + 1];
      return pipeRow('pipe-line', piece, pipe,
        el('span', { class: 'way', role: 'img', 'aria-label': NAMES[pipe.direction], title: NAMES[pipe.direction] }, [arrowIcon(pipe.direction)]),
        lengthField(pipe, `Length of pipe ${i + 1}, metres`, next && `length:${next.id}`), dn.boxes[i],
        // A pipe of 0 m is not drawn.
        pipe.length === 0 ? el('span') : drawnLength(pipe, squares(pipe)),
        store.selection.pipe === pipe.id ? iconButton('trash', `Remove pipe ${i + 1}`, (ev) => {
          ev.stopPropagation();
          run(deletePipe, pipe.id);
        }, { cls: 'small danger', key: 'remove-pipe' }) : null);
    });
    return [
      titleRow(name, 'Remove the route', piece, {
        before: iconButton('reverse', 'Reverse the flow', () => run(reverse, piece.id)),
        after: iconButton('duplicate', 'Duplicate', () => {
          const out = run(duplicate, piece.id);
          if (out) store.select({ piece: out.pieces.at(-1).id, pipe: null });
        }),
      }),
      from ? el('div', { class: 'source', text: from.text, title: from.title }) : null,
      row('pair', floorSelect(piece), dnOfAll(piece)),
      tools,
      endRow(piece, 'start'),
      itemRows(piece, 'start'),
      endRow(piece, 'end'),
      itemRows(piece, 'end'),
      row('pipe-list', ...pipes, dn.fill),
    ];
  }

  /** pipe -> the squares it is drawn with now; the drawing is laid out once for all the pipes that ask. */
  function drawnSquares() {
    let at = null;
    return (pipe) => pipe.squares ?? (at ??= positionsOf(store.state)).get(pipe.id).steps / perUnit(pipe.direction);
  }

  /** Minus and plus round the drawn length, which leaves the metres alone. */
  const drawnLength = (pipe, now) => row('drawn-squares',
    iconButton('minus', 'Draw it shorter', () => run(setDrawn, pipe.id, now - 1), { cls: 'small', disabled: now <= 1, key: `${pipe.id}:shorter` }),
    el('span', { class: 'squares', title: 'Squares it is drawn with', text: String(now) }),
    iconButton('plus', 'Draw it longer', () => run(setDrawn, pipe.id, now + 1), { cls: 'small', key: `${pipe.id}:longer` }));

  /** A riser pipe's length: typed, or found from floor levels or another riser. */
  function riserPipe(piece, pipe, i, lengths, squares, dnBox) {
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
    const next = piece.pipes[i + 1];
    return pipeRow('riser-part', piece, pipe,
      row(`pair${back ? ' with-back' : ''}`,
        lengthField(pipe, 'Riser length, metres', next && `length:${next.id}`, found ?? (pipe.guess ? pipe.length : undefined)), back, dnBox),
      note,
      pipe.length === 0 ? null : row('drawn', el('span', { class: 'drawn-name', text: 'Drawn', title: 'How long the pipe is drawn; its metres stay' }),
        drawnLength(pipe, squares(pipe))));
  }

  function riser(piece) {
    const floorName = (id) => store.state.floors.find((f) => f.id === id)?.name ?? '?';
    const { from, to } = riserFloors(store.state, piece);
    const { lengths } = riserHeights(store.state);
    const ends = endsOf(store.state, piece.id);
    const dn = dnFields(piece);
    const squares = drawnSquares();
    return [
      titleRow(el('h2', { class: 'riser-title', text: 'Riser' }), 'Remove the riser', piece),
      row('from-to', el('span', { text: floorName(from) }), icon('to'), el('span', { text: floorName(to) })),
      ...piece.pipes.map((pipe, i) => riserPipe(piece, pipe, i, lengths, squares, dn.boxes[i])),
      dn.fill,
      ...['start', 'end'].filter((end) => !ends[end].joined).flatMap((end) => [endRow(piece, end), itemRows(piece, end)]),
    ];
  }

  /** Several routes: what they are, and what can be done with all of them. */
  function several(ids) {
    const names = ids.map((id) => pieceOf(store.state, id).name);
    // Past three, the rest are counted.
    const listed = names.length > 3 ? [...names.slice(0, 2), `${names.length - 2} more`] : names;
    const why = mergeProblem(store.state, ids);
    const action = (text, cls, key, onClick, title, disabled = false) => el('button', {
      type: 'button', class: `btn ${cls}`.trim(), text, title, disabled, 'data-key': key, on: { click: onClick },
    });
    return [
      el('h2', { class: 'several-title', text: `${listed.slice(0, -1).join(', ')} and ${listed.at(-1)} selected`, title: names.join(', ') }),
      row('several-actions',
        action('Merge', 'btn-primary', 'merge', () => {
          const out = run(merge, ids);
          if (out) store.select({ piece: out.pieces.find((p) => ids.includes(p.id)).id, pipe: null });
        }, why ?? 'Make one route of them', why !== null),
        action('Delete', '', 'delete', () => actions.remove(), 'Remove all of them')),
    ];
  }

  function content() {
    const sel = store.selection;
    if (!sel) return [el('p', { class: 'quiet', text: 'Select a route or riser' })];
    if (sel.pieces) return several(sel.pieces);
    const piece = pieceOf(store.state, sel.piece);
    return piece.kind === 'riser' ? riser(piece) : route(piece);
  }

  /** What was shown last, so the focus and the scrolling are kept only for the same thing. */
  let subject = '';
  let scrolled = null;

  function render() {
    const now = store.selection?.pieces ? 'several' : store.selection?.piece;
    if (now !== subject) {
      container.replaceChildren();
      subject = now;
    }
    redraw(container, ...content());
    // A pipe picked on the sheet is brought into view here.
    const pipe = store.selection?.pipe ?? null;
    if (pipe && pipe !== scrolled) container.querySelector('.marked')?.scrollIntoView({ block: 'nearest' });
    scrolled = pipe;
  }

  // The pipe whose row is pointed at is marked on the sheet; off the rows, the selected one is again.
  container.addEventListener('pointerover', (ev) => stage.mark(ev.target.closest('[data-pipe]')?.dataset.pipe ?? null));
  container.addEventListener('pointerleave', () => stage.mark(null));

  return {
    render,
    focusLength(pipeId) { focusKey(container, `length:${pipeId}`); },
  };
}
