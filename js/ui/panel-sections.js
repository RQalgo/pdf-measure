// Makes each section of the side panel collapsible: its heading becomes a button that hides or shows the section's body.
// A section can show a short summary beside its name, so a collapsed one still says what it holds ("SCALE  1:100").
// A section starts open unless listed as collapsed. The state is kept for the session only. Headings stay at the top of the panel while their section scrolls.

/**
 * @param {HTMLElement} panel the element holding the `.panel-section` elements
 * @param {{ collapsed?: string[] }} [opts] ids of the section bodies that start collapsed
 */
export function createPanelSections(panel, { collapsed = [] } = {}) {
  /** @type {Map<string, { set: (open: boolean) => void, isOpen: () => boolean, summary: HTMLElement, listeners: Set<(open: boolean) => void> }>} */
  const sections = new Map();
  for (const section of panel.querySelectorAll('.panel-section')) {
    const heading = section.querySelector('h2');
    const body = section.querySelector('.panel-body');
    if (!heading || !body) continue;
    const toggle = document.createElement('button');
    toggle.type = 'button';
    toggle.className = 'section-toggle';
    const name = document.createElement('span');
    name.className = 'section-name';
    name.textContent = heading.textContent;
    const summary = document.createElement('span');
    summary.className = 'section-summary';
    summary.hidden = true;
    toggle.append(name, summary);
    toggle.setAttribute('aria-controls', body.id);
    toggle.title = 'Collapse or expand this section';
    heading.replaceChildren(toggle);
    const isOpen = () => !section.classList.contains('collapsed');
    const set = (open) => {
      section.classList.toggle('collapsed', !open);
      toggle.setAttribute('aria-expanded', String(open));
    };
    set(!collapsed.includes(body.id));
    const listeners = new Set();
    // Only a click by the person is reported: a section opened or closed by the app is not.
    toggle.addEventListener('click', () => {
      set(!isOpen());
      for (const fn of listeners) fn(isOpen());
    });
    sections.set(body.id, { set, isOpen, summary, listeners });
  }
  return {
    /** Opens or closes the section (the app's doing, not the person's). */
    setOpen: (bodyId, open) => sections.get(bodyId)?.set(open),
    isOpen: (bodyId) => sections.get(bodyId)?.isOpen() ?? false,
    /** The text beside the name, always visible; `warn` draws it in the warning colour. Empty text hides it. */
    setSummary(bodyId, text, { warn = false } = {}) {
      const s = sections.get(bodyId)?.summary;
      if (!s) return;
      s.textContent = text;
      s.hidden = !text;
      s.classList.toggle('section-summary-warn', warn);
    },
    /** Calls `fn(open)` when the person clicks the heading. */
    onToggle(bodyId, fn) {
      sections.get(bodyId)?.listeners.add(fn);
    },
  };
}
