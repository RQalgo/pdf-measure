// Help dialog: the way of working in five steps, then the mouse actions and keyboard shortcuts, read from shortcuts.js.
// Opened by the ? button at the right of the top bar, or by ? or F1.

import { GUIDE_URL, HELP_KEYS, KEYS, MOUSE, STEPS } from './shortcuts.js';

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

/** The dialog body, built from text only. */
export function helpContent() {
  const root = el('div', 'help');

  const steps = el('ol', 'help-steps');
  for (const [name, text] of STEPS) {
    const li = el('li');
    li.append(el('strong', '', name), ` – ${text}`);
    steps.appendChild(li);
  }
  root.appendChild(steps);

  const columns = el('div', 'help-columns');
  const mouse = el('section', 'help-col');
  mouse.appendChild(el('h3', '', 'Mouse'));
  const mouseList = el('dl', 'help-list');
  for (const [what, result] of MOUSE) mouseList.append(el('dt', '', what), el('dd', '', result));
  mouse.appendChild(mouseList);

  const keys = el('section', 'help-col');
  keys.appendChild(el('h3', '', 'Keyboard'));
  const keyList = el('dl', 'help-list help-keys');
  for (const { keys: k, what } of KEYS) keyList.append(el('dt', '', k), el('dd', '', what));
  keys.appendChild(keyList);
  columns.append(mouse, keys);
  root.appendChild(columns);

  const more = el('p', 'help-more');
  const link = el('a', '', 'Read the full user guide');
  link.href = GUIDE_URL;
  link.target = '_blank';
  link.rel = 'noopener';
  more.append(link, ' (opens in a new tab).');
  root.appendChild(more);
  return root;
}

/**
 * @param {{ button: HTMLElement, dialogs: ReturnType<typeof import('./dialogs.js').createDialogs>,
 *           tools: ReturnType<typeof import('../tools/manager.js').createToolManager> }} deps
 */
export function createHelp({ button, dialogs, tools }) {
  let open = false;
  async function show() {
    if (open) return;
    open = true;
    try {
      await dialogs.alert({ title: 'How to use PDF Measure', content: helpContent(), okLabel: 'Close', wide: true, className: 'help-dialog' });
    } finally {
      open = false;
    }
  }
  button.addEventListener('click', show);
  for (const key of HELP_KEYS) tools.addShortcut(key, show);
  return { show };
}
