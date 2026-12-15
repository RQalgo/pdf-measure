// Short messages that fade after a few seconds. Errors stay longer and are announced to screen readers.
// A toast can carry one button: `{ action: { label, run } }`. Clicking it runs `run` and closes the toast.

const DEFAULT_MS = { info: 4000, success: 4000, error: 9000 };

/** @param {HTMLElement} container an element with aria-live, for example <div id="toasts"> */
export function createToast(container) {
  function show(message, { kind = 'info', timeout, action } = {}) {
    const node = document.createElement('div');
    node.className = `toast toast-${kind}`;
    node.setAttribute('role', kind === 'error' ? 'alert' : 'status');
    const text = document.createElement('span');
    text.textContent = message;
    node.appendChild(text);
    node.title = 'Click to dismiss';
    const close = () => node.remove();
    node.addEventListener('click', close);
    if (action) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'toast-action';
      button.textContent = action.label;
      button.addEventListener('click', () => action.run());
      node.appendChild(button);
    }
    container.appendChild(node);
    while (container.children.length > 4) container.firstElementChild.remove();
    setTimeout(close, timeout ?? DEFAULT_MS[kind]);
    return close;
  }
  return {
    show,
    info: (message, opts) => show(message, { ...opts, kind: 'info' }),
    success: (message, opts) => show(message, { ...opts, kind: 'success' }),
    error: (message, opts) => show(message, { ...opts, kind: 'error' }),
  };
}
