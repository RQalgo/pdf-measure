// The tool buttons in the top bar. Every planned tool has a button; it is disabled until a tool with the same id is
// registered with the tool manager, so later tasks only call `tools.register(...)`.

import { icon } from './icons.js';
import { TOOL_KEYS } from './shortcuts.js';
import { AUTO_TRACES } from '../tools/auto-trace.js';

export const TOOL_DEFS = [
  { id: 'select', label: 'Select and edit', icon: 'select' },
  { id: 'trace', label: 'Trace route', icon: 'trace' },
  ...AUTO_TRACES.map(({ id, number, about }) => ({ id, label: `Auto-trace ${number}: ${about}`, icon: 'autoTrace', number })),
  { id: 'measure', label: 'Quick measure', icon: 'measure' },
  { id: 'fitting', label: 'Place tee', icon: 'fitting' },
].map((def) => ({ ...def, key: TOOL_KEYS[def.id] }));

/**
 * @param {{ container: HTMLElement, tools: ReturnType<typeof import('../tools/manager.js').createToolManager> }} deps
 */
export function createToolbar({ container, tools }) {
  const buttons = new Map();

  function refresh() {
    const active = tools.active ? tools.active.id : null;
    for (const def of TOOL_DEFS) {
      const button = buttons.get(def.id);
      const available = tools.has(def.id);
      button.disabled = !available;
      const name = available ? (def.key ? `${def.label} (${def.key.toUpperCase()})` : def.label) : `${def.label} (not available yet)`;
      button.title = name;
      button.setAttribute('aria-label', name);
      button.setAttribute('aria-pressed', String(active === def.id));
    }
  }

  for (const def of TOOL_DEFS) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'btn btn-icon tool';
    button.dataset.tool = def.id;
    button.appendChild(icon(def.icon));
    if (def.number) {
      const number = document.createElement('span');
      number.className = 'tool-number';
      number.textContent = String(def.number);
      number.setAttribute('aria-hidden', 'true');
      button.appendChild(number);
    }
    button.addEventListener('click', () => tools.use(def.id));
    container.appendChild(button);
    buttons.set(def.id, button);
    if (def.key) tools.addShortcut(def.key, () => tools.has(def.id) && tools.use(def.id));
  }

  tools.on('register', refresh);
  tools.on('change', refresh);
  refresh();
  return { refresh };
}
