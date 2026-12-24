// Getting a save file onto and off the disk. Where the browser can (Chrome and Edge), a file the user chose is kept as a handle,
// so saving again overwrites the same file. Elsewhere, saving is a download and loading uses a file input.
// The functions look the browser features up when called, so tests can stand in for the file pickers.

const TYPES = [{ description: 'PDF Measure save file', accept: { 'text/plain': ['.txt'] } }];

export const canPickFiles = () => typeof window.showSaveFilePicker === 'function';
export const canPickToOpen = () => typeof window.showOpenFilePicker === 'function';

const cancelled = (err) => err?.name === 'AbortError';

/** Asks where to save; `types` says what kind of file. Returns the handle, or null when the user cancelled. */
export async function pickSaveHandle(suggestedName, types = TYPES) {
  try {
    return await window.showSaveFilePicker({ suggestedName, types });
  } catch (err) {
    if (cancelled(err)) return null;
    throw err;
  }
}

/** Asks which save file to load. Returns { handle, file }, or null when the user cancelled. */
export async function pickOpenHandle(types = TYPES) {
  try {
    const [handle] = await window.showOpenFilePicker({ types, multiple: false });
    return { handle, file: await handle.getFile() };
  } catch (err) {
    if (cancelled(err)) return null;
    throw err;
  }
}

/** True when a kept handle may be written to, asking the user if the browser needs to. Must run from a click or key press. */
export async function ensureWritable(handle) {
  const mode = { mode: 'readwrite' };
  if (typeof handle.queryPermission !== 'function') return true;
  if ((await handle.queryPermission(mode)) === 'granted') return true;
  return (await handle.requestPermission?.(mode)) === 'granted';
}

/** Writes the text. The browser swaps the new content in only when the stream closes, so a failure leaves the old file as it was. */
export async function writeText(handle, text) {
  const stream = await handle.createWritable();
  try {
    await stream.write(text);
    await stream.close();
  } catch (err) {
    await stream.abort?.().catch(() => {});
    throw err;
  }
}

/** Saves as a download, for browsers without file handles. */
export const downloadText = (text, name, type = 'text/plain') => downloadBlob(new Blob([text], { type: `${type};charset=utf-8` }), name);

export function downloadBlob(blob, name) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
