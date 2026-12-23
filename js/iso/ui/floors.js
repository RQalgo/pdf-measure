// The left bar: the floors from the top one down with their routes, the risers between them, the routes that have no
// floor yet, and the few settings of the sheet. Routes are dragged between floors.

import {
  addFloor, moveFloor, removeFloor, renameFloor, riserFloors, setFloor, setSettings, setSourceFloor,
} from '../model.js';
import { icon } from '../../ui/icons.js';
import { blockColors } from './colors.js';
import { el, iconButton, redraw } from './dom.js';

const DRAGGED = 'application/x-isometric';

/** The known metres of a piece; "+ ?" when some are not known. */
function metres(piece) {
  const known = piece.pipes.filter((p) => p.length !== null);
  if (!known.length) return '? m';
  const sum = known.reduce((total, p) => total + p.length, 0);
  return `${sum.toFixed(1)} m${known.length < piece.pipes.length ? ' + ?' : ''}`;
}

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
 *   actions: ReturnType<typeof import('./actions.js').createActions>, importCsv: () => void, paste: () => void }} deps
 */
export function createFloors({ container, settings, store, actions, importCsv, paste }) {
  const selected = (piece) => store.selection?.piece === piece.id;
  const pick = (piece) => store.select({ piece: piece.id, pipe: null });

  function routeRow(piece, colors) {
    const row = el('button', {
      type: 'button', class: `route-row${selected(piece) ? ' selected' : ''}`, 'data-key': `row:${piece.id}`, 'data-piece': piece.id,
      title: piece.source ? `From ${piece.source}` : null, 'aria-pressed': String(selected(piece)), on: { click: () => pick(piece) },
    }, [
      icon('grip'),
      el('span', { class: 'swatch', style: `background:${colors.get(piece.id)}` }),
      el('span', { class: 'route-name', text: piece.name }),
      el('span', { class: 'route-metres', text: metres(piece) }),
    ]);
    draggable(row, { piece: piece.id });
    return row;
  }

  /** The floor a dragged route or group goes to. */
  const onto = (floor) => (data) => {
    if (data.source !== undefined) actions.run(setSourceFloor, data.source, floor);
    else actions.run(setFloor, data.piece, floor);
  };

  function tray(state, colors) {
    const loose = state.pieces.filter((p) => p.kind === 'route' && !p.floor);
    if (!loose.length) return null;
    const groups = [...new Set(loose.map((p) => p.source))].map((source) => {
      const head = el('div', { class: 'tray-source', title: 'Drag all of these onto a floor' }, [icon('grip'), el('span', { text: source || 'Routes' })]);
      draggable(head, { source });
      return el('div', { class: 'tray-group' }, [head, ...loose.filter((p) => p.source === source).map((p) => routeRow(p, colors))]);
    });
    return el('section', { class: 'tray', 'aria-label': 'Routes without a floor' }, [el('h3', { text: 'No floor yet' }), ...groups]);
  }

  function floorCard(state, floor, index, colors) {
    const routes = state.pieces.filter((p) => p.kind === 'route' && p.floor === floor.id);
    const name = el('input', {
      class: 'floor-name', value: floor.name, 'data-shown': floor.name, 'aria-label': 'Floor name', 'data-key': `floor:${floor.id}`, spellcheck: 'false',
      on: {
        change: () => { if (!actions.run(renameFloor, floor.id, name.value)) name.value = floor.name; },
        keydown: (ev) => { if (ev.key === 'Enter') name.blur(); },
      },
    });
    const tools = el('span', { class: 'floor-tools' }, [
      iconButton('moveUp', `Move ${floor.name} up`, () => actions.run(moveFloor, floor.id, index + 1),
        { disabled: index === state.floors.length - 1, key: `up:${floor.id}` }),
      iconButton('moveDown', `Move ${floor.name} down`, () => actions.run(moveFloor, floor.id, index - 1),
        { disabled: index === 0, key: `down:${floor.id}` }),
      routes.length ? null : iconButton('trash', `Remove ${floor.name}`, () => actions.run(removeFloor, floor.id), { key: `del:${floor.id}` }),
    ]);
    const card = el('section', { class: 'floor', 'data-floor': floor.id }, [
      el('header', {}, [name, tools]),
      ...routes.map((p) => routeRow(p, colors)),
      routes.length ? null : el('div', { class: 'floor-empty', title: 'Drag a route here', 'aria-label': 'No routes yet' }),
    ]);
    dropTarget(card, onto(floor.id));
    return card;
  }

  function riserRow(piece) {
    const row = el('button', {
      type: 'button', class: `riser-row${selected(piece) ? ' selected' : ''}`, 'data-key': `row:${piece.id}`, 'data-piece': piece.id,
      title: `Riser, ${piece.pipes[0].direction.toLowerCase()}`, 'aria-pressed': String(selected(piece)), on: { click: () => pick(piece) },
    }, [icon(piece.pipes[0].direction === 'Down' ? 'riserDown' : 'riser'), el('span', { text: metres(piece) })]);
    return row;
  }

  function list(state) {
    const colors = blockColors(state);
    const place = new Map(state.floors.map((f, i) => [f.id, i]));
    const under = new Map();
    for (const riser of state.pieces.filter((p) => p.kind === 'riser')) {
      const { from, to } = riserFloors(state, riser);
      const at = Math.max(place.get(from) ?? -1, place.get(to) ?? -1);
      const key = at < 0 ? 'none' : state.floors[at].id;
      under.set(key, [...(under.get(key) ?? []), riser]);
    }
    const floors = state.floors.map((floor, i) => [floorCard(state, floor, i, colors), ...(under.get(floor.id) ?? []).map(riserRow)])
      .reverse().flat();
    return [tray(state, colors), ...floors, ...(under.get('none') ?? []).map(riserRow)];
  }

  function toggle(name, label, title) {
    const on = store.state.settings[name];
    return el('button', {
      type: 'button', class: 'chip', 'aria-pressed': String(on), title, 'data-key': `set:${name}`, text: label,
      on: { click: () => actions.run(setSettings, { [name]: !on }) },
    });
  }

  function sheetSettings() {
    const { title, footer, detailed } = store.state.settings;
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
      el('div', { class: 'segments', role: 'group', 'aria-label': 'Table' }, [table(false, 'Combined'), table(true, 'Detailed')]),
      el('div', { class: 'chips', role: 'group', 'aria-label': 'Show' }, [
        toggle('showFloor', 'Floor', 'The Floor column of the table'),
        toggle('showDn', 'DN', 'The DN column of the table'),
        toggle('showRisers', 'Risers', 'Riser lengths in the table and on the drawing'),
      ]),
    ];
  }

  function render() {
    const head = el('header', { class: 'panel-head' }, [
      el('h2', { text: 'Floors' }),
      iconButton('plus', 'New floor', () => actions.run(addFloor)),
      iconButton('csvFile', 'Load CSV files', importCsv),
      iconButton('paste', 'Paste rows', paste),
    ]);
    redraw(container, head, el('div', { class: 'floor-list' }, list(store.state)));
    redraw(settings, ...sheetSettings());
  }

  return { render };
}
