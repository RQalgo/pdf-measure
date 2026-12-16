// A small menu of the page's scales, opened from a route's row, to give that route another scale.

import { scaleText } from '../core/scale-ops.js';

/**
 * Button showing a route's scale ("1:75"); clicking it opens a menu of the page's scales.
 * @param {{ page: import('../core/model.js').PageData, route: import('../core/model.js').Route,
 *           onPick: (scaleId: string) => void }} o
 */
export function createScaleChip({ page, route, onPick }) {
  const scale = page.scales.find((s) => s.id === route.scaleId);
  const chip = document.createElement('button');
  chip.type = 'button';
  chip.className = 'route-scale';
  chip.textContent = scale ? scaleText(scale.n) : 'no scale';
  chip.title = scale ? `${scale.name}, ${scaleText(scale.n)}. Click to give this route another scale.` : 'This route has no scale. Click to choose one.';
  chip.setAttribute('aria-haspopup', 'menu');
  chip.addEventListener('click', () => open(chip, page, route, onPick));
  return chip;
}

function open(anchor, page, route, onPick) {
  const pop = document.createElement('div');
  pop.className = 'scale-pop';
  pop.setAttribute('role', 'menu');
  pop.setAttribute('aria-label', 'Scale for this route');
  const close = () => {
    document.removeEventListener('pointerdown', onDown, true);
    document.removeEventListener('keydown', onKey, true);
    pop.remove();
  };
  for (const s of page.scales) {
    const item = document.createElement('button');
    item.type = 'button';
    item.className = 'scale-pop-item';
    item.setAttribute('role', 'menuitemradio');
    item.setAttribute('aria-checked', String(s.id === route.scaleId));
    const name = document.createElement('span');
    name.textContent = s.name;
    const value = document.createElement('span');
    value.className = 'scale-pop-n';
    value.textContent = scaleText(s.n);
    item.append(name, value);
    item.addEventListener('click', () => {
      close();
      if (s.id !== route.scaleId) onPick(s.id);
    });
    pop.appendChild(item);
  }
  const onDown = (ev) => {
    if (!pop.contains(ev.target)) close();
  };
  // The menu owns the keyboard while it is open, so Delete or Backspace never reach the tools.
  const onKey = (ev) => {
    ev.stopPropagation();
    if (ev.key === 'Escape') {
      close();
      anchor.focus();
    } else if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') {
      const items = [...pop.children];
      const next = items.indexOf(document.activeElement) + (ev.key === 'ArrowDown' ? 1 : -1);
      items[(next + items.length) % items.length].focus();
      ev.preventDefault();
    }
  };
  const rect = anchor.getBoundingClientRect();
  pop.style.left = `${Math.max(8, rect.right - 200)}px`;
  pop.style.top = `${rect.bottom + 4}px`;
  document.body.appendChild(pop);
  document.addEventListener('pointerdown', onDown, true);
  document.addEventListener('keydown', onKey, true);
  (pop.querySelector('[aria-checked="true"]') ?? pop.firstElementChild).focus();
}
