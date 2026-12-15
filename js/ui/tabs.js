// The tab strip of open files. Basic version: one tab per file, click to switch, x to close.
// Task 4 extends it with page navigation.

import { icon } from './icons.js';

/**
 * @param {{ container: HTMLElement, store: ReturnType<typeof import('../core/store.js').createStore>,
 *           onClose: (docId: string) => void }} deps
 */
export function createTabs({ container, store, onClose }) {
  function render() {
    container.replaceChildren();
    for (const doc of store.project.documents) {
      const tab = document.createElement('div');
      tab.className = 'tab';
      tab.setAttribute('role', 'tab');
      tab.setAttribute('aria-selected', String(doc.id === store.activeDocId));
      tab.dataset.docId = doc.id;

      const label = document.createElement('button');
      label.type = 'button';
      label.className = 'tab-label';
      label.textContent = doc.name;
      label.title = doc.name;
      label.addEventListener('click', () => store.setActive(doc.id, 0));

      const close = document.createElement('button');
      close.type = 'button';
      close.className = 'tab-close';
      close.setAttribute('aria-label', `Close ${doc.name}`);
      close.title = 'Close file';
      close.appendChild(icon('close'));
      close.addEventListener('click', () => onClose(doc.id));

      tab.append(label, close);
      container.appendChild(tab);
    }
  }
  store.on('documents', render);
  store.on('active', render);
  render();
  return { render };
}
