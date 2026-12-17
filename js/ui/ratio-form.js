// A small form for typing a scale ratio: "1 : [100] Set". Used in the Scale section and in a route's scale popover.
// Unlikely values (below 1:1 or above 1:5000) are not taken by Enter: they show a warning with a button to use them anyway.
// What cannot be read is explained under the field, and the field keeps what was typed.

import { isPlausibleN, scaleText } from '../core/scale-ops.js';
import { ScaleError, parseRatio } from '../core/scale.js';

const h = (tag, className, text) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
};

/**
 * `original` is the text the field was filled with: setting it again unchanged calls `onSame` and sets nothing, so a measured
 * scale is not rounded by an edit that changed nothing.
 * @param {{ value?: string, original?: string, onSame?: () => void, onInput?: (text: string) => void, onSet: (n: number) => void, setLabel?: string,
 *           ariaLabel?: string, extra?: HTMLElement[] }} o
 * @returns {{ el: HTMLFormElement, input: HTMLInputElement }}
 */
export function createRatioForm({ value = '', original = null, onSame, onInput, onSet, setLabel = 'Set', ariaLabel = 'Scale ratio: the number after 1 :', extra = [] }) {
  const form = h('form', 'sc-ratio');
  form.noValidate = true;
  const input = h('input', 'sc-input sc-input-ratio');
  input.type = 'text';
  input.value = value;
  input.placeholder = '100';
  input.dataset.field = 'ratio';
  input.autocomplete = 'off';
  input.setAttribute('inputmode', 'decimal');
  input.setAttribute('aria-label', ariaLabel);
  input.addEventListener('input', () => {
    onInput?.(input.value);
    input.removeAttribute('aria-invalid');
    error.textContent = '';
    warn.replaceChildren();
  });
  const set = h('button', 'btn sc-set', setLabel);
  set.type = 'submit';
  const line = h('div', 'sc-line');
  line.append(h('span', 'sc-static', '1 :'), input, set, ...extra);
  const error = h('p', 'sc-error');
  error.setAttribute('role', 'alert');
  const warn = h('div', 'sc-warn-box');
  form.append(line, error, warn);

  form.addEventListener('submit', (ev) => {
    ev.preventDefault();
    warn.replaceChildren();
    if (original !== null && input.value.trim() === original) {
      onSame?.();
      return;
    }
    try {
      const n = parseRatio(input.value);
      if (isPlausibleN(n)) {
        onSet(n);
        return;
      }
      const use = h('button', 'btn', `Use ${scaleText(n)} anyway`);
      use.type = 'button';
      use.addEventListener('click', () => onSet(n));
      warn.append(h('p', 'sc-warning', `${scaleText(n)} is unusual for a building drawing, where scales run from about 1:1 to 1:5000. Check the number.`), use);
    } catch (err) {
      if (!(err instanceof ScaleError)) throw err;
      error.textContent = err.message;
      input.setAttribute('aria-invalid', 'true');
      input.focus();
    }
  });
  return { el: form, input };
}
