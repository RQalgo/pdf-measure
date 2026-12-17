// Copies rows to the clipboard. When the browser refuses (no permission, an insecure page, a locked-down policy), shows
// the text in a dialog instead, selected and ready for Ctrl+C, so the person can still take it away.

import { rowsToPlain } from '../core/results.js';

/**
 * Shows text in a dialog, selected, with a short explanation.
 * @param {string} text @param {string} title
 * @returns {Promise<void>} resolves when the dialog is closed
 */
function showCopyDialog(text, title) {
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
 * The rows as a simple HTML table, built from DOM nodes so nothing in a name can become markup. Name and file cells carry
 * `mso-number-format:"\@"`, which makes Excel keep them as text (a name like 3/4 or 0012 stays as typed).
 * @param {(string | { text: string })[][]} rows
 * @returns {string}
 */
function rowsToHtml(rows) {
  const table = document.createElement('table');
  const body = document.createElement('tbody');
  table.appendChild(body);
  for (const row of rows) {
    const tr = document.createElement('tr');
    for (const c of row) {
      const td = document.createElement('td');
      if (typeof c === 'string') td.textContent = c;
      else {
        td.textContent = c.text;
        td.setAttribute('style', 'mso-number-format:"\\@"');
      }
      tr.appendChild(td);
    }
    body.appendChild(tr);
  }
  return table.outerHTML;
}

/**
 * Copies rows as an HTML table and as tab-separated text, so a spreadsheet gets typed cells and a text editor gets text.
 * Where the browser cannot put both on the clipboard, only the text goes; where it refuses, the dialog shows the text.
 * @param {(string | { text: string })[][]} rows
 * @param {{ toast: { success: Function }, done: string, title: string }} opts
 * @returns {Promise<boolean>}
 */
export async function copyRows(rows, { toast, done, title }) {
  const plain = rowsToPlain(rows);
  try {
    if (typeof ClipboardItem === 'function' && navigator.clipboard?.write) {
      try {
        await navigator.clipboard.write([new ClipboardItem({
          'text/html': new Blob([rowsToHtml(rows)], { type: 'text/html' }),
          'text/plain': new Blob([plain], { type: 'text/plain' }),
        })]);
        toast.success(done, { keep: true });
        return true;
      } catch {
        // fall through to plain text
      }
    }
    await navigator.clipboard.writeText(plain);
    toast.success(done, { keep: true });
    return true;
  } catch {
    await showCopyDialog(plain, title);
    return false;
  }
}
