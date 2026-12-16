// The Scale section of the side panel.
//
// A page with no scale shows three ways to set one (measure a known dimension, type a ratio, type a factor) and, when
// another page or open file has a scale, buttons to use it here. A page with scales shows them as a list: the active one
// is marked, new routes use it, and each can be used for the selected route, edited or deleted. All changes go through
// `actions`, so each is one undo step.

import { formatCount } from '../core/format.js';
import { METHOD_TEXT, factorAsMillimetres, isPlausibleN, previewFactor, scaleText, sheetText, usage } from '../core/scale-ops.js';
import { ScaleError, parseRatio } from '../core/scale.js';
import { icon } from './icons.js';

const MAX_OFFERS = 4;

/** Small DOM helper: element with a class, optional text and children. Text always goes in as text, never as markup. */
function h(tag, className, text, ...children) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  for (const c of children) if (c) node.appendChild(c);
  return node;
}

/**
 * @param {{ container: HTMLElement,
 *           store: ReturnType<typeof import('../core/store.js').createStore>,
 *           actions: ReturnType<typeof import('./scale-actions.js').createScaleActions>,
 *           carry: ReturnType<typeof import('./carry-over.js').createCarryOver>,
 *           refLayer: { setHover: (scaleId: string|null) => void } }} deps
 */
export function createScalePanel({ container, store, actions, carry, refLayer }) {
  /** What has been typed in the "set a scale" forms, kept across redraws. */
  const draft = { adding: false, ratio: '', paper: '1', real: '', ratioError: '', factorError: '' };

  const button = (className, label, iconName) => {
    const b = h('button', className);
    b.type = 'button';
    b.setAttribute('aria-label', label);
    b.title = label;
    if (iconName) b.appendChild(icon(iconName));
    return b;
  };

  function textButton(className, label, onClick) {
    const b = h('button', className, label);
    b.type = 'button';
    b.addEventListener('click', onClick);
    return b;
  }

  // ---------------------------------------------------------------- the three ways

  function field(name, className, value, label, placeholder = '') {
    const input = h('input', className);
    input.type = 'text';
    input.value = value;
    input.placeholder = placeholder;
    input.dataset.field = name;
    input.autocomplete = 'off';
    input.setAttribute('inputmode', 'decimal');
    input.setAttribute('aria-label', label);
    input.addEventListener('input', () => {
      draft[name] = input.value;
    });
    return input;
  }

  /** Shows why a scale looks wrong, with a button for each way to go on. Enter never commits an unlikely scale. */
  function warn(box, message, choices) {
    box.replaceChildren(h('p', 'sc-warning', message), h('div', 'sc-warn-actions', '', ...choices.map((c) => textButton('btn', c.label, c.run))));
  }

  function waysBlock(page) {
    const wrap = h('div', 'sc-ways');

    const measure = h('section', 'sc-way');
    measure.append(
      h('h3', 'sc-way-title', 'Measure a known dimension'),
      h('p', 'sc-way-text', 'Click both ends of a dimension whose length you know, then type it. The most reliable way.'),
      textButton('btn btn-primary sc-measure', 'Measure a dimension', () => {
        draft.adding = false;
        actions.startPick('set');
      }),
    );

    const ratio = h('form', 'sc-way');
    ratio.noValidate = true;
    const ratioInput = field('ratio', 'sc-input sc-input-ratio', draft.ratio, 'Scale ratio: the number after 1 :', '100');
    const ratioError = h('p', 'sc-error', draft.ratioError);
    ratioError.setAttribute('role', 'alert');
    const ratioWarn = h('div', 'sc-warn-box');
    ratio.append(
      h('h3', 'sc-way-title', 'Enter a ratio'),
      h('div', 'sc-line', '', h('span', 'sc-static', '1 :'), ratioInput, h('button', 'btn sc-set', 'Set scale')),
      h('p', 'sc-note sc-sheet', `Only right if this sheet is still its original size: ${sheetText(page)}. If it may have been resized, measure a dimension instead.`),
      ratioError,
      ratioWarn,
    );
    ratio.querySelector('.sc-set').type = 'submit';
    ratio.addEventListener('submit', (ev) => {
      ev.preventDefault();
      ratioWarn.replaceChildren();
      try {
        const n = parseRatio(draft.ratio);
        const commit = () => {
          draft.ratio = '';
          draft.ratioError = '';
          draft.adding = false;
          actions.addScale({ n, method: 'ratio' });
        };
        if (isPlausibleN(n)) commit();
        else warn(ratioWarn, `${scaleText(n)} is unusual for a building drawing, where scales run from about 1:1 to 1:5000. Check the number.`, [{ label: `Use ${scaleText(n)} anyway`, run: commit }]);
      } catch (err) {
        if (!(err instanceof ScaleError)) throw err;
        draft.ratioError = err.message;
        ratioError.textContent = err.message;
        ratioInput.setAttribute('aria-invalid', 'true');
        ratioInput.focus();
      }
    });

    const factor = h('form', 'sc-way');
    factor.noValidate = true;
    const paperInput = field('paper', 'sc-input sc-input-small', draft.paper, 'Length on paper, in millimetres unless you type a unit', '1');
    const realInput = field('real', 'sc-input sc-input-small', draft.real, 'Real length it stands for, in metres unless you type a unit', '0.1');
    const result = h('p', 'sc-note sc-factor-result');
    const factorError = h('p', 'sc-error', draft.factorError);
    factorError.setAttribute('role', 'alert');
    const factorWarn = h('div', 'sc-warn-box');
    const showResult = () => {
      const p = draft.real.trim() ? previewFactor(draft.paper, draft.real) : null;
      result.textContent = p && !p.error ? `This is ${p.text}.` : 'Units: mm on paper, m real. Type a unit to change one, for example 100 mm.';
    };
    showResult();
    for (const input of [paperInput, realInput]) input.addEventListener('input', showResult);
    factor.append(
      h('h3', 'sc-way-title', 'Enter a factor'),
      h('div', 'sc-line', '', paperInput, h('span', 'sc-static', 'mm on paper ='), realInput, h('span', 'sc-static', 'm real')),
      h('div', 'sc-line sc-line-end', '', result, h('button', 'btn sc-set', 'Set scale')),
      factorError,
      factorWarn,
    );
    factor.querySelector('.sc-set').type = 'submit';
    factor.addEventListener('submit', (ev) => {
      ev.preventDefault();
      const p = previewFactor(draft.paper, draft.real);
      if (p.error) {
        draft.factorError = p.error;
        factorError.textContent = p.error;
        (draft.real.trim() ? paperInput : realInput).focus();
        return;
      }
      draft.factorError = '';
      factorWarn.replaceChildren();
      const commit = (n) => () => {
        draft.adding = false;
        draft.paper = '1';
        draft.real = '';
        actions.addScale({ n, method: 'factor' });
      };
      if (p.plausible) return commit(p.n)();
      const alt = factorAsMillimetres(draft.paper, draft.real);
      warn(factorWarn, `${p.text} is unusual for a building drawing, where scales run from about 1:1 to 1:5000. The real length was read in metres.`, [
        ...(alt ? [{ label: `Read ${draft.real.trim()} as millimetres (${alt.text})`, run: commit(alt.n) }] : []),
        { label: `Use ${p.text} anyway`, run: commit(p.n) },
      ]);
    });

    wrap.append(measure, ratio, factor);
    return wrap;
  }

  // ---------------------------------------------------------------- carry-over offers

  function offersBlock() {
    const offers = carry.offers().slice(0, MAX_OFFERS);
    if (!offers.length) return null;
    const wrap = h('div', 'sc-offers');
    wrap.appendChild(h('h3', 'sc-way-title', 'Use a scale from another page'));
    // Scales from sheets of the same size share one warning, so it is written out once.
    const warned = new Set();
    for (const offer of offers) {
      const item = h('div', 'sc-offer');
      const b = textButton(`btn sc-offer-btn${offer.warning ? ' sc-offer-warn' : ''}`, `Use ${offer.candidate.text} from ${offer.label}`, () => carry.apply(offer.candidate));
      b.title = `Copy ${offer.candidate.text} to this page`;
      item.appendChild(b);
      if (offer.warning) {
        const { page: from } = offer.candidate.source;
        const sheet = `${offer.candidate.kind} ${from.width.toFixed(0)}x${from.height.toFixed(0)}`;
        item.appendChild(h('p', 'sc-warning', warned.has(sheet) ? 'Same sheet-size warning as above.' : offer.warning));
        warned.add(sheet);
      }
      wrap.appendChild(item);
    }
    return wrap;
  }

  // ---------------------------------------------------------------- the list

  function selectedRoute(page) {
    const sel = store.selection;
    if (!sel || sel.type === 'measure') return null;
    const id = sel.type === 'route' ? sel.id : sel.routeId;
    return page.routes.find((r) => r.id === id) ?? null;
  }

  function row(page, scale, route) {
    const active = scale.id === page.activeScaleId;
    const li = h('li', `sc-row${active ? ' active' : ''}`);
    li.dataset.scaleId = scale.id;
    if (active) li.setAttribute('aria-current', 'true');
    li.addEventListener('pointerenter', () => refLayer.setHover(scale.id));
    li.addEventListener('pointerleave', () => refLayer.setHover(null));

    const use = button('sc-radio', active ? `${scale.name} is the active scale` : `Make ${scale.name} the active scale`);
    use.setAttribute('role', 'radio');
    use.setAttribute('aria-checked', String(active));
    use.addEventListener('click', () => actions.use(scale.id));
    const name = h('span', 'sc-name', scale.name);
    name.title = scale.name;
    const value = h('span', 'sc-n', scaleText(scale.n));
    const edit = button('route-action', `Edit ${scale.name}`, 'pencil');
    edit.addEventListener('click', () => actions.edit(scale.id));
    const trash = button('route-action route-delete', `Delete ${scale.name}`, 'trash');
    trash.addEventListener('click', () => actions.remove(scale.id));

    const used = usage(page, scale.id);
    const meta = h('div', 'sc-meta');
    if (active) meta.appendChild(h('span', 'sc-badge', 'Active'));
    meta.appendChild(h('span', 'sc-method', METHOD_TEXT[scale.method]));
    meta.appendChild(h('span', 'sc-used', used.total ? `${formatCount(used.routes, 'route')}${used.measures ? `, ${formatCount(used.measures, 'measurement')}` : ''}` : 'not used yet'));
    if (route && route.scaleId !== scale.id) {
      meta.appendChild(textButton('sc-assign', 'Use for selected route', () => actions.assignRoute(route.id, scale.id)));
    }

    li.append(h('div', 'sc-main', '', use, name, value, edit, trash), meta);
    const note = actions.notes.get(scale.id);
    if (note) li.appendChild(h('p', 'sc-note sc-carried', note));
    return li;
  }

  function listBlock(page) {
    const wrap = h('div', 'sc-listwrap');
    const list = h('ul', 'sc-list');
    list.setAttribute('aria-label', 'Scales on this page');
    const route = page.scales.length > 1 ? selectedRoute(page) : null;
    for (const scale of page.scales) list.appendChild(row(page, scale, route));
    wrap.appendChild(list);

    const bar = h('div', 'sc-actions');
    bar.append(
      textButton('btn', draft.adding ? 'Cancel' : 'Add another scale', () => {
        draft.adding = !draft.adding;
        render();
      }),
      textButton('btn sc-check', 'Check scale', () => actions.startPick('check')),
    );
    bar.querySelector('.sc-check').title = 'Click both ends of a second dimension and type its printed length';
    wrap.appendChild(bar);
    if (draft.adding) {
      const add = h('div', 'sc-add');
      add.append(h('h3', 'sc-add-title', 'Add another scale'), h('p', 'sc-note', 'New routes use the scale you add. Routes already drawn keep theirs.'), waysBlock(page));
      wrap.appendChild(add);
    }

    const forward = h('label', 'sc-forward');
    const box = document.createElement('input');
    box.type = 'checkbox';
    box.checked = carry.forwardsActive();
    box.addEventListener('change', () => {
      carry.setForward(box.checked);
      render();
    });
    forward.append(box, h('span', '', 'Use this scale for new pages and files'));
    wrap.appendChild(forward);
    const where = carry.forwardElsewhere();
    if (carry.forwardsActive()) {
      wrap.appendChild(h('p', 'sc-note', 'New pages of the same sheet size get it automatically. Other sizes ask first.'));
    } else if (where) wrap.appendChild(h('p', 'sc-note', where));
    wrap.appendChild(h('p', 'sc-note sc-footer', `This sheet: ${sheetText(page)}`));
    return wrap;
  }

  // ---------------------------------------------------------------- drawing the panel

  function render() {
    const focus = document.activeElement;
    const focused = container.contains(focus) && focus.dataset?.field ? { name: focus.dataset.field, at: focus.selectionStart } : null;
    refLayer.setHover(null);
    container.replaceChildren();
    const page = store.activePage();
    container.dataset.empty = 'Open a PDF to set a scale.';
    if (!page) return;
    if (!page.scales.length) {
      const none = h('div', 'sc-none');
      none.append(h('strong', '', 'No scale set.'), document.createTextNode(' Lengths show millimetres on paper until you set one.'));
      container.append(none);
      const offers = offersBlock();
      if (offers) container.appendChild(offers);
      container.appendChild(waysBlock(page));
    } else {
      container.appendChild(listBlock(page));
    }
    if (focused) {
      const again = container.querySelector(`[data-field="${focused.name}"]`);
      if (again) {
        again.focus();
        if (focused.at !== null) again.setSelectionRange(focused.at, focused.at);
      }
    }
  }

  for (const event of ['page', 'active', 'documents', 'selection']) store.on(event, render);
  render();
  return { render };
}
