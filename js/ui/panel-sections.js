// Makes each section of the side panel collapsible: its heading becomes a button that hides or shows the section's body.
// The state is kept for the session only. Headings stay at the top of the panel while their section scrolls.

/** @param {HTMLElement} panel the element holding the `.panel-section` elements */
export function createPanelSections(panel) {
  const sections = new Map();
  for (const section of panel.querySelectorAll('.panel-section')) {
    const heading = section.querySelector('h2');
    const body = section.querySelector('.panel-body');
    if (!heading || !body) continue;
    const toggle = document.createElement('button');
    toggle.type = 'button';
    toggle.className = 'section-toggle';
    toggle.textContent = heading.textContent;
    toggle.setAttribute('aria-expanded', 'true');
    toggle.setAttribute('aria-controls', body.id);
    toggle.title = 'Collapse or expand this section';
    heading.replaceChildren(toggle);
    const set = (open) => {
      section.classList.toggle('collapsed', !open);
      toggle.setAttribute('aria-expanded', String(open));
    };
    toggle.addEventListener('click', () => set(section.classList.contains('collapsed')));
    sections.set(body.id, set);
  }
  return {
    /** Opens the section whose body has this id. */
    open: (bodyId) => sections.get(bodyId)?.(true),
  };
}
