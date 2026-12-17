// Short messages that fade after a few seconds. Errors stay longer and are announced to screen readers.
// A toast can carry one button: `{ action: { label, run } }`. Clicking it runs `run` and closes the toast.
// The same text is never shown twice: asking again refreshes the one on screen. Messages are about the page or file that
// was in front when they appeared, so `sweep()` (called when the page or file changes) removes them, except those shown
// with `keep: true` (reports about files, errors, and Undo messages that name their page).

const DEFAULT_MS = { info: 4000, success: 4000, error: 9000 };

/** @param {HTMLElement} container an element with aria-live, for example <div id="toasts"> */
export function createToast(container) {
  /** @type {Map<HTMLElement, { timer: number, keep: boolean, text: string, plain: boolean }>} */
  const live = new Map();

  function show(message, { kind = 'info', timeout, action, keep = kind === 'error' } = {}) {
    const same = !action && [...live].find(([node, v]) => v.plain && v.text === message && node.classList.contains(`toast-${kind}`));
    const ms = timeout ?? DEFAULT_MS[kind];
    if (same) {
      const [old, v] = same;
      clearTimeout(v.timer);
      v.timer = setTimeout(() => close(old), ms);
      container.appendChild(old);
      return () => close(old);
    }
    const node = document.createElement('div');
    node.className = `toast toast-${kind}`;
    node.setAttribute('role', kind === 'error' ? 'alert' : 'status');
    const text = document.createElement('span');
    text.textContent = message;
    node.appendChild(text);
    node.title = 'Click to dismiss';
    node.addEventListener('click', () => close(node));
    if (action) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'toast-action';
      button.textContent = action.label;
      button.addEventListener('click', () => action.run());
      node.appendChild(button);
    }
    container.appendChild(node);
    live.set(node, { timer: setTimeout(() => close(node), ms), keep, text: message, plain: !action });
    while (container.children.length > 4) close(container.firstElementChild);
    return () => close(node);
  }
  function close(node) {
    const v = live.get(node);
    if (v) clearTimeout(v.timer);
    live.delete(node);
    node.remove();
  }
  return {
    show,
    /** Removes every message that is about the page or file that was in front. */
    sweep() {
      for (const [node, v] of [...live]) if (!v.keep) close(node);
    },
    info: (message, opts) => show(message, { ...opts, kind: 'info' }),
    success: (message, opts) => show(message, { ...opts, kind: 'success' }),
    error: (message, opts) => show(message, { ...opts, kind: 'error' }),
  };
}
