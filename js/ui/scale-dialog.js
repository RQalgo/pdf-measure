// A dialog with one text field and a result that updates as you type, used to set a scale from a known dimension and to
// check one. The caller's `evaluate(text)` says what to show and which buttons to offer; the dialog never decides
// anything itself. Esc and Cancel resolve null.
//
//   evaluate(text) -> { tone: 'info'|'ok'|'warn'|'error', lines: string[], actions: [{ label, value, primary? }], enter?: value,
//                       options?: { label: string, items: [{ key, label, value }], selected: key } }
//
// `options` is a group of radio buttons (what value to use); `value` of an action or of `enter` may be a function that
// receives the chosen option's value. The choice is kept while the person keeps typing, as long as that option is still offered.
// Enter in the field takes `enter` when there is one, and does nothing otherwise, so a suggestion is never taken by accident.

import { afterRelease, guardOpeningClick } from './press.js';

const el = (tag, attrs = {}, text) => {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  if (text !== undefined) node.textContent = text;
  return node;
};

let uid = 0;

/**
 * @param {{ title: string, message?: string, label: string, hint?: string, placeholder?: string, value?: string,
 *           evaluate: (text: string) => { tone: string, lines: string[], actions: { label: string, value: any, primary?: boolean }[], enter?: any },
 *           cancelLabel?: string }} o
 * @returns {Promise<any|null>}
 */
export async function openLiveDialog({ title, message, label, hint, placeholder = '', value = '', evaluate, cancelLabel = 'Cancel' }) {
  await afterRelease();
  return new Promise((resolve) => {
    const id = `sdlg${++uid}`;
    const dialog = el('dialog', { class: 'dialog scale-dialog', 'aria-labelledby': `${id}-title` });
    const form = el('form', { novalidate: '' });
    form.appendChild(el('h2', { id: `${id}-title` }, title));
    if (message) form.appendChild(el('p', { class: 'dialog-message' }, message));

    const field = el('div', { class: 'field' });
    field.appendChild(el('label', { for: `${id}-input` }, label));
    const input = el('input', { id: `${id}-input`, type: 'text', autocomplete: 'off', placeholder, 'aria-describedby': `${id}-hint ${id}-result` });
    input.value = value;
    const line = el('div', { class: 'field-input' });
    line.appendChild(input);
    field.appendChild(line);
    if (hint) field.appendChild(el('p', { class: 'hint', id: `${id}-hint` }, hint));
    form.appendChild(field);

    const result = el('div', { class: 'scale-result', id: `${id}-result`, role: 'status', 'aria-live': 'polite' });
    form.appendChild(result);

    const optionsEl = el('fieldset', { class: 'scale-options' });
    form.appendChild(optionsEl);
    const actionsEl = el('div', { class: 'dialog-actions' });
    form.appendChild(actionsEl);
    dialog.appendChild(form);

    let answer = null;
    let enterValue;
    let chosen = null; // the key of the radio button picked
    let items = [];
    const finish = (v) => {
      answer = typeof v === 'function' ? v(items.find((i) => i.key === chosen)?.value) : v;
      dialog.close();
    };

    function update() {
      const r = evaluate(input.value);
      result.dataset.tone = r.tone;
      result.replaceChildren(...r.lines.map((text, i) => el('p', { class: i === 0 ? 'scale-result-main' : 'scale-result-more' }, text)));
      result.hidden = r.lines.length === 0;
      enterValue = r.enter;
      items = r.options?.items ?? [];
      if (!items.some((i) => i.key === chosen)) chosen = r.options?.selected ?? null;
      optionsEl.hidden = !items.length;
      optionsEl.replaceChildren();
      if (items.length) {
        optionsEl.appendChild(el('legend', {}, r.options.label));
        for (const item of items) {
          const row = el('label', { class: 'scale-option' });
          const radio = el('input', { type: 'radio', name: `${id}-value`, value: item.key });
          radio.checked = item.key === chosen;
          radio.addEventListener('change', () => {
            chosen = item.key;
          });
          row.append(radio, el('span', {}, item.label));
          optionsEl.appendChild(row);
        }
      }
      const cancel = el('button', { type: 'button', class: 'btn' }, cancelLabel);
      cancel.addEventListener('click', () => finish(null));
      const buttons = r.actions.map((a) => {
        const b = el('button', { type: 'button', class: a.primary ? 'btn btn-primary' : 'btn' }, a.label);
        b.addEventListener('click', () => finish(a.value));
        return b;
      });
      actionsEl.replaceChildren(cancel, ...buttons);
    }

    input.addEventListener('input', update);
    form.addEventListener('submit', (ev) => {
      ev.preventDefault();
      if (enterValue !== undefined && enterValue !== null) finish(enterValue);
    });
    dialog.addEventListener('close', () => {
      dialog.remove();
      resolve(answer);
    });
    update();
    document.body.appendChild(dialog);
    dialog.showModal();
    const stopGuard = guardOpeningClick();
    dialog.addEventListener('close', stopGuard);
    input.focus();
    input.select();
  });
}
