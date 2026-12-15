// Getting files in: the file picker and drag and drop. Both hand the chosen PDFs to `onFiles`.

/**
 * @param {{ input: HTMLInputElement, onFiles: (files: File[]) => void }} deps
 * @returns {{ openPicker: () => void }}
 */
export function setupFileOpen({ input, onFiles }) {
  input.addEventListener('change', () => {
    const files = [...input.files];
    input.value = ''; // so choosing the same file again still fires `change`
    if (files.length) onFiles(files);
  });

  const hasFiles = (ev) => ev.dataTransfer && [...ev.dataTransfer.types].includes('Files');
  let depth = 0;
  document.addEventListener('dragenter', (ev) => {
    if (!hasFiles(ev)) return;
    depth += 1;
    document.body.classList.add('dragging');
  });
  document.addEventListener('dragleave', (ev) => {
    if (!hasFiles(ev)) return;
    depth = Math.max(0, depth - 1);
    if (depth === 0) document.body.classList.remove('dragging');
  });
  // Without this the browser would navigate to a dropped file and leave the app.
  document.addEventListener('dragover', (ev) => {
    if (hasFiles(ev)) ev.preventDefault();
  });
  document.addEventListener('drop', (ev) => {
    if (!hasFiles(ev)) return;
    ev.preventDefault();
    depth = 0;
    document.body.classList.remove('dragging');
    const files = [...ev.dataTransfer.files];
    if (files.length) onFiles(files);
  });

  return { openPicker: () => input.click() };
}
