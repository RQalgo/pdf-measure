// The tool column. Every planned tool has a button; it is disabled until a tool with the same id is
// registered with the tool manager, so later tasks only call `tools.register(...)`.

import { icon } from './icons.js';
import { TOOL_KEYS } from './shortcuts.js';

export const TOOL_DEFS = [
  { id: 'select', label: 'Select and edit', icon: 'select' },
  { id: 'scale', label: 'Set scale', icon: 'scale' },
  { id: 'trace', label: 'Trace route', icon: 'trace' },
  { id: 'measure', label: 'Quick measure', icon: 'measure' },
  { id: 'fitting', label: 'Place fitting', icon: 'fitting' },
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
      button.title = available ? `${def.label} (${def.key.toUpperCase()})` : `${def.label} (not available yet)`;
      button.setAttribute('aria-pressed', String(active === def.id));
    }
  }

  for (const def of TOOL_DEFS) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'tool';
    button.dataset.tool = def.id;
    button.setAttribute('aria-label', def.label);
    button.appendChild(icon(def.icon));
    button.addEventListener('click', () => tools.use(def.id));
    container.appendChild(button);
    buttons.set(def.id, button);
    tools.addShortcut(def.key, () => tools.has(def.id) && tools.use(def.id));
  }

  tools.on('register', refresh);
  tools.on('change', refresh);
  refresh();
  return { refresh };
}
