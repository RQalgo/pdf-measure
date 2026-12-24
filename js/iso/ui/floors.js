// The left bar: the floors from the top one down with their routes and levels, the risers between them, the routes
// parked without a floor, and the few settings of the sheet. Routes are dragged between floors.

import {
  newRoute,
  addFloor, canMoveFloor, clearPath, hiddenPieces, moveFloor, removeFloor, removePiece, renameFloor, riserFloors, riserHeights, riserSpans,
  setFfl, setFloor, setHidden, setSettings, setSourceFloor,
} from '../model.js';
import { MAX_METRES } from '../pipe-list.js';
import { icon } from '../../ui/icons.js';
import { shortenName } from '../../ui/names.js';
import { fileLetters, namesItsPage, sourceText } from '../route-names.js';
import { blockColors } from './colors.js';
import { el, iconButton, redraw } from './dom.js';
import { metresOf, short } from './numbers.js';

const DRAGGED = 'application/x-isometric';

/** Calls `run` with what was dragged when it is dropped on the element. */
function dropTarget(node, run) {
  node.addEventListener('dragover', (ev) => {
    if (!ev.dataTransfer.types.includes(DRAGGED)) return;
    ev.preventDefault();
    node.classList.add('drop');
  });
  node.addEventListener('dragleave', (ev) => { if (!node.contains(ev.relatedTarget)) node.classList.remove('drop'); });
  node.addEventListener('drop', (ev) => {
    const data = ev.dataTransfer.getData(DRAGGED);
    if (!data) return;
    ev.preventDefault();
    node.classList.remove('drop');
    run(JSON.parse(data));
  });
}

function draggable(node, data) {
  node.setAttribute('draggable', 'true');
  node.addEventListener('dragstart', (ev) => {
    ev.dataTransfer.setData(DRAGGED, JSON.stringify(data));
    ev.dataTransfer.effectAllowed = 'move';
  });
}

/**
 * @param {{ container: HTMLElement, settings: HTMLElement, store: ReturnType<typeof import('./store.js').createStore>,
 *   actions: ReturnType<typeof import('./actions.js').createActions>,
 *   toast: ReturnType<typeof import('../../ui/toast.js').createToast>,
 *   stage: ReturnType<typeof import('./stage.js').createStage> }} deps
 */
export function createFloors({ container, settings, store, actions, toast, stage }) {
  const selected = (piece) => store.isSelected(piece.id);
  /** A click selects; with Shift, Ctrl or Cmd it adds a route to the selection or takes it out. */
  const pick = (piece, ev) => {
    if (ev.shiftKey || ev.ctrlKey || ev.metaKey) store.toggle(piece.id);
    else store.select({ piece: piece.id, pipe: null });
  };

  /** The eye of a floor, of the unassigned routes or of a route. */
  function eye(id, name) {
    const off = store.state.hidden.includes(id);
    return iconButton(off ? 'eyeOff' : 'eye', `${off ? 'Show' : 'Hide'} ${name}`, () => actions.run(setHidden, id, !off),
      { cls: 'small eye', key: `eye:${id}` });
  }

  const trash = (name, key, run) => iconButton('trash', `Remove ${name}`, run, { cls: 'small danger', key });

  /**
   * @param {{ letters: Map<string, string>, oneFile: boolean }|null} sources to say where the route came from, when
   *   there is more than one place
   */
  function routeRow(piece, colors, hidden, sources) {
    const from = sources && piece.source && !(sources.oneFile && namesItsPage(piece))
      ? sourceText(piece.source, sources.letters, (s) => shortenName(s, 22)) : null;
    const main = el('button', {
      type: 'button', class: 'row-main', 'data-key': `row:${piece.id}`, title: piece.source ? `From ${piece.source}` : null,
      'aria-pressed': String(selected(piece)), on: { click: (ev) => pick(piece, ev) },
    }, [
      icon('grip'),
      el('span', { class: 'swatch', style: `background:${colors.get(piece.id)}` }),
      el('span', { class: 'route-text' }, [
        el('span', { class: 'route-name', text: piece.name }),
        from ? el('span', { class: 'route-source', text: from.text, title: from.title }) : null,
      ]),
      el('span', { class: 'route-metres', text: metresOf(piece.pipes) }),
    ]);
    draggable(main, { piece: piece.id });
    return el('div', { class: `route-row${selected(piece) ? ' selected' : ''}${hidden.has(piece.id) ? ' off' : ''}`, 'data-piece': piece.id }, [
      main, eye(piece.id, piece.name), trash(piece.name, `del:${piece.id}`, () => actions.run(removePiece, piece.id)),
    ]);
  }

  /** The floor a dragged route or group goes to; null parks it. */
  const onto = (floor) => (data) => {
    if (data.source !== undefined) actions.run(setSourceFloor, data.source, floor);
    else actions.run(setFloor, data.piece, floor);
  };

  /** The routes without a floor, always there and always last. */
  /** A route drawn from nothing, selected at its end and with its length asked for. */
  function addRoute() {
    const out = newRoute(store.state);
    store.commit(out.state, { piece: out.piece, pipe: null, point: { pipe: out.pipe, at: 'end' } });
    stage.askLength(out.pipe, 'end');
  }

  function unassigned(state, colors, hidden, letters) {
    const loose = state.pieces.filter((p) => p.kind === 'route' && !p.floor);
    const groups = [...new Set(loose.map((p) => p.source))].map((source) => {
      const rows = loose.filter((p) => p.source === source);
      // A heading to drag a whole list by.
      const said = sourceText(source, letters, (s) => s);
      const head = el('div', { class: 'tray-source', title: source ? `${said.title}\nDrag all of these onto a floor` : 'Drag all of these onto a floor' },
        [icon('grip'), el('span', { text: said.text || 'Routes' })]);
      draggable(head, { source });
      // The group's heading says the source.
      return el('div', { class: 'tray-group' }, [head, ...rows.map((p) => routeRow(p, colors, hidden, null))]);
    });
    const section = el('section', { class: `unassigned${state.hidden.includes('none') ? ' off' : ''}`, 'aria-label': 'Unassigned routes' }, [
      el('header', {}, [
        el('h3', { text: 'Unassigned routes', title: 'Unassigned routes: those without a floor' }),
        iconButton('plus', 'New route', addRoute, { cls: 'small', key: 'new-route' }),
        eye('none', 'Unassigned routes'),
      ]),
      ...groups,
      loose.length ? null : el('div', { class: 'floor-empty', title: 'Drag a route here to park it', 'aria-label': 'No routes parked' }),
    ]);
    dropTarget(section, onto(null));
    return section;
  }

  /** The level of a floor: typed, or in grey what follows from the others. */
  function levelField(floor, found) {
    const value = floor.ffl === null ? '' : short(floor.ffl);
    const input = el('input', {
      class: 'ffl', value, 'data-shown': value, 'data-key': `ffl:${floor.id}`, inputmode: 'decimal', autocomplete: 'off', spellcheck: 'false',
      placeholder: found === undefined ? '' : short(found), title: 'Finished floor level, metres',
      'aria-label': `Finished floor level of ${floor.name}, metres`,
      on: {
        change: () => {
          const typed = input.value.trim();
          if (typed && !/^-?(\d+(\.\d*)?|\.\d+)$/.test(typed)) {
            toast.info(typed.includes(',') ? 'Use a point for decimals, for example 3.2.' : 'Enter a level in metres, for example 3.2.');
            input.value = value;
            return;
          }
          if (Math.abs(Number(typed)) > MAX_METRES) {
            toast.info(`A level can be from -${MAX_METRES} to ${MAX_METRES} m.`);
            input.value = value;
            return;
          }
          actions.run(setFfl, floor.id, typed ? Number(typed) : null);
        },
        keydown: (ev) => { if (ev.key === 'Enter') input.blur(); },
      },
    });
    return el('label', { class: 'ffl-box', title: 'Finished floor level, metres' }, [el('span', { 'aria-hidden': 'true', text: 'FFL' }), input]);
  }

  function remove(floor) {
    const out = removeFloor(store.state, floor.id);
    store.commit(out.state);
    if (out.moved) toast.info(`${out.moved} ${out.moved === 1 ? 'route is' : 'routes are'} now in Unassigned routes.`);
  }

  function floorCard(state, floor, index, { colors, hidden, levels, sources }) {
    const routes = state.pieces.filter((p) => p.kind === 'route' && p.floor === floor.id);
    const name = el('input', {
      class: 'floor-name', value: floor.name, 'data-shown': floor.name, title: floor.name, 'aria-label': 'Floor name',
      'data-key': `floor:${floor.id}`, spellcheck: 'false',
      on: {
        change: () => { if (!actions.run(renameFloor, floor.id, name.value)) name.value = floor.name; },
        keydown: (ev) => { if (ev.key === 'Enter') name.blur(); },
      },
    });
    const moves = el('span', { class: 'floor-move' }, [
      iconButton('moveUp', `Move ${floor.name} up`, () => actions.run(moveFloor, floor.id, index + 1),
        { cls: 'small', disabled: !canMoveFloor(state, floor.id, index + 1), key: `up:${floor.id}` }),
      iconButton('moveDown', `Move ${floor.name} down`, () => actions.run(moveFloor, floor.id, index - 1),
        { cls: 'small', disabled: !canMoveFloor(state, floor.id, index - 1), key: `down:${floor.id}` }),
    ]);
    const card = el('section', { class: `floor${state.hidden.includes(floor.id) ? ' off' : ''}`, 'data-floor': floor.id }, [
      el('header', {}, [
        el('span', { class: 'floor-title' }, [name, moves]), levelField(floor, levels.get(floor.id)), eye(floor.id, floor.name),
        trash(floor.name, `del:${floor.id}`, () => remove(floor)),
      ]),
      ...routes.map((p) => routeRow(p, colors, hidden, sources)),
      routes.length ? null : el('div', { class: 'floor-empty', title: 'Drag a route here', 'aria-label': 'No routes yet' }),
    ]);
    dropTarget(card, onto(floor.id));
    return card;
  }

  function riserRow(state, piece, { hidden, lengths }) {
    const automatic = piece.pipes.filter((p) => p.guess || (p.length === null && lengths.has(p.id)));
    // Between two floors with typed levels it is the levels that say it; else another riser does.
    const typed = (id) => state.floors.find((f) => f.id === id)?.ffl !== null;
    const spans = riserSpans(state, piece);
    const guessed = automatic.some((p) => p.guess && !lengths.has(p.id));
    const byLevels = automatic.every((p) => {
      const { from, to } = spans[piece.pipes.indexOf(p)];
      return typed(from) && typed(to);
    });
    const main = el('button', {
      type: 'button', class: 'row-main', 'data-key': `row:${piece.id}`, title: `Riser, ${piece.pipes[0].direction.toLowerCase()}`,
      'aria-pressed': String(selected(piece)), on: { click: (ev) => pick(piece, ev) },
    }, [
      icon(piece.pipes[0].direction === 'Down' ? 'riserDown' : 'riser'),
      el('span', {
        class: automatic.length ? 'automatic' : '', text: metresOf(piece.pipes, lengths),
        title: !automatic.length ? null : guessed ? 'Shared out by where it was joined' : byLevels ? 'From the floor levels' : 'From another riser',
      }),
    ]);
    return el('div', { class: `riser-row${selected(piece) ? ' selected' : ''}${hidden.has(piece.id) ? ' off' : ''}`, 'data-piece': piece.id },
      [main, trash('the riser', `del:${piece.id}`, () => actions.run(removePiece, piece.id))]);
  }

  function list(state) {
    const heights = riserHeights(state);
    const from = new Set(state.pieces.filter((p) => p.kind === 'route').map((p) => p.source));
    const files = new Set([...from].filter(Boolean).map((s) => s.replace(/, page \d+$/, '')));
    const sources = from.size > 1 ? { letters: fileLetters(state.pieces), oneFile: files.size === 1 } : null;
    const shown = { colors: blockColors(state), hidden: hiddenPieces(state), levels: heights.ffls, lengths: heights.lengths, sources };
    const place = new Map(state.floors.map((f, i) => [f.id, i]));
    const under = new Map();
    for (const riser of state.pieces.filter((p) => p.kind === 'riser')) {
      const { from, to } = riserFloors(state, riser);
      const at = Math.max(place.get(from) ?? -1, place.get(to) ?? -1);
      const key = at < 0 ? 'none' : state.floors[at].id;
      under.set(key, [...(under.get(key) ?? []), riser]);
    }
    const risers = (key) => (under.get(key) ?? []).map((r) => riserRow(state, r, shown));
    const floors = state.floors.map((floor, i) => [floorCard(state, floor, i, shown), ...risers(floor.id)]).reverse().flat();
    return [...floors, ...risers('none'), unassigned(state, shown.colors, shown.hidden, fileLetters(state.pieces))];
  }

  function toggle(name, label, title) {
    const on = store.state.settings[name];
    return el('button', {
      type: 'button', class: 'chip', 'aria-pressed': String(on), title, 'data-key': `set:${name}`, text: label,
      on: { click: () => actions.run(setSettings, { [name]: !on }) },
    });
  }

  /** What the table lists, and the way to choose it. */
  function tablePath() {
    const { path } = store.state;
    const picking = stage.picking() === 'path';
    const button = el('button', {
      type: 'button', class: 'path-pick', 'data-key': 'path', 'aria-pressed': String(picking), disabled: !store.state.pieces.length,
      title: 'Pick the start and the end of the table', on: { click: () => stage.pick({ kind: 'path', from: null }) },
    }, [icon('path'), el('span', { text: path ? 'Table: A to B' : 'Table: whole sheet' })]);
    return el('div', { class: 'path-row' }, [
      button, path ? iconButton('close', 'Table of the whole sheet again', () => actions.run(clearPath), { cls: 'small', key: 'path:clear' }) : null,
    ]);
  }

  function sheetSettings() {
    const { title, footer, project, date, drawnBy, detailed } = store.state.settings;
    const field = (name, value, placeholder) => {
      const input = el('input', {
        class: 'in', value, 'data-shown': value, placeholder, 'aria-label': placeholder, 'data-key': `set:${name}`,
        on: {
          change: () => actions.run(setSettings, { [name]: input.value }),
          keydown: (ev) => { if (ev.key === 'Enter') input.blur(); },
        },
      });
      return input;
    };
    const table = (value, label) => el('button', {
      type: 'button', 'aria-pressed': String(detailed === value), 'data-key': `set:table:${label}`, text: label,
      title: value ? 'A column for each kind of fitting' : 'Bends and tees as one column each',
      on: { click: () => { if (detailed !== value) actions.run(setSettings, { detailed: value }); } },
    });
    return [
      el('h2', { text: 'Sheet' }),
      field('title', title, 'Title'),
      field('footer', footer, 'Footer'),
      el('div', { class: 'sheet-cells' }, [field('project', project, 'Project'), field('date', date, 'Date'), field('drawnBy', drawnBy, 'Drawn by')]),
      el('div', { class: 'segments', role: 'group', 'aria-label': 'Table' }, [table(false, 'Combined'), table(true, 'Detailed')]),
      el('div', { class: 'chips', role: 'group', 'aria-label': 'Show' }, [
        toggle('showFloor', 'Floor', 'The Floor column of the table'),
        toggle('showDn', 'DN', 'The DN column of the table'),
        toggle('showRisers', 'Risers', 'Riser lengths in the table and on the drawing'),
        toggle('showFlow', 'Arrows', 'Arrows that show the way of the flow'),
      ]),
      tablePath(),
    ];
  }

  function render() {
    const head = el('header', { class: 'panel-head' }, [
      el('h2', { text: 'Floors' }),
      iconButton('plus', 'New floor', () => actions.run(addFloor)),
    ]);
    redraw(container, head, el('div', { class: 'floor-list' }, list(store.state)));
    redraw(settings, ...sheetSettings());
  }

  return { render };
}
