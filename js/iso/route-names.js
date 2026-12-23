// What routes that nobody named are called when lists from several places meet on one sheet (docs/ISOMETRIC.md section
// 2). Pure.
//
// "Route 1" is what a route is called when nobody named it, here and in PDF Measure, so two lists often both have one. It
// keeps its number, and what tells the places apart goes after it: "Route 1 (p2)", "Route 1 (Level 2 plan)".

import { tabLabels } from '../ui/names.js';

const DEFAULT = /^Route \d+$/;
/** How much of a file's name goes after a route's. */
const FILE_LENGTH = 24;

/** The default name a route's name stands for; null for one that someone chose, and for a riser. */
const baseOf = (piece) => {
  if (piece.kind !== 'route') return null;
  return piece.auto ?? (DEFAULT.test(piece.name) ? piece.name : null);
};

/** The piece without what says that its name was made from a default one. */
export const unsuffixed = ({ auto, copy, ...piece }) => piece;

/** A source as its file and, for what PDF Measure sent, its page: "Plan.pdf, page 2". */
function place(source) {
  const [, file, page] = /^(.*), page (\d+)$/.exec(source) ?? [null, source, null];
  return { file, page };
}

const withoutExtension = (file) => file.replace(/\.(pdf|csv|tsv|txt)$/i, '') || file;

/** Whether a route's name ends with all that its source says: its file in full, without the extension, and its page. */
export function namesItsSource(name, source) {
  const { file, page } = place(source);
  return [file, withoutExtension(file)].some((f) => name.includes(`(${[f, page !== null && `p${page}`].filter(Boolean).join(', ')})`));
}

/** source -> what tells it from the other sources: its file, its page, or both. */
function marks(sources) {
  const places = sources.map(place);
  const files = [...new Set(places.map((p) => p.file))];
  const plain = files.map(withoutExtension);
  // Two files that differ in their ending only keep it.
  const names = files.map((file, i) => (plain.indexOf(plain[i]) === plain.lastIndexOf(plain[i]) ? plain[i] : file));
  const labels = tabLabels(names, FILE_LENGTH);
  return new Map(sources.map((source, i) => {
    const { file, page } = places[i];
    const paged = page !== null && (files.length === 1 || places.filter((p) => p.file === file).length > 1);
    return [source, [files.length > 1 && labels[files.indexOf(file)], paged && `p${page}`].filter(Boolean).join(', ')];
  }));
}

/**
 * All the routes of the sheet after a load, with the default names that the load brought told apart. A source that is on
 * the sheet already is numbered: "Route 1 (2)".
 * @param {import('./model-base.js').Piece[]} there what the sheet had
 * @param {import('./model-base.js').Piece[]} added what the load brings, all from `source`
 */
export function nameApart(there, added, source) {
  const numbered = new Map(); // base -> which load of this source
  for (const piece of there) {
    const base = baseOf(piece);
    if (base && piece.source === source) numbered.set(base, Math.max(numbered.get(base) ?? 2, (piece.copy ?? 1) + 1));
  }
  const all = [...there, ...added.map((piece) => {
    const copy = numbered.get(baseOf(piece));
    return copy ? { ...piece, copy } : piece;
  })];
  const renamed = new Map();
  for (const base of new Set(added.map(baseOf).filter(Boolean))) {
    const group = all.filter((p) => baseOf(p) === base);
    const sources = [...new Set(group.map((p) => p.source))];
    const apart = sources.length > 1 ? marks(sources) : new Map();
    for (const piece of group) {
      const mark = apart.get(piece.source);
      const name = [base, mark && `(${mark})`, piece.copy && `(${piece.copy})`].filter(Boolean).join(' ');
      const own = unsuffixed(piece);
      const next = name === base ? { ...own, name } : { ...own, name, auto: base, ...(piece.copy && { copy: piece.copy }) };
      if (next.name !== piece.name || next.auto !== piece.auto || next.copy !== piece.copy) renamed.set(piece, next);
    }
  }
  return all.map((piece) => renamed.get(piece) ?? piece);
}
