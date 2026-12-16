// Copies text to the clipboard. When the browser refuses (no permission, an insecure page, a locked-down policy), shows
// the text in a dialog instead, selected and ready for Ctrl+C, so the person can still take it away.

/**
 * Shows text in a dialog, selected, with a short explanation.
 * @param {string} text @param {string} title
 * @returns {Promise<void>} resolves when the dialog is closed
 */
export function showCopyDialog(text, title) {
  return new Promise((resolve) => {
    const dialog = document.createElement('dialog');
    dialog.className = 'dialog copy-dialog';
    dialog.setAttribute('aria-labelledby', 'copy-dialog-title');
    const form = document.createElement('form');
    form.method = 'dialog';
    const heading = document.createElement('h2');
    heading.id = 'copy-dialog-title';
    heading.textContent = title;
    const message = document.createElement('p');
    message.className = 'dialog-message';
    message.textContent = 'Your browser did not allow copying. Select the text below, press Ctrl+C, then paste it into your spreadsheet.';
    const box = document.createElement('textarea');
    box.className = 'copy-text';
    box.readOnly = true;
    box.spellcheck = false;
    box.wrap = 'off';
    box.rows = Math.min(14, text.split('\n').length + 1);
    box.value = text;
    box.setAttribute('aria-label', 'Text to copy');
    const actions = document.createElement('div');
    actions.className = 'dialog-actions';
    const close = document.createElement('button');
    close.type = 'submit';
    close.className = 'btn btn-primary';
    close.textContent = 'Close';
    actions.appendChild(close);
    form.append(heading, message, box, actions);
    dialog.appendChild(form);
    dialog.addEventListener('close', () => {
      dialog.remove();
      resolve();
    });
    document.body.appendChild(dialog);
    dialog.showModal();
    box.focus();
    box.select();
  });
}

/**
 * Puts text on the clipboard and says so; falls back to the dialog when that is refused.
 * @param {string} text what to copy
 * @param {{ toast: { success: Function }, done: string, title: string }} opts `done` is the message after copying
 * @returns {Promise<boolean>} true when the clipboard took it
 */
export async function copyText(text, { toast, done, title }) {
  try {
    await navigator.clipboard.writeText(text);
    toast.success(done);
    return true;
  } catch {
    await showCopyDialog(text, title);
    return false;
  }
}
