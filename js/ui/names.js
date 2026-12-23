// Pure text helpers for file and page labels. No DOM, so they run in Node tests.

const collator = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });

/** Compares names the way a person sorts them: "Sheet 2" before "Sheet 10", case ignored. Use with `sort`. */
export function naturalCompare(a, b) {
  return collator.compare(a, b) || (a < b ? -1 : a > b ? 1 : 0);
}

/** A file name as shown on a tab: without the ".pdf" ending. */
export function displayName(name) {
  const base = name.replace(/\.pdf$/i, '');
  return base || name;
}

/**
 * Shortens a name to at most `max` characters by cutting out the middle. The end gets the larger share because
 * drawing names tend to differ there ("... Level 2 Sheet 1" and "... Level 2 Sheet 2").
 */
export function shortenName(name, max = 26) {
  const chars = Array.from(name);
  if (chars.length <= max) return name;
  const room = Math.max(2, max - 1);
  const head = Math.floor(room * 0.4);
  return `${chars.slice(0, head).join('')}…${chars.slice(chars.length - (room - head)).join('')}`;
}

const KEEP_CHARS = 14; // a tab keeps at least this much of its own name, so a label never shrinks to "1"
const MIN_SHARED = 8; // a shared start shorter than this is not worth hiding

/**
 * Labels for a row of tabs. Names that start the same way ("XX-12345 Sample Level 2 Sheet 1", "... Sheet 2")
 * lose the shared start, so the part that tells them apart fits on the tab; what is left is cut in the middle if
 * it is still longer than `max`. The cut is at a word boundary, and a name always keeps some of its own text.
 * With `keepStart`, only as much of the shared start is hidden as `max` requires, so wider tabs show more of it.
 * @param {string[]} fileNames the full file names, in tab order
 * @returns {string[]} one label per name
 */
export function tabLabels(fileNames, max = 26, { keepStart = false } = {}) {
  const bases = fileNames.map(displayName);
  const chars = bases.map((b) => Array.from(b));
  let strip = 0;
  if (bases.length > 1) {
    let shared = chars[0].length;
    for (const c of chars) {
      let i = 0;
      while (i < Math.min(shared, c.length) && c[i] === chars[0][i]) i++;
      shared = i;
    }
    const room = Math.min(shared, Math.min(...chars.map((c) => c.length)) - KEEP_CHARS);
    const space = chars[0].slice(0, Math.max(0, room)).lastIndexOf(' ');
    strip = space + 1 >= MIN_SHARED ? space + 1 : 0;
  }
  const labels = bases.map((base, i) => {
    if (!strip || (keepStart && chars[i].length <= max)) return shortenName(base, max);
    const rest = chars[i].slice(strip).join('');
    const head = keepStart ? chars[i].slice(0, Math.max(0, max - 1 - (chars[i].length - strip))).join('') : '';
    return shortenName(`${head}\u2026${rest}`, max);
  });

  // Different files must never share a label. Where cutting made two the same, show the part that differs instead.
  const groups = new Map();
  labels.forEach((label, i) => groups.set(label, [...(groups.get(label) ?? []), i]));
  for (const members of groups.values()) {
    if (members.length < 2 || new Set(members.map((i) => bases[i])).size < 2) continue;
    const group = members.map((i) => chars[i]);
    let head = Math.min(...group.map((c) => c.length));
    for (const c of group) {
      let i = 0;
      while (i < head && c[i] === group[0][i]) i++;
      head = i;
    }
    let tail = Math.min(...group.map((c) => c.length)) - head;
    for (const c of group) {
      let i = 0;
      while (i < tail && c[c.length - 1 - i] === group[0][group[0].length - 1 - i]) i++;
      tail = i;
    }
    for (const i of members) labels[i] = windowAround(chars[i], max, head, chars[i].length - tail);
  }
  return labels;
}

/** At most `max` characters of `chars` that include [from, to) (as far as they fit), with an ellipsis for each cut end. */
function windowAround(chars, max, from, to) {
  if (chars.length <= max) return chars.join('');
  const room = max - 2; // worst case: an ellipsis at both ends
  const span = Math.min(to - from, room);
  // Start so the differing part is in the middle of the window; never before the first or past the last character.
  let start = from - Math.floor((room - span) / 2);
  start = Math.max(0, Math.min(start, chars.length - (max - 1)));
  let end = start + max - 1;
  if (start > 0) start += 1; // make room for the ellipsis at the start
  if (end >= chars.length) end = chars.length;
  else if (end - 1 >= from + span) end -= 1;
  if (start > from) start = from;
  return `${start > 0 ? '\u2026' : ''}${chars.slice(start, end).join('')}${end < chars.length ? '\u2026' : ''}`;
}
