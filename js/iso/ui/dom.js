// Small builders for the panels of Isometric gen. Text goes in with textContent only.

import { icon } from '../../ui/icons.js';

/**
 * An element. `props`: `class`, `text`, `on` (event name -> handler) and any attribute; false, null and undefined are left
 * out. `children` may hold nulls.
 */
export function el(tag, props = {}, children = []) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value === false || value === null || value === undefined) continue;
    if (key === 'text') node.textContent = value;
    else if (key === 'on') for (const [name, run] of Object.entries(value)) node.addEventListener(name, run);
    else if (key === 'value') node.value = value;
    else node.setAttribute(key, value === true ? '' : value);
  }
  node.append(...children.filter(Boolean));
  return node;
}

/**
 * A button that shows an icon; its name is the tooltip and what a screen reader says. `key` keeps the focus on it when
 * the panel is drawn again.
 */
export function iconButton(name, label, run, { cls = '', pressed, disabled = false, key, title = label } = {}) {
  const button = el('button', {
    type: 'button', class: `ib ${cls}`.trim(), 'aria-label': label, title, disabled, 'data-key': key ?? label,
    'aria-pressed': pressed === undefined ? null : String(pressed), on: { click: run },
  });
  if (name) button.append(typeof name === 'string' ? icon(name) : name);
  return button;
}

/** Puts new content in a panel and keeps the focus on the same control and the scrolling where it was. */
export function redraw(container, ...content) {
  const active = container.contains(document.activeElement) ? document.activeElement.getAttribute('data-key') : null;
  const top = container.scrollTop;
  container.replaceChildren(...content.filter(Boolean));
  container.scrollTop = top;
  if (active) focusKey(container, active);
}

export function focusKey(container, key) {
  const node = container.querySelector(`[data-key="${CSS.escape(key)}"]`);
  node?.focus();
  if (node instanceof HTMLInputElement) node.select();
  return node;
}
