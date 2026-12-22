// Page control in the top bar: previous and next, a box to type a page number and "of 14". A single-page file shows
// nothing here. Also:
//   - PageUp and PageDown go to the previous and next page
//   - undo or redo that changes a page that is not on screen shows that page, so the change is seen

/**
 * @param {{ container: HTMLElement, store: ReturnType<typeof import('../core/store.js').createStore>,
 *           tools: ReturnType<typeof import('../tools/manager.js').createToolManager>,
 *           toast: ReturnType<typeof import('./toast.js').createToast>,
 *           status: ReturnType<typeof import('./status.js').createStatus> }} deps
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
  group.append(el('span', 'page-word', 'Page'), prev, input, total, next);
  container.replaceChildren(group);

  function refresh() {
    const doc = store.activeDoc();
    const multi = !!doc && doc.pageCount > 1;
    container.hidden = !multi;
    if (!multi) return;
    const index = store.activePageIndex;
    if (document.activeElement !== input) input.value = String(index + 1);
    input.removeAttribute('aria-invalid');
    input.style.width = `${Math.max(2, String(doc.pageCount).length) + 1.6}ch`;
    total.textContent = `of ${doc.pageCount}`;
    prev.disabled = index === 0;
    next.disabled = index === doc.pageCount - 1;
    prev.title = 'Previous page (PageUp)';
    next.title = 'Next page (PageDown)';
  }

  function go(index) {
    const doc = store.activeDoc();
    if (doc && index >= 0 && index < doc.pageCount) store.setActive(doc.id, index);
  }

  prev.addEventListener('click', () => go(store.activePageIndex - 1));
  next.addEventListener('click', () => go(store.activePageIndex + 1));
  tools.addShortcut('pageup', () => go(store.activePageIndex - 1));
  tools.addShortcut('pagedown', () => go(store.activePageIndex + 1));

  // Typing a page number: Enter goes there, Esc or leaving the box puts the current number back.
  input.addEventListener('focus', () => input.select());
  let hintBefore = null; // the hint that a "bad number" message replaced
  input.addEventListener('blur', () => {
    if (hintBefore !== null) status.hint(hintBefore);
    hintBefore = null;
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
        hintBefore ??= status.text;
        status.hint(`Pages 1 to ${doc?.pageCount}`);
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
