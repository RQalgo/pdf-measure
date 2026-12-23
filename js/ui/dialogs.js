// Small promise-based modal dialogs on the native <dialog> element.
//
//   const v = await dialogs.prompt({ title: 'Set scale', fields: [{ name: 'n', label: 'Scale 1:', type: 'number', min: 1 }] });
//   // v is { n: 100 }, or null if the user cancelled
//   if (await dialogs.confirm({ title: 'Delete route?', okLabel: 'Delete', danger: true })) ...
//
// Enter submits, Esc cancels, and invalid fields show a message instead of closing the dialog.

/**
 * @typedef {{ value: string, label: string }} Option
 * @typedef {{ name: string, label: string, type?: 'text'|'number'|'password'|'select', value?: string|number,
 *             options?: (string|Option)[], required?: boolean, min?: number, max?: number,
 *             unit?: string, hint?: string,
 *             validate?: (value: string|number, all: Record<string, any>) => string|null|undefined }} Field
 */

/**
 * Reads a number the way Task 3's parseLength does. A comma is a thousands separator only in exact groups of
 * three digits and the first group does not start with 0 ("5,600", "1,234.5"; not "0,500"); anything else with a comma is refused, never guessed ("12,5" is not 12.5).
 * Returns NaN if it is not a number.
 */
export function parseNumber(text) {
  const t = String(text).trim();
  if (/^[+-]?[1-9]\d{0,2}(,\d{3})+(\.\d+)?$/.test(t)) return Number(t.replace(/,/g, ''));
  return /^[+-]?(\d+\.?\d*|\.\d+)$/.test(t) ? Number(t) : NaN;
}

/**
 * Checks raw field values (as typed) against their field definitions. Pure, so it can be tested without a page.
 * @param {Field[]} fields
 * @param {Record<string, string>} raw
 * @returns {{ values: Record<string, string|number>, errors: Record<string, string> }}
 */
export function validateFields(fields, raw) {
  const values = {};
  const errors = {};
  for (const f of fields) {
    const type = f.type ?? 'text';
    // A password is taken exactly as typed: spaces can belong to it.
    const text = type === 'password' ? String(raw[f.name] ?? '') : String(raw[f.name] ?? '').trim();
    const required = f.required ?? true;
    if (text === '') {
      if (required) errors[f.name] = `Enter a value for ${f.label.replace(/[:\s]+$/, '').toLowerCase()}.`;
      values[f.name] = type === 'number' ? null : '';
      continue;
    }
    if (type === 'number') {
      const n = parseNumber(text);
      if (!Number.isFinite(n)) errors[f.name] = text.includes(',') ? 'Use a point for decimals, for example 12.5.' : 'Enter a number, for example 12.5.';
      else if (f.min !== undefined && n < f.min) errors[f.name] = `Enter a number of at least ${f.min}.`;
      else if (f.max !== undefined && n > f.max) errors[f.name] = `Enter a number of at most ${f.max}.`;
      values[f.name] = n;
    } else {
      values[f.name] = text;
    }
  }
  for (const f of fields) {
    if (errors[f.name] || !f.validate || values[f.name] === '' || values[f.name] === null) continue;
    const message = f.validate(values[f.name], values);
    if (message) errors[f.name] = message;
  }
  return { values, errors };
}

function el(tag, attrs = {}, text) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  if (text !== undefined) node.textContent = text;
  return node;
}

import { afterRelease, guardOpeningClick } from './press.js';

let uid = 0;

export function createDialogs() {
  let queue = Promise.resolve();

  function open({ title, message, content = null, wide = false, className = '', focusField = null, requireAll = false, fields = [], okLabel = 'OK', cancelLabel = 'Cancel', otherLabel = null, focus = null, danger = false, showCancel = true, setup = null, onSubmit = null }) {
    const run = async () => {
      await afterRelease();
      return new Promise((resolve) => {
        const id = `dlg${++uid}`;
        const dialog = el('dialog', { class: `${wide ? 'dialog dialog-wide' : 'dialog'}${className ? ` ${className}` : ''}`, 'aria-labelledby': `${id}-title` });
        const form = el('form', { novalidate: '' });
        form.appendChild(el('h2', { id: `${id}-title` }, title));
        if (message) form.appendChild(el('p', { class: 'dialog-message' }, message));
        if (content) form.appendChild(content); // a node built by the caller from text only, never from markup

        /** @type {Record<string, { input: HTMLInputElement|HTMLSelectElement, error: HTMLElement }>} */
        const controls = {};
        fields.forEach((f, i) => {
          const type = f.type ?? 'text';
          const fid = `${id}-f${i}`;
          const row = el('div', { class: 'field' });
          row.appendChild(el('label', { for: fid }, f.label));
          let input;
          if (type === 'select') {
            input = el('select', { id: fid, name: f.name });
            for (const o of f.options ?? []) {
              const opt = typeof o === 'string' ? { value: o, label: o } : o;
              const node = el('option', { value: opt.value }, opt.label);
              if (String(f.value ?? '') === opt.value) node.selected = true;
              input.appendChild(node);
            }
          } else {
            input = el('input', { id: fid, name: f.name, type: type === 'password' ? 'password' : 'text', autocomplete: 'off' });
            if (type === 'number') input.setAttribute('inputmode', 'decimal');
            input.value = f.value === undefined || f.value === null ? '' : String(f.value);
          }
          const line = el('div', { class: 'field-input' });
          line.appendChild(input);
          if (f.unit) line.appendChild(el('span', { class: 'unit' }, f.unit));
          row.appendChild(line);
          const describedBy = [];
          if (f.hint) {
            row.appendChild(el('p', { class: 'hint', id: `${fid}-hint` }, f.hint));
            describedBy.push(`${fid}-hint`);
          }
          const error = el('p', { class: 'error', id: `${fid}-err`, role: 'alert' });
          row.appendChild(error);
          describedBy.push(`${fid}-err`);
          input.setAttribute('aria-describedby', describedBy.join(' '));
          controls[f.name] = { input, error };
          form.appendChild(row);
        });

        const actions = el('div', { class: 'dialog-actions' });
        let cancelBtn = null;
        if (showCancel) {
          cancelBtn = el('button', { type: 'button', class: 'btn' }, cancelLabel);
          actions.appendChild(cancelBtn);
        }
        const otherBtn = otherLabel ? el('button', { type: 'button', class: 'btn' }, otherLabel) : null;
        if (otherBtn) actions.appendChild(otherBtn);
        const okBtn = el('button', { type: 'submit', class: danger ? 'btn btn-danger' : 'btn btn-primary' }, okLabel);
        actions.appendChild(okBtn);
        form.appendChild(actions);
        dialog.appendChild(form);
        if (requireAll) {
          // OK stays off until every field has an answer: used where no answer may be preselected.
          const update = () => { okBtn.disabled = fields.some((f) => controls[f.name].input.value === ''); };
          form.addEventListener('change', update);
          update();
        }
        setup?.(okBtn);

        let result = null;
        const finish = (value) => {
          result = value;
          dialog.close();
        };
        form.addEventListener('submit', (ev) => {
          ev.preventDefault();
          // Called inside the click or key press itself, for what a browser only allows there (opening a tab).
          onSubmit?.();
          if (!fields.length) return finish(true);
          const raw = {};
          for (const f of fields) raw[f.name] = controls[f.name].input.value;
          const { values, errors } = validateFields(fields, raw);
          let first = null;
          for (const f of fields) {
            const { input, error } = controls[f.name];
            error.textContent = errors[f.name] ?? '';
            input.toggleAttribute('aria-invalid', !!errors[f.name]);
            if (errors[f.name] && !first) first = input;
          }
          if (first) first.focus();
          else finish(values);
        });
        cancelBtn?.addEventListener('click', () => finish(null));
        otherBtn?.addEventListener('click', () => finish('other'));
        dialog.addEventListener('close', () => {
          dialog.remove();
          resolve(result);
        });
        document.body.appendChild(dialog);
        dialog.showModal();
        const stopGuard = guardOpeningClick();
        dialog.addEventListener('close', stopGuard);
        const firstInput = fields.length ? controls[focusField && controls[focusField] ? focusField : fields[0].name].input : null;
        if (firstInput) {
          firstInput.focus();
          if (firstInput instanceof HTMLInputElement) firstInput.select();
        } else (focus ?? (danger && cancelBtn ? cancelBtn : okBtn)).focus();
      });
    };
    const next = queue.then(run, run);
    queue = next.catch(() => {});
    return next;
  }

  return {
    /** @param {{ title: string, message?: string, fields: Field[], okLabel?: string, cancelLabel?: string }} opts
     *  @returns {Promise<Record<string, string|number>|null>} the values, or null if cancelled */
    prompt: (opts) => open(opts),
    /** @returns {Promise<boolean>} */
    async confirm(opts) {
      return (await open({ ...opts, fields: [] })) === true;
    },
    /** Two ways to go on, or neither. @returns {Promise<'ok'|'other'|null>} */
    async choose(opts) {
      const result = await open({ ...opts, fields: [] });
      return result === true ? 'ok' : result;
    },
    /** A message with one OK button. @returns {Promise<void>} */
    async alert(opts) {
      await open({ ...opts, fields: [], showCancel: false });
    },
  };
}
