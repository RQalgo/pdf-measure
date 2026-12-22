// The small popover opened by a DN cell of the route breakdown dialog: the pipe size of that row, set by typing it, or given
// back to the app's guess. A row made of several parts (points the user put along it) can be set as a whole or part by part.

import { DN_MAX, DN_MIN, isDn } from '../core/model.js';
import { STANDARD } from '../core/pipe-sizes.js';
import { openPopover } from './popover.js';

const h = (tag, className, text) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
};

/** @param {{ onClose?: () => void }} [deps] */
export function createSizePopover({ onClose } = {}) {
  let close = null;
  let shown = null;

  /**
   * @param {HTMLElement} anchor the cell's button
   * @param {{ title: string, size: Size, parts: { length: string, size: Size }[], onPoint: (index: number|null) => void,
   *   onSet: (dn: number|null, index: number|null) => void }} opts `parts`: those of the row; `index` null is the whole row.
   *   `onPoint` marks what the person points at or chooses. `onSet(null, null)` gives the row back to the app
   * @typedef {{ dn: number, how: string, why: string }|null} Size
   */
  function open(anchor, { title, size, parts, onPoint, onSet }) {
    close?.();
    const pop = h('div', 'rscale-pop size-pop');
    pop.setAttribute('role', 'dialog');
    pop.setAttribute('aria-label', `Pipe size, ${title}`);
    let chosen = null; // the part the size is for; null for the whole row
    const set = (dn, index) => {
      shut();
      anchor.focus(); // so the redraw that follows puts the focus back on this cell
      onSet(dn, index);
    };

    const form = h('form', 'size-form');
    form.noValidate = true;
    const label = h('label', 'size-label', 'DN');
    const input = h('input', 'size-input');
    Object.assign(input, { type: 'number', min: String(DN_MIN), max: String(DN_MAX), step: '1', value: size ? String(size.dn) : '' });
    input.setAttribute('list', 'size-standard');
    label.appendChild(input);
    const list = h('datalist');
    list.id = 'size-standard';
    for (const dn of STANDARD) list.appendChild(h('option')).value = String(dn);
    const ok = h('button', 'btn btn-primary size-set', 'Set');
    ok.type = 'submit';
    const error = h('p', 'size-error');
    error.setAttribute('role', 'alert');
    input.addEventListener('input', () => { error.textContent = ''; });
    form.append(label, list, ok, error);
    form.addEventListener('submit', (ev) => {
      ev.preventDefault();
      const dn = Number(input.value);
      if (isDn(dn)) set(dn, chosen);
      else error.textContent = `Type a whole number from ${DN_MIN} to ${DN_MAX}.`;
    });

    const why = (of) => (of ? of.why : 'Nothing to go by');
    const state = h('p', 'rscale-state', why(size));
    pop.append(h('p', 'rscale-title', title), state);
    if (parts.length > 1) {
      const choices = h('fieldset', 'size-parts');
      choices.appendChild(h('legend', '', 'Applies to'));
      [null, ...parts.keys()].forEach((index) => {
        const choice = h('label', 'size-part');
        const radio = h('input');
        Object.assign(radio, { type: 'radio', name: 'size-part', checked: index === null });
        radio.addEventListener('change', () => {
          chosen = index;
          const of = index === null ? size : parts[index].size;
          input.value = of ? String(of.dn) : '';
          state.textContent = why(of);
          error.textContent = '';
          onPoint(index);
        });
        choice.addEventListener('mouseenter', () => onPoint(index));
        choice.addEventListener('mouseleave', () => onPoint(chosen));
        choice.append(radio, index === null ? 'Whole run' : `Part ${index + 1} (${parts[index].length})`);
        choices.appendChild(choice);
      });
      pop.appendChild(choices);
    }
    pop.appendChild(form);
    if (size?.how === 'user') {
      const back = h('button', 'btn size-back', 'Use the app\u2019s guess');
      back.type = 'button';
      back.addEventListener('click', () => set(null, null));
      pop.appendChild(back);
    }
    shown = pop;
    const shut = openPopover(anchor, pop, onClose);
    close = () => {
      shut();
      close = null;
    };
    input.focus();
    input.select();
  }

  return {
    open,
    close: () => close?.(),
    get isOpen() { return !!shown?.isConnected; },
  };
}
