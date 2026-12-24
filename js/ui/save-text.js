// The words used when a save file is loaded: what a PDF holds, and how a PDF that has changed differs from the saved one.
// Pure, so they can be tested without a page.

import { baseName, pageHasContent } from '../core/project.js';
import { formatSizeMm, isoName } from '../core/scale.js';
import { formatCount } from '../core/format.js';

const sheet = (page) => isoName(page.width, page.height) ?? formatSizeMm(page.width, page.height);

/** What a document holds, for example "3 routes, 1 quick measure" ("no measurements" when empty). */
export function contentText(doc) {
  let routes = 0;
  let measures = 0;
  let scales = 0;
  for (const page of Object.values(doc.pages)) {
    routes += page.routes.length;
    measures += page.measures.length;
    scales += page.scales.length;
  }
  const parts = [];
  if (routes) parts.push(formatCount(routes, 'route'));
  if (measures) parts.push(formatCount(measures, 'quick measure'));
  if (!parts.length && scales) parts.push(formatCount(scales, 'scale'));
  return parts.length ? parts.join(', ') : 'no measurements';
}

/** "page 2", "pages 2 and 3", "pages 2, 3 and 5" for zero-based indexes. */
export function pageList(indexes) {
  const labels = indexes.map((i) => String(i + 1));
  return `${labels.length === 1 ? 'page' : 'pages'} ${labels.length > 1 ? `${labels.slice(0, -1).join(', ')} and ${labels.at(-1)}` : labels[0]}`;
}

/** Pages of the saved document that have measurements but do not exist in the open one. */
export function droppedPages(entry) {
  if (!entry.open) return [];
  return Object.keys(entry.saved.pages).map(Number).filter((i) => i >= entry.open.pageCount && pageHasContent(entry.saved.pages[i]));
}

/** Plain sentences on how an open PDF differs from the saved one, from `match()`. Empty when only the content differs. */
export function changeNotes(entry, recovered = false) {
  const notes = [];
  const { saved, open } = entry;
  if (!open) return notes;
  if (entry.pageCountDiffers) notes.push(`It has ${formatCount(open.pageCount, 'page')} now; it had ${saved.pageCount} ${recovered ? 'before' : 'when saved'}.`);
  const dropped = droppedPages(entry);
  if (dropped.length) notes.push(`Measurements on ${pageList(dropped)} have no page to go on. ${recovered ? 'They are kept in the next save' : 'They stay in the save file'} and come back if the old drawing is opened.`);
  const shown = entry.sizeDiffers.slice(0, 3);
  for (const i of shown) notes.push(`Page ${i + 1} is a different size now (${sheet(saved.pages[i])} before, ${sheet(open.pages[i])} now), so check its scale.`);
  if (entry.sizeDiffers.length > shown.length) notes.push(`${entry.sizeDiffers.length - shown.length} more pages are a different size too.`);
  return notes;
}

export const CHANGED_TEXT = 'This PDF has the same name but different content. It may be a newer version of the drawing, or a different drawing. Lengths are kept, but check that routes still line up.';

/** The name shown for a document. */
export const nameOf = (doc) => baseName(doc.name);

/** "850 KB", "4.2 MB". */
export function formatBytes(bytes) {
  if (bytes < 1000) return `${bytes} bytes`;
  if (bytes < 1_000_000) return `${Math.round(bytes / 1000)} KB`;
  return `${(bytes / 1_000_000).toFixed(1)} MB`;
}

/** What identifies a PDF to the person who has to find it: "3 routes, 12 pages, 4.2 MB". */
export function describeDoc(doc) {
  return `${contentText(doc)}, ${formatCount(doc.pageCount, 'page')}, ${formatBytes(doc.byteLength)}`;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** "16 Dec 2026, 09:17" in the viewer's own time, from the ISO time in a save file. Empty when it is not a time. */
export function formatWhen(iso) {
  const d = new Date(iso ?? NaN);
  if (Number.isNaN(d.getTime())) return '';
  const two = (n) => String(n).padStart(2, '0');
  return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}, ${two(d.getHours())}:${two(d.getMinutes())}`;
}
