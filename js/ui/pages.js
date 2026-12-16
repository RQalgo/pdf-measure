// Page control in the status bar: "Page 2 of 14", previous and next, a box to type a page number and a list of
// pages with their sizes. A single-page file shows just its size. Also:
//   - PageUp and PageDown go to the previous and next page
//   - undo or redo that changes a page that is not on screen shows that page, so the change is seen

import { showMenu } from './menu.js';
import { pageSizeLabel } from './names.js';

const hasData = (page) => page.routes.length > 0 || page.measures.length > 0;

/**
 * @param {{ container: HTMLElement, store: ReturnType<typeof import('../core/store.js').createStore>,
 *           tools: ReturnType<typeof import('../tools/manager.js').createToolManager>,
 *           toast: ReturnType<typeof import('./toast.js').createToast>,
 *           status: { hint: (text: string) => void } }} deps
 */
export function createPages({ container, store, tools, toast, status }) {
  const el = (tag, className, text) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  };
  const button = (className, label, content) => {
    const b = el('button', `page-btn ${className}`);
    b.type = 'button';
    b.setAttribute('aria-label', label);
    b.textContent = content;
    return b;
  };

  const text = el('span', 'page-text'); // "No file open" or the size of a single page
  const group = el('span', 'page-group');
  group.setAttribute('role', 'group');
  group.setAttribute('aria-label', 'Page');
  const prev = button('page-prev', 'Previous page', '‹');
  const next = button('page-next', 'Next page', '›');
  const input = el('input', 'page-input');
  input.type = 'text';
  input.inputMode = 'numeric';
  input.autocomplete = 'off';
  input.setAttribute('aria-label', 'Page number');
  input.title = 'Type a page number and press Enter';
  const total = el('span', 'page-total');
  const list = button('page-list', 'List of pages', '');
  list.setAttribute('aria-haspopup', 'listbox');
  const size = el('span', 'page-size');
  group.append(prev, el('span', 'page-word', 'Page'), input, total, next, size, list);
  container.replaceChildren(text, group);

  function refresh() {
    const doc = store.activeDoc();
    const multi = !!doc && doc.pageCount > 1;
    group.hidden = !multi;
    text.hidden = multi;
    if (!doc) {
      text.textContent = 'No file open';
      return;
    }
    const page = store.activePage();
    const label = page ? pageSizeLabel(page.width, page.height) : '';
    if (!multi) {
      text.textContent = label;
      return;
    }
    const index = store.activePageIndex;
    if (document.activeElement !== input) input.value = String(index + 1);
    input.removeAttribute('aria-invalid');
    input.style.width = `${String(doc.pageCount).length + 1.2}ch`;
    total.textContent = `of ${doc.pageCount}`;
    size.textContent = label;
    prev.disabled = index === 0;
    next.disabled = index === doc.pageCount - 1;
    prev.title = 'Previous page (PageUp)';
    next.title = 'Next page (PageDown)';
    list.title = 'List of pages';
  }

  function go(index) {
    const doc = store.activeDoc();
    if (doc && index >= 0 && index < doc.pageCount) store.setActive(doc.id, index);
  }

  prev.addEventListener('click', () => go(store.activePageIndex - 1));
  next.addEventListener('click', () => go(store.activePageIndex + 1));
  tools.addShortcut('pageup', () => go(store.activePageIndex - 1));
  tools.addShortcut('pagedown', () => go(store.activePageIndex + 1));

  list.addEventListener('click', () => {
    const doc = store.activeDoc();
    if (!doc) return;
    showMenu({
      label: 'Pages',
      role: 'listbox',
      className: 'menu-pages',
      at: { rect: list.getBoundingClientRect(), up: true },
      returnFocus: list,
      items: Array.from({ length: doc.pageCount }, (_, i) => ({
        label: `Page ${i + 1} · ${pageSizeLabel(doc.pages[i].width, doc.pages[i].height)}`,
        mark: hasData(doc.pages[i]) ? 'Has routes or measurements' : undefined,
        current: i === store.activePageIndex,
        run: () => go(i),
      })),
    });
  });

  // Typing a page number: Enter goes there, Esc or leaving the box puts the current number back.
  input.addEventListener('focus', () => input.select());
  input.addEventListener('blur', () => {
    status.hint('');
    input.value = String(store.activePageIndex + 1);
    input.removeAttribute('aria-invalid');
  });
  input.addEventListener('keydown', (ev) => {
    ev.stopPropagation(); // typing never triggers shortcuts
    if (ev.key === 'Escape') {
      input.blur();
    } else if (ev.key === 'Enter') {
      const doc = store.activeDoc();
      const n = /^\s*\d+\s*$/.test(input.value) ? Number(input.value) : NaN;
      if (doc && n >= 1 && n <= doc.pageCount) {
        input.blur();
        go(n - 1);
      } else {
        input.setAttribute('aria-invalid', 'true');
        status.hint(`Enter a page from 1 to ${doc?.pageCount}.`);
        input.select();
      }
    }
  });

  // Undo or redo of a change on a page that is not on screen: go to that page so the change is visible.
  store.on('page', (e) => {
    if ((e.kind !== 'undo' && e.kind !== 'redo') || !e.pages?.length || e.pages.includes(store.activePageIndex)) return;
    store.setActive(e.docId, e.pages[0]);
    toast.info(`${e.kind === 'undo' ? 'Undo' : 'Redo'} changed page ${e.pages[0] + 1}. Showing it.`);
  });

  for (const event of ['active', 'documents']) store.on(event, refresh);
  refresh();
  return { refresh };
}
