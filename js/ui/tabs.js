// The tab strip of open files.
//   - names show in full while the row has room; in a full row they are shortened in the middle, down to a minimum, and
//     the full name is the tooltip
//   - the strip scrolls (mouse wheel) and a list of all files sits at its right end
//   - the active tab is always scrolled into view
//   - a dot marks files that have routes or measurements
//   - close with the x or a middle click; right-click for Close, Close others, Close all
//   - drag a tab to reorder
//   - Alt+Left / Alt+Right and [ / ] go to the previous and next file

import { icon } from './icons.js';
import { isTypingTarget } from '../tools/manager.js';
import { showMenu } from './menu.js';
import { displayName, tabLabels } from './names.js';

const MIN_CHARS = 26; // a full row shortens names to this, then scrolls
const MAX_CHARS = 90; // however much room there is

/** True when any page of the document has a route or a measurement. */
const hasMeasurements = (doc) => Object.values(doc.pages).some((p) => p.routes.length > 0 || p.measures.length > 0);

/**
 * @param {{ container: HTMLElement, store: ReturnType<typeof import('../core/store.js').createStore>,
 *           tools: ReturnType<typeof import('../tools/manager.js').createToolManager>,
 *           onClose: (docIds: string[]) => void }} deps
 */
export function createTabs({ container, store, tools, onClose }) {
  const strip = document.createElement('div');
  strip.className = 'tabs-strip';
  strip.setAttribute('role', 'tablist');
  strip.setAttribute('aria-label', 'Open files');
  const empty = document.createElement('span');
  empty.className = 'tabs-empty';
  empty.textContent = 'No files open';
  const listButton = document.createElement('button');
  listButton.type = 'button';
  listButton.className = 'tabs-list-button';
  listButton.setAttribute('aria-haspopup', 'menu');
  listButton.title = 'All open files';
  listButton.setAttribute('aria-label', 'All open files');
  listButton.appendChild(icon('chevron'));
  container.replaceChildren(strip, empty, listButton);

  /** @type {Map<string, HTMLElement>} */
  const nodes = new Map();

  function makeTab(doc) {
    const tab = document.createElement('div');
    tab.className = 'tab';
    tab.setAttribute('role', 'tab');
    tab.draggable = true;
    tab.dataset.docId = doc.id;

    const label = document.createElement('button');
    label.type = 'button';
    label.className = 'tab-label';
    label.addEventListener('click', () => store.setActive(doc.id));

    const mark = document.createElement('span');
    mark.className = 'tab-mark';
    mark.setAttribute('role', 'img');
    mark.setAttribute('aria-label', 'Has routes or measurements');
    mark.title = 'Has routes or measurements';

    const close = document.createElement('button');
    close.type = 'button';
    close.className = 'tab-close';
    close.setAttribute('aria-label', `Close ${doc.name}`);
    close.title = 'Close file (middle-click on the tab also closes it)';
    close.appendChild(icon('close'));
    close.addEventListener('click', () => onClose([doc.id]));

    tab.append(label, mark, close);

    // Middle click closes, but only when the press and the release are on the same tab. The press is
    // cancelled so the browser does not start its scroll-by-dragging cursor.
    let pressedOn = false;
    tab.addEventListener('mousedown', (ev) => {
      if (ev.button !== 1) return;
      ev.preventDefault();
      pressedOn = true;
    });
    tab.addEventListener('auxclick', (ev) => {
      if (ev.button !== 1 || !pressedOn) return;
      ev.preventDefault();
      pressedOn = false;
      onClose([doc.id]);
    });
    tab.addEventListener('mouseleave', () => {
      pressedOn = false;
    });

    tab.addEventListener('contextmenu', (ev) => {
      ev.preventDefault();
      const ids = store.project.documents.map((d) => d.id);
      showMenu({
        label: 'File actions',
        at: { x: ev.clientX, y: ev.clientY },
        returnFocus: label,
        items: [
          { label: 'Close', run: () => onClose([doc.id]) },
          { label: 'Close others', disabled: ids.length < 2, run: () => onClose(ids.filter((id) => id !== doc.id)) },
          { label: 'Close all', run: () => onClose(ids) },
        ],
      });
    });
    return tab;
  }

  function updateTab(tab, doc) {
    const active = doc.id === store.activeDocId;
    tab.setAttribute('aria-selected', String(active));
    const label = tab.querySelector('.tab-label');
    label.title = doc.name;
    tab.querySelector('.tab-close').setAttribute('aria-label', `Close ${doc.name}`);
    tab.classList.toggle('has-data', hasMeasurements(doc));
    tab.classList.toggle('active', active);
  }

  /** Writes the labels: the longest that the row has room for, between MIN_CHARS and MAX_CHARS. */
  function fitLabels() {
    const names = store.project.documents.map((d) => d.name);
    const labels = [...strip.children].map((tab) => tab.querySelector('.tab-label'));
    const scrolled = strip.scrollLeft;
    const write = (texts) => labels.forEach((label, i) => {
      if (label.textContent !== texts[i]) label.textContent = texts[i];
    });
    const fits = () => strip.scrollWidth <= strip.clientWidth;
    const full = names.map(displayName);
    const cutTo = (max) => tabLabels(names, max, { keepStart: true });
    write(full.some((n) => Array.from(n).length > MAX_CHARS) ? cutTo(MAX_CHARS) : full);
    if (fits()) return;
    let low = MIN_CHARS;
    let high = MAX_CHARS;
    while (low < high) {
      const mid = Math.ceil((low + high) / 2);
      write(cutTo(mid));
      if (fits()) low = mid;
      else high = mid - 1;
    }
    write(low > MIN_CHARS ? cutTo(low) : tabLabels(names, MIN_CHARS));
    strip.scrollLeft = scrolled;
  }

  const showActive = () => nodes.get(store.activeDocId)?.scrollIntoView({ block: 'nearest', inline: 'nearest' });

  function render() {
    const docs = store.project.documents;
    const alive = new Set(docs.map((d) => d.id));
    for (const [id, tab] of nodes) {
      if (!alive.has(id)) {
        tab.remove();
        nodes.delete(id);
      }
    }
    docs.forEach((doc, i) => {
      let tab = nodes.get(doc.id);
      if (!tab) {
        tab = makeTab(doc);
        nodes.set(doc.id, tab);
      }
      updateTab(tab, doc);
      if (strip.children[i] !== tab) strip.insertBefore(tab, strip.children[i] ?? null);
    });
    empty.hidden = docs.length > 0;
    listButton.hidden = docs.length < 2;
    fitLabels();
    showActive();
  }

  function refreshMarks() {
    let changed = false;
    for (const doc of store.project.documents) {
      const tab = nodes.get(doc.id);
      const has = hasMeasurements(doc);
      if (!tab || tab.classList.contains('has-data') === has) continue;
      tab.classList.toggle('has-data', has);
      changed = true; // the dot takes room
    }
    if (changed) fitLabels();
  }

  // The list of every file, for when the strip is too long to see them all.
  listButton.addEventListener('click', () => {
    showMenu({
      label: 'Open files',
      role: 'listbox',
      className: 'menu-files',
      at: { rect: listButton.getBoundingClientRect() },
      returnFocus: listButton,
      items: store.project.documents.map((doc) => ({
        label: displayName(doc.name),
        mark: hasMeasurements(doc) ? 'Has routes or measurements' : undefined,
        current: doc.id === store.activeDocId,
        run: () => store.setActive(doc.id),
      })),
    });
  });

  // A vertical wheel over the strip scrolls it sideways.
  strip.addEventListener('wheel', (ev) => {
    if (ev.deltaX !== 0 || strip.scrollWidth <= strip.clientWidth) return;
    strip.scrollLeft += ev.deltaY;
    ev.preventDefault();
  }, { passive: false });

  // Reordering by dragging. Files dragged in from the desktop carry 'Files', not this type, and are ignored here.
  const DRAG_TYPE = 'application/x-pdf-measure-tab';
  let dragId = null;
  const clearDropMarks = () => {
    for (const tab of strip.children) tab.classList.remove('drop-before', 'drop-after', 'dragging');
  };
  strip.addEventListener('dragstart', (ev) => {
    const tab = ev.target.closest?.('.tab');
    if (!tab) return;
    dragId = tab.dataset.docId;
    ev.dataTransfer.setData(DRAG_TYPE, dragId);
    ev.dataTransfer.effectAllowed = 'move';
    tab.classList.add('dragging');
  });
  /** Where a drop at this x would put the tab: the index in the order without the dragged tab, and the tab it lands beside. */
  function dropTarget(clientX) {
    const others = [...strip.children].filter((t) => t.dataset.docId !== dragId);
    let index = others.length;
    for (let i = 0; i < others.length; i++) {
      const r = others[i].getBoundingClientRect();
      if (clientX < r.left + r.width / 2) {
        index = i;
        break;
      }
    }
    return { index, others };
  }
  strip.addEventListener('dragover', (ev) => {
    if (dragId === null || !ev.dataTransfer.types.includes(DRAG_TYPE)) return;
    ev.preventDefault();
    ev.dataTransfer.dropEffect = 'move';
    const { index, others } = dropTarget(ev.clientX);
    for (const tab of strip.children) tab.classList.remove('drop-before', 'drop-after');
    if (index < others.length) others[index].classList.add('drop-before');
    else others[others.length - 1]?.classList.add('drop-after');
  });
  strip.addEventListener('drop', (ev) => {
    if (dragId === null) return;
    ev.preventDefault();
    store.moveDocument(dragId, dropTarget(ev.clientX).index);
  });
  strip.addEventListener('dragend', () => {
    dragId = null;
    clearDropMarks();
  });

  // Previous and next file. The browser keeps Ctrl+PageUp/PageDown for its own tabs, so these use other keys.
  function step(delta) {
    const docs = store.project.documents;
    const next = docs[docs.findIndex((d) => d.id === store.activeDocId) + delta];
    if (next) store.setActive(next.id);
  }

  // In Windows and Linux browsers Alt+Left and Alt+Right mean back and forward, which would leave the app and drop
  // every open file. Stopped everywhere: in fields, pop-up lists and dialogs too. On a Mac, Option+arrows move by word
  // in a text field and navigation is Cmd+[, so typing keeps them.
  const onMac = /Mac|iPhone|iPad/.test(navigator.platform);
  document.addEventListener('keydown', (ev) => {
    if (!ev.altKey || ev.ctrlKey || ev.metaKey || (ev.key !== 'ArrowLeft' && ev.key !== 'ArrowRight')) return;
    if (onMac && isTypingTarget(ev.target)) return;
    ev.preventDefault();
  }, true);

  store.on('documents', render);
  store.on('active', render);
  store.on('page', refreshMarks);
  render();
  // The row's own width does not depend on the labels, so fitting them cannot set this off again.
  new ResizeObserver(() => {
    fitLabels();
    showActive();
  }).observe(container);
  return { render };
}
