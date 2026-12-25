// What routes that nobody named are called when lists from several places meet on one sheet (docs/ISOMETRIC.md section
// 2). Pure.
//
// "Route 1" is what a route is called when nobody named it, here and in PDF Measure, so two lists often both have one. It
// keeps its number, and what tells the places apart goes after it: "Route 1 (p2)", "Route 1 (A)", "Route 1 (A, p2)". A
// letter stands for a file, so that a long file name never makes a long route name.

const DEFAULT = /^Route \d+$/;
/** The letter of a file in a name made here: "Route 1 (B)", "Route 1 (AA, p2) (3)". */
const LETTER = /^Route \d+ \(([A-Z]{1,2})(?:, p\d+)?\)(?: \(\d+\))?$/;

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

const withoutExtension = (file) => file.replace(/\.(pdf|xlsx|xlsm|csv|tsv|txt)$/i, '') || file;

/**
 * The letter of every file that has one, read from the names that were made here; typed names don't count. Two files never
 * share one: the first to have it keeps it.
 * @returns {Map<string, string>} file -> letter
 */
export function fileLetters(pieces) {
  const letters = new Map();
  const used = new Set();
  for (const piece of pieces) {
    const letter = piece.auto ? LETTER.exec(piece.name)?.[1] : null;
    if (!letter) continue;
    const { file } = place(piece.source);
    // A sheet saved earlier has a short file name itself there ("Route 1 (GF)"), which is no letter.
    if (!file || letters.has(file) || used.has(letter) || (letter.length > 1 && letter === withoutExtension(file))) continue;
    letters.set(file, letter);
    used.add(letter);
  }
  return letters;
}

/** A, B, ... Z, AA, AB, ... */
const letterOf = (n) => (n < 26 ? '' : letterOf(Math.floor(n / 26) - 1)) + String.fromCharCode(65 + (n % 26));

function nextLetter(letters) {
  const used = new Set(letters.values());
  let n = 0;
  while (used.has(letterOf(n))) n += 1;
  return letterOf(n);
}

/** The source of a route as its grey line says it, with the letter its name has for the file. */
export function sourceText(source, letters, shorten) {
  const letter = letters.get(place(source).file);
  const before = letter ? `${letter}: ` : '';
  return { text: `${before}${shorten(source)}`, title: `${before}${source}` };
}

/** Whether a name made here says the page its route came from. With one file on the sheet, that is all there is to say. */
export function namesItsPage({ name, auto, source }) {
  const { page } = place(source);
  return Boolean(auto) && page !== null && new RegExp(`[ (]p${page}\\)`).test(name);
}

/** source -> what tells it from the other sources: its file's letter, its page, or both. */
function marks(sources, letters) {
  const places = sources.map(place);
  const files = new Set(places.map((p) => p.file));
  return new Map(sources.map((source, i) => {
    const { file, page } = places[i];
    const paged = page !== null && (files.size === 1 || places.filter((p) => p.file === file).length > 1);
    return [source, [files.size > 1 && letters.get(file), paged && `p${page}`].filter(Boolean).join(', ')];
  }));
}

/**
 * All the routes of the sheet after a load, with the default names that the load brought told apart. A source that is on
 * the sheet already is numbered: "Route 1 (2)". Files get their letters in the order in which they are on the sheet.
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
  const bases = new Set(added.map(baseOf).filter(Boolean));
  const groups = [...bases].map((base) => {
    const group = all.filter((p) => baseOf(p) === base);
    return { base, group, sources: [...new Set(group.map((p) => p.source))] };
  });
  // The files that need a letter now get it in the order in which they came to the sheet.
  const needing = new Set(groups.flatMap(({ sources }) => {
    const files = new Set(sources.map((s) => place(s).file));
    return files.size > 1 ? [...files].filter(Boolean) : [];
  }));
  const letters = fileLetters(there);
  for (const { source: from } of all) {
    const { file } = place(from);
    if (needing.has(file) && !letters.has(file)) letters.set(file, nextLetter(letters));
  }
  const renamed = new Map();
  for (const { base, group, sources } of groups) {
    const apart = sources.length > 1 ? marks(sources, letters) : new Map();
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
