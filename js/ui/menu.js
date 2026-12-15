// A small pop-up list: used for the tab right-click menu, the list of open files and the list of pages.
// Arrow keys move, Enter picks, Esc closes. It closes when the user clicks elsewhere or the window changes.

/**
 * @typedef {{ label: string, detail?: string, mark?: string, current?: boolean, disabled?: boolean,
 *             separator?: boolean, run?: () => void }} MenuItem
 * @param {{ items: MenuItem[], role?: 'menu'|'listbox', label: string,
 *           at: { x: number, y: number } | { rect: DOMRect, up?: boolean }, returnFocus?: HTMLElement,
 *           className?: string }} opts
 *   `at` is a point (right-click) or the rectangle of the button that opened the list; with `up` the list
 *   opens above that rectangle.
 * @returns {{ close: () => void, element: HTMLElement }}
 */
export function showMenu({ items, role = 'menu', label, at, returnFocus, className = '' }) {
  const menu = document.createElement('div');
  menu.className = `menu ${className}`.trim();
  menu.setAttribute('role', role);
  menu.setAttribute('aria-label', label);
  const itemRole = role === 'listbox' ? 'option' : 'menuitem';
  const buttons = [];

  for (const item of items) {
    if (item.separator) {
      const rule = document.createElement('div');
      rule.className = 'menu-separator';
      rule.setAttribute('role', 'separator');
      menu.appendChild(rule);
      continue;
    }
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'menu-item';
    button.setAttribute('role', itemRole);
    button.tabIndex = -1;
    button.disabled = !!item.disabled;
    if (item.current) button.setAttribute(role === 'listbox' ? 'aria-selected' : 'aria-current', 'true');
    const mark = document.createElement('span');
    mark.className = 'menu-mark';
    if (item.mark) {
      mark.classList.add('on');
      mark.title = item.mark;
      mark.setAttribute('role', 'img');
      mark.setAttribute('aria-label', item.mark);
    }
    const text = document.createElement('span');
    text.className = 'menu-label';
    text.textContent = item.label;
    button.append(mark, text);
    if (item.detail) {
      const detail = document.createElement('span');
      detail.className = 'menu-detail';
      detail.textContent = item.detail;
      button.appendChild(detail);
    }
    button.addEventListener('click', () => {
      close();
      item.run?.();
    });
    menu.appendChild(button);
    buttons.push(button);
  }

  function close(restoreFocus = true) {
    if (!menu.isConnected) return;
    menu.remove();
    document.removeEventListener('pointerdown', onOutside, true);
    window.removeEventListener('blur', onWindowChange);
    window.removeEventListener('resize', onWindowChange);
    if (restoreFocus && returnFocus?.isConnected) returnFocus.focus();
  }
  const onOutside = (ev) => {
    if (!menu.contains(ev.target)) close(false);
  };
  const onWindowChange = () => close(false);

  menu.addEventListener('keydown', (ev) => {
    // Nothing typed in a list should reach the app's shortcuts.
    ev.stopPropagation();
    const enabled = buttons.filter((b) => !b.disabled);
    const index = enabled.indexOf(document.activeElement);
    const go = (i) => {
      ev.preventDefault();
      enabled[(i + enabled.length) % enabled.length]?.focus();
    };
    if (ev.key === 'ArrowDown') go(index + 1);
    else if (ev.key === 'ArrowUp') go(index < 0 ? -1 : index - 1);
    else if (ev.key === 'Home') go(0);
    else if (ev.key === 'End') go(-1);
    else if (ev.key === 'Escape') {
      ev.preventDefault();
      close();
    } else if (ev.key === 'Tab') close(false);
  });

  document.body.appendChild(menu);
  const box = menu.getBoundingClientRect();
  const margin = 6;
  let left;
  let top;
  if ('rect' in at) {
    left = at.rect.left;
    top = at.up ? at.rect.top - box.height - 2 : at.rect.bottom + 2;
  } else {
    left = at.x;
    top = at.y;
  }
  left = Math.max(margin, Math.min(left, window.innerWidth - box.width - margin));
  top = Math.max(margin, Math.min(top, window.innerHeight - box.height - margin));
  menu.style.left = `${left}px`;
  menu.style.top = `${top}px`;

  document.addEventListener('pointerdown', onOutside, true);
  window.addEventListener('blur', onWindowChange);
  window.addEventListener('resize', onWindowChange);
  const first = buttons.find((b) => b.hasAttribute('aria-selected') || b.hasAttribute('aria-current')) ?? buttons.find((b) => !b.disabled);
  first?.focus();
  first?.scrollIntoView({ block: 'nearest' });
  return { close, element: menu };
}
