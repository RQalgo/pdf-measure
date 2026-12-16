// Wording for the messages after opening several files. Pure, so it can be tested without a page.

const MAX_LISTED = 5;

/** Short reason for a PdfOpenError code, to follow a file name in a list. */
export function reasonFor(code) {
  switch (code) {
    case 'empty': return 'the file is empty';
    case 'not-pdf': return 'not a PDF file';
    case 'damaged': return 'could not be read, it may be damaged';
    case 'password': return 'password not entered';
    default: return 'could not be opened';
  }
}

/**
 * @param {{ name: string, reason: string, message: string }[]} failures `message` is the full sentence for one file
 * @returns {string} the text of one toast
 */
export function failureSummary(failures) {
  if (failures.length === 1) return failures[0].message;
  const lines = failures.slice(0, MAX_LISTED).map((f) => `“${f.name}”: ${f.reason}`);
  if (failures.length > MAX_LISTED) lines.push(`and ${failures.length - MAX_LISTED} more`);
  return `${failures.length} files could not be opened:\n${lines.join('\n')}`;
}

/** @param {{ name: string, openAs: string }[]} items files that matched an open tab; `openAs` is that tab's name */
export function alreadyOpenSummary(items) {
  if (items.length === 1) {
    const [{ name, openAs }] = items;
    return `“${name}” is already open${openAs === name ? '' : ` as “${openAs}”`}.`;
  }
  const names = items.slice(0, MAX_LISTED).map((i) => `“${i.name}”`);
  if (items.length > MAX_LISTED) names.push(`and ${items.length - MAX_LISTED} more`);
  return `${items.length} files were already open: ${names.join(', ')}.`;
}
