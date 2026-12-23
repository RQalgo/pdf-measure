// The DN fields of one run table: one optional text field per run, made for typing down the list. What is typed is completed to
// a size pipes are made in and an odd number is rounded to the nearest one. Enter and the arrow keys go to the next field, "=" takes
// the size of the run above. An empty field beside a filled one has an arrow to take its size, and one button fills all that are empty.
// Isometric gen's right bar uses the same fields for its pipes. The styles are in app.css.

import { completeDn, DN_TYPED_MAX, DN_TYPED_MIN, fillBlanks, nearestDn } from '../core/dn-sizes.js';
import { icon } from './icons.js';

const el = (tag, className) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (tag === 'button') node.type = 'button';
  return node;
};

/**
 * @param {{ routeName: string, toast: ReturnType<typeof import('./toast.js').createToast>,
 *   onSet: (changes: { index: number, dn: number|null }[]) => boolean, what?: string, passShortcuts?: boolean }} deps
 *   `onSet` stores sizes as one step and says whether it could. `what` is what a field's row is called. With `passShortcuts`
 *   keys pressed with Ctrl or Cmd are left to the page.
 */
export function createSizeFields({ routeName, toast, onSet, what = 'run', passShortcuts = false }) {
  const capital = what.charAt(0).toUpperCase() + what.slice(1);
  /** @type {{ input: HTMLInputElement, saved: number|null, above: HTMLButtonElement, below: HTMLButtonElement }[]} */
  const fields = [];
  const fillButton = el('button', 'bd-fill');
  const text = (dn) => (dn === null ? '' : String(dn));

  /** Which arrows and buttons are there, after any change. */
  function sync() {
    fields.forEach((f, i) => {
      const empty = f.saved === null && f.input.value === '';
      const up = fields[i - 1]?.saved ?? null;
      const down = fields[i + 1]?.saved ?? null;
      const offer = (button, dn, where) => {
        button.hidden = !empty || dn === null;
        if (button.hidden) {
          button.removeAttribute('title');
          button.removeAttribute('aria-label');
          return;
        }
        button.title = `Same as the ${what} ${where}: ${dn}`;
        button.setAttribute('aria-label', `${capital} ${f.input.dataset.run}: same as the ${what} ${where}, ${dn}`);
      };
      offer(f.above, up, 'above');
      offer(f.below, down === up ? null : down, 'below');
    });
    const blanks = fields.filter((f) => f.saved === null).length;
    fillButton.hidden = !blanks || blanks === fields.length;
    fillButton.textContent = blanks === 1 ? 'Fill the empty DN' : `Fill ${blanks} empty DN`;
  }

  function set(changes) {
    const real = changes.filter(({ index, dn }) => fields[index].saved !== dn);
    if (real.length && !onSet(real)) return;
    for (const { index, dn } of changes) {
      const f = fields[index];
      f.saved = dn;
      f.input.value = text(dn);
      f.input.dataset.shown = f.input.value;
      f.input.removeAttribute('aria-invalid');
    }
    sync();
  }

  /** Stores what is in a field. */
  function store(index) {
    const { input, saved } = fields[index];
    const typed = input.value.trim();
    if (typed === text(saved)) return;
    const dn = typed === '' ? null : nearestDn(Number(typed));
    if (typed !== '' && dn === null) {
      input.setAttribute('aria-invalid', 'true');
      toast.error(`DN must be a whole number from ${DN_TYPED_MIN} to ${DN_TYPED_MAX}. It was not changed.`);
      return;
    }
    set([{ index, dn }]);
    if (dn !== null && dn !== Number(typed)) toast.info(`${Number(typed)} rounded to DN ${dn}`);
  }

  const go = (index) => (fields[index] ? fields[index].input.focus() : document.activeElement?.blur());

  /** The sizes in use, those nearest to field `index` first. */
  const usedNear = (index) => fields.map((f, i) => ({ dn: f.saved, off: Math.abs(i - index) })).filter((u) => u.dn !== null)
    .sort((a, b) => a.off - b.off).map((u) => u.dn);

  fillButton.title = `Every empty DN takes the size of the ${what} above it`;
  fillButton.addEventListener('click', () => {
    const filled = fillBlanks(fields.map((f) => f.saved));
    set(filled.map((dn, index) => ({ index, dn })));
  });

  return {
    /** Shown under the table, once some but not all runs have a size. */
    fillButton,
    /** To call when every field is made. */
    ready: sync,
    /**
     * Makes the field of the next run. `onFocus` is told when it gets (and by the mouse or not) or loses the focus.
     * @param {number|string} run its number @param {number|null} size @param {(on: boolean, byMouse: boolean) => void} onFocus
     */
    add(run, size, onFocus) {
      const index = fields.length;
      const cell = el('div', 'bd-size');
      const input = el('input', 'bd-dn');
      Object.assign(input, {
        type: 'text', inputMode: 'numeric', maxLength: 4, autocomplete: 'off', placeholder: '\u2013', value: text(size),
        title: `Pipe size (DN), optional. Enter: next ${what}. = : same as the ${what} above`,
      });
      input.dataset.run = String(run);
      input.dataset.shown = input.value;
      input.setAttribute('aria-label', `DN of ${what} ${run} of ${routeName}, optional`);
      const take = (name, from) => {
        const button = el('button', 'bd-take');
        button.tabIndex = -1; // "=" does this from the keyboard
        button.appendChild(icon(name));
        button.addEventListener('mousedown', (ev) => ev.preventDefault()); // the focus stays where it is
        button.addEventListener('click', () => set([{ index, dn: fields[index + from].saved }]));
        return button;
      };
      const field = { input, saved: size, above: take('takeAbove', -1), below: take('takeBelow', 1) };
      fields.push(field);
      let byMouse = false;
      input.addEventListener('mousedown', () => { byMouse = document.activeElement !== input; });
      input.addEventListener('focus', () => {
        input.select();
        onFocus(true, byMouse);
        byMouse = false;
      });
      input.addEventListener('blur', () => {
        store(index);
        onFocus(false, false);
      });
      input.addEventListener('input', (ev) => {
        input.removeAttribute('aria-invalid');
        const typed = input.value;
        const whole = ev.inputType?.startsWith('insert') && input.selectionEnd === typed.length ? completeDn(typed, usedNear(index)) : null;
        if (whole !== null) {
          input.value = String(whole);
          input.setSelectionRange(typed.length, input.value.length); // the added digits are selected, so typing on replaces them
        }
        sync();
      });
      input.addEventListener('keydown', (ev) => {
        const changed = input.value !== text(field.saved);
        if (ev.key === 'Escape' && !changed) return; // closes the dialog
        if (passShortcuts && (ev.ctrlKey || ev.metaKey)) return;
        ev.stopPropagation();
        if (ev.key === 'Escape') {
          input.value = text(field.saved);
          input.removeAttribute('aria-invalid');
          sync();
        } else if (ev.key === 'Enter' || ev.key === 'ArrowDown') go(index + 1);
        else if (ev.key === 'ArrowUp') {
          if (index > 0) go(index - 1);
        } else if (ev.key === '=') {
          const near = fields[index - 1]?.saved ?? fields[index + 1]?.saved ?? null;
          if (near !== null) {
            set([{ index, dn: near }]);
            go(index + 1);
          }
        } else return;
        ev.preventDefault();
      });
      cell.addEventListener('click', (ev) => ev.stopPropagation()); // a click on the row shows the run
      cell.append(input, field.above, field.below);
      return { cell, input };
    },
  };
}
