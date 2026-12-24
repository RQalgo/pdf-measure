// Excel workbooks (.xlsx): writing the few things the app puts in one, and reading the cells of any that Excel, LibreOffice
// or openpyxl saved. Pure: no DOM, so it runs in node and the browser alike.

export const XLSX_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

/** The most that the parts of a workbook may come to when unpacked, and the most cells its sheets may span. */
const LIMITS = { unpacked: 64 * 1024 * 1024, cells: 2_000_000, rows: 1_048_576, columns: 16_384 };

/** A workbook that can't be read; the message is a sentence for the person. */
export class XlsxError extends Error {}

const DAMAGED = 'This workbook can\u2019t be read: it is damaged or cut short. Open it in Excel and save it again.';
const TOO_LARGE = 'This workbook is too large to read.';
const OLD = 'This is an old .xls file or a protected workbook. In Excel, save it as an .xlsx file without a password.';
const OLE = [0xd0, 0xcf, 0x11, 0xe0];
const ZIP = [0x50, 0x4b, 0x03, 0x04];
const startsWith = (bytes, signature) => signature.every((b, i) => bytes[i] === b);

/** True for a file that is to be read as a workbook, going by its first bytes. @param {Uint8Array} bytes */
export const isWorkbook = (bytes) => startsWith(bytes, ZIP) || startsWith(bytes, OLE);

const CRC = Uint32Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

function crc32(bytes) {
  let c = 0xffffffff;
  for (const b of bytes) c = CRC[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** Everything a stream gives, refused as soon as it passes `limit` bytes. */
async function collect(stream, limit) {
  const chunks = [];
  let size = 0;
  const reader = stream.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > limit) {
      reader.cancel().catch(() => {});
      throw new XlsxError(TOO_LARGE);
    }
    chunks.push(value);
  }
  const out = new Uint8Array(size);
  let at = 0;
  for (const chunk of chunks) {
    out.set(chunk, at);
    at += chunk.length;
  }
  return out;
}

const through = (bytes, transform, limit = Infinity) => collect(new Blob([bytes]).stream().pipeThrough(transform), limit);

// ------------------------------------------------------------------ writing

/**
 * @typedef {null|string|number|{ v: string|number, style: 'head'|'bold'|'metres'|'boldMetres' }} Cell  a string is a text
 *   cell, whatever it looks like; a number is a number cell
 * @typedef {{ name: string, rows: Cell[][], widths?: number[], header?: boolean }} SheetSpec  `header`: the first row
 *   stays in view and has a filter
 */

/** The cell formats, by their place in styles.xml. */
const STYLE = { text: 1, head: 2, bold: 3, metres: 4, boldMetres: 5 };

const MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const DOC_RELS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const PACKAGE_RELS = 'http://schemas.openxmlformats.org/package/2006/relationships';
const DECLARATION = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';

const attribute = (text) => String(text).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

/** Text for a cell: what XML can't hold, and a CR that it would turn into LF, as Excel's _xHHHH_. */
const cellText = (text) => attribute(text
  .replace(/_(?=x[0-9a-fA-F]{4}_)/g, '_x005F_')
  .replace(/[\u0000-\u0008\u000b-\u001f\ufffe\uffff]|\p{Surrogate}/gu, (c) => `_x${c.charCodeAt(0).toString(16).toUpperCase().padStart(4, '0')}_`));

/** A, B, ... Z, AA, ... for the column at this place. */
const letters = (i) => (i < 26 ? '' : letters(Math.floor(i / 26) - 1)) + String.fromCharCode(65 + (i % 26));

function cellXml(cell, ref) {
  if (cell === null || cell === undefined || cell === '') return '';
  const { v, style } = typeof cell === 'object' ? cell : { v: cell };
  if (typeof v === 'number') return `<c r="${ref}"${style ? ` s="${STYLE[style]}"` : ''}><v>${v}</v></c>`;
  return `<c r="${ref}" s="${STYLE[style ?? 'text']}" t="inlineStr"><is><t xml:space="preserve">${cellText(v)}</t></is></c>`;
}

/** The last column and row of a sheet with a header, as "I12". */
const corner = ({ rows }) => `${letters(rows[0].length - 1)}${rows.length}`;

function sheetXml(sheet, first) {
  const rows = sheet.rows.map((row, r) => `<row r="${r + 1}">${row.map((cell, c) => cellXml(cell, `${letters(c)}${r + 1}`)).join('')}</row>`);
  const pane = sheet.header ? '<pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/><selection pane="bottomLeft" activeCell="A2" sqref="A2"/>' : '';
  const cols = (sheet.widths ?? []).map((width, i) => `<col min="${i + 1}" max="${i + 1}" width="${width}" customWidth="1"/>`).join('');
  return `${DECLARATION}<worksheet xmlns="${MAIN}"><sheetViews><sheetView workbookViewId="0"${first ? ' tabSelected="1"' : ''}>${pane}</sheetView></sheetViews>`
    + `<sheetFormatPr defaultRowHeight="15"/>${cols ? `<cols>${cols}</cols>` : ''}<sheetData>${rows.join('')}</sheetData>`
    + `${sheet.header ? `<autoFilter ref="A1:${corner(sheet)}"/>` : ''}</worksheet>`;
}

const STYLES = `${DECLARATION}<styleSheet xmlns="${MAIN}">`
  + '<fonts count="2"><font><sz val="11"/><name val="Calibri"/><family val="2"/></font><font><b/><sz val="11"/><name val="Calibri"/><family val="2"/></font></fonts>'
  + '<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>'
  + '<fill><patternFill patternType="solid"><fgColor rgb="FFD9D9D9"/><bgColor indexed="64"/></patternFill></fill></fills>'
  + '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>'
  + '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>'
  // As STYLE: plain, text ("@", so a name typed over stays text), header, bold, metres, bold metres.
  + '<cellXfs count="6">'
  + '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>'
  + '<xf numFmtId="49" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>'
  + '<xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/>'
  + '<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/>'
  + '<xf numFmtId="2" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>'
  + '<xf numFmtId="2" fontId="1" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1"/>'
  + '</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>';

/** The parts of the package: path -> XML. */
function parts(sheets) {
  const type = (name) => `application/vnd.openxmlformats-officedocument.spreadsheetml.${name}+xml`;
  const relations = (list) => `${DECLARATION}<Relationships xmlns="${PACKAGE_RELS}">${list
    .map(([kind, target], i) => `<Relationship Id="rId${i + 1}" Type="${DOC_RELS}/${kind}" Target="${target}"/>`).join('')}</Relationships>`;
  // Excel names the range of a filter too.
  const filters = sheets.map((sheet, i) => (sheet.header
    ? `<definedName name="_xlnm._FilterDatabase" localSheetId="${i}" hidden="1">'${attribute(sheet.name)}'!$A$1:$${corner(sheet).replace(/\d/, '$$$&')}</definedName>`
    : '')).join('');
  return {
    '[Content_Types].xml': `${DECLARATION}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">`
      + '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>'
      + `<Override PartName="/xl/workbook.xml" ContentType="${type('sheet.main')}"/><Override PartName="/xl/styles.xml" ContentType="${type('styles')}"/>`
      + `${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="${type('worksheet')}"/>`).join('')}</Types>`,
    '_rels/.rels': relations([['officeDocument', 'xl/workbook.xml']]),
    'xl/workbook.xml': `${DECLARATION}<workbook xmlns="${MAIN}" xmlns:r="${DOC_RELS}"><bookViews><workbookView/></bookViews><sheets>`
      + `${sheets.map((sheet, i) => `<sheet name="${attribute(sheet.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets>`
      + `${filters ? `<definedNames>${filters}</definedNames>` : ''}</workbook>`,
    'xl/_rels/workbook.xml.rels': relations([...sheets.map((_, i) => ['worksheet', `worksheets/sheet${i + 1}.xml`]), ['styles', 'styles.xml']]),
    'xl/styles.xml': STYLES,
    ...Object.fromEntries(sheets.map((sheet, i) => [`xl/worksheets/sheet${i + 1}.xml`, sheetXml(sheet, i === 0)])),
  };
}

/** Little-endian fields as bytes: [value, size] pairs. */
function fields(...list) {
  const out = new Uint8Array(list.reduce((sum, [, size]) => sum + size, 0));
  let at = 0;
  for (const [value, size] of list) for (let k = 0; k < size; k++) out[at++] = (value >>> (8 * k)) & 0xff;
  return out;
}

const DOS_DATE = 0x21; // 1980-01-01: the same list gives the same file

async function zip(files) {
  const local = [];
  const central = [];
  let offset = 0;
  for (const [path, content] of Object.entries(files)) {
    const name = new TextEncoder().encode(path);
    const data = new TextEncoder().encode(content);
    const packed = await through(data, new CompressionStream('deflate-raw'));
    // Version 2.0, no flags, deflate, time, date, CRC, sizes, lengths of name and extra field.
    const common = [[20, 2], [0, 2], [8, 2], [0, 2], [DOS_DATE, 2], [crc32(data), 4], [packed.length, 4], [data.length, 4], [name.length, 2], [0, 2]];
    local.push(fields([0x04034b50, 4], ...common), name, packed);
    central.push(fields([0x02014b50, 4], [20, 2], ...common, [0, 2], [0, 2], [0, 2], [0, 4], [offset, 4]), name);
    offset += 30 + name.length + packed.length;
  }
  const count = central.length / 2;
  const size = central.reduce((sum, part) => sum + part.length, 0);
  const end = fields([0x06054b50, 4], [0, 2], [0, 2], [count, 2], [count, 2], [size, 4], [offset, 4], [0, 2]);
  return new Uint8Array(await new Blob([...local, ...central, end]).arrayBuffer());
}

/** The bytes of a workbook with these sheets. @param {SheetSpec[]} sheets @returns {Promise<Uint8Array>} */
export const writeXlsx = (sheets) => zip(parts(sheets));

// ------------------------------------------------------------------ reading: the package

/** The entries of a ZIP, as its central directory lists them: path -> { method, crc, packed, size, local, flags }. */
function directory(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let end = bytes.length - 22;
  // The record that ends the file may have a comment of up to 65535 bytes after it.
  while (end >= 0 && end > bytes.length - 22 - 65536 && view.getUint32(end, true) !== 0x06054b50) end -= 1;
  if (end < 0 || view.getUint32(end, true) !== 0x06054b50) throw new XlsxError(DAMAGED);
  const entries = new Map();
  let at = view.getUint32(end + 16, true);
  for (let i = view.getUint16(end + 10, true); i > 0; i--) {
    if (view.getUint32(at, true) !== 0x02014b50) throw new XlsxError(DAMAGED);
    const nameLength = view.getUint16(at + 28, true);
    const name = new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + nameLength));
    entries.set(name.toLowerCase(), {
      flags: view.getUint16(at + 8, true), method: view.getUint16(at + 10, true), crc: view.getUint32(at + 16, true),
      packed: view.getUint32(at + 20, true), size: view.getUint32(at + 24, true), local: view.getUint32(at + 42, true),
    });
    at += 46 + nameLength + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
  }
  return entries;
}

/** Gives the text of a part, or null when there is none; all parts together stay within the limit. */
function unpacker(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const entries = directory(bytes);
  let room = LIMITS.unpacked;
  return async (path) => {
    const entry = entries.get(path.toLowerCase());
    if (!entry) return null;
    if (entry.flags & 1 || (entry.method !== 0 && entry.method !== 8)) throw new XlsxError(DAMAGED);
    if (entry.size > room) throw new XlsxError(TOO_LARGE);
    // Only the lengths of the name and extra field are taken from the local header: its sizes may be left empty.
    if (view.getUint32(entry.local, true) !== 0x04034b50) throw new XlsxError(DAMAGED);
    const from = entry.local + 30 + view.getUint16(entry.local + 26, true) + view.getUint16(entry.local + 28, true);
    if (from + entry.packed > bytes.length) throw new XlsxError(DAMAGED);
    const packed = bytes.subarray(from, from + entry.packed);
    const data = entry.method === 8 ? await through(packed, new DecompressionStream('deflate-raw'), room) : packed;
    if (data.length > room) throw new XlsxError(TOO_LARGE);
    if (crc32(data) !== entry.crc) throw new XlsxError(DAMAGED);
    room -= data.length;
    const utf16 = data[0] === 0xff && data[1] === 0xfe ? 'utf-16le' : data[0] === 0xfe && data[1] === 0xff ? 'utf-16be' : null;
    return new TextDecoder(utf16 ?? 'utf-8').decode(data);
  };
}

// ------------------------------------------------------------------ reading: the XML

const NAMED = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

const decoded = (text) => text.replace(/&(#x[0-9a-fA-F]+|#\d+|amp|lt|gt|quot|apos);/g, (_, what) => {
  if (what[0] !== '#') return NAMED[what];
  const code = what[1] === 'x' ? parseInt(what.slice(2), 16) : Number(what.slice(1));
  if (code > 0x10ffff) throw new XlsxError(DAMAGED);
  return String.fromCodePoint(code);
});

const local = (name) => name.slice(name.indexOf(':') + 1);

const TAG = /<(\/?)([^\s/>]+)((?:\s+[^\s=/>]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>/y;
const ATTRIBUTE = /([^\s=/>]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;

/**
 * Walks an XML text. Elements are given by their names without prefix; attributes keep theirs. A text that is not whole
 * is refused.
 * @param {string} source
 * @param {{ open?: (name: string, attributes: Record<string, string>) => void, text?: (text: string) => void,
 *   close?: (name: string) => void }} on
 */
function walk(source, { open, text, close }) {
  const xml = source.replace(/\r\n?/g, '\n');
  const stack = [];
  let seen = false;
  let at = 0;
  const past = (mark) => {
    const found = xml.indexOf(mark, at);
    if (found < 0) throw new XlsxError(DAMAGED);
    const inside = xml.slice(at, found);
    at = found + mark.length;
    return inside;
  };
  while (at < xml.length) {
    let next = xml.indexOf('<', at);
    if (next < 0) next = xml.length;
    if (next > at && stack.length) text?.(decoded(xml.slice(at, next)));
    at = next;
    if (at === xml.length) break;
    if (xml.startsWith('<!--', at)) past('-->');
    else if (xml.startsWith('<![CDATA[', at)) {
      at += 9;
      text?.(past(']]>'));
    } else if (xml.startsWith('<?', at)) past('?>');
    else {
      TAG.lastIndex = at;
      const tag = TAG.exec(xml);
      if (!tag) throw new XlsxError(DAMAGED);
      at = TAG.lastIndex;
      const [, closing, full, list, empty] = tag;
      const name = local(full);
      if (closing) {
        if (stack.pop() !== full) throw new XlsxError(DAMAGED);
        close?.(name);
        continue;
      }
      seen = true;
      open?.(name, Object.fromEntries([...list.matchAll(ATTRIBUTE)].map((m) => [m[1], decoded(m[2] ?? m[3])])));
      if (empty) close?.(name);
      else stack.push(full);
    }
  }
  if (!seen || stack.length) throw new XlsxError(DAMAGED);
}

/** A part's path from a relationship target, which is relative to the folder of the part it belongs to, or absolute. */
function resolve(folder, target) {
  const out = [];
  for (const step of (target.startsWith('/') ? target : `${folder}${target}`).split('/')) {
    if (step === '..') out.pop();
    else if (step && step !== '.') out.push(step);
  }
  return out.join('/');
}

/** id -> { kind, path } of the relationships of a part. */
async function relations(read, part) {
  const slash = part.lastIndexOf('/') + 1;
  const xml = await read(`${part.slice(0, slash)}_rels/${part.slice(slash)}.rels`);
  const out = new Map();
  if (xml === null) return out;
  walk(xml, {
    open(name, a) {
      if (name === 'Relationship') out.set(a.Id, { kind: String(a.Type).split('/').pop(), path: resolve(part.slice(0, slash), String(a.Target)) });
    },
  });
  return out;
}

const unescaped = (text) => text.replace(/_x([0-9a-fA-F]{4})_/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)));

/**
 * Collects the text of a string item (`si` or `is`): its `t` elements, plain or in rich text runs, without the phonetic
 * ones.
 */
function stringItem() {
  let value = '';
  let inText = false;
  let phonetic = 0;
  return {
    open(name) {
      if (name === 'rPh') phonetic += 1;
      else if (name === 't') inText = !phonetic;
    },
    text(t) { if (inText) value += t; },
    close(name) {
      if (name === 'rPh') phonetic -= 1;
      else if (name === 't') inText = false;
    },
    value: () => unescaped(value),
  };
}

function sharedStrings(xml) {
  const out = [];
  let item = null;
  walk(xml, {
    open(name) {
      if (name === 'si') item = stringItem();
      else item?.open(name);
    },
    text(t) { item?.text(t); },
    close(name) {
      if (name === 'si') {
        out.push(item.value());
        item = null;
      } else item?.close(name);
    },
  });
  return out;
}

/** A number as JavaScript prints it, but never in exponent form. */
function plainNumber(number) {
  const text = String(number);
  const match = /^(-?)(\d)(?:\.(\d+))?e([+-]\d+)$/.exec(text);
  if (!match) return text;
  const [, sign, first, rest = '', exponent] = match;
  const digits = first + rest;
  const point = 1 + Number(exponent);
  return point <= 0 ? `${sign}0.${'0'.repeat(-point)}${digits}` : `${sign}${digits}${'0'.repeat(Math.max(0, point - digits.length))}`;
}

/** The place of a cell reference like "AB7", from 0, or null. */
function columnOf(reference) {
  const match = /^([A-Z]+)\d+$/.exec(reference ?? '');
  return match ? [...match[1]].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1 : null;
}

/** What a cell holds, as text; null for a formula without a stored value. */
function cellValue({ type, value, formula, item }, strings) {
  if (type === 'inlineStr') return item?.value() ?? '';
  if (formula && (value === null || (value === '' && type !== 'str'))) return null;
  if (value === null || value === '') return '';
  if (type === 's') {
    const found = strings[Number(value)];
    if (found === undefined) throw new XlsxError(DAMAGED);
    return found;
  }
  if (type === 'str') return unescaped(value);
  if (type === 'b') return value.trim() === '1' ? 'TRUE' : 'FALSE';
  if (type === 'e' || type === 'd') return value;
  const number = Number(value);
  return Number.isFinite(number) ? plainNumber(number) : value;
}

/**
 * The rows of a worksheet at the places Excel shows them, blank rows and cells as blanks. `error` names the first formula
 * that has no stored value.
 */
function worksheet(xml, sheetName, strings, budget) {
  const rows = [];
  let error = null;
  let r = -1;
  let c = -1;
  let cell = null;
  let inValue = false;
  walk(xml, {
    open(name, a) {
      if (name === 'row') {
        r = a.r ? Number(a.r) - 1 : r + 1;
        c = -1;
        if (!(r >= 0 && r < LIMITS.rows)) throw new XlsxError(DAMAGED);
      } else if (name === 'c') {
        c = columnOf(a.r) ?? c + 1;
        if (c >= LIMITS.columns) throw new XlsxError(DAMAGED);
        cell = { type: a.t, value: null, formula: false, item: null };
      } else if (!cell) return;
      else if (name === 'v') {
        inValue = true;
        cell.value = '';
      } else if (name === 'f') cell.formula = true;
      else if (name === 'is') cell.item = stringItem();
      else cell.item?.open(name);
    },
    text(t) {
      if (inValue) cell.value += t;
      else cell?.item?.text(t);
    },
    close(name) {
      if (!cell) return;
      if (name === 'v') inValue = false;
      else if (name === 'c') {
        let value = cellValue(cell, strings);
        if (value === null) {
          error ??= `Cell ${letters(c)}${r + 1} of sheet \u201c${sheetName}\u201d has a formula without a stored value. Open the workbook in Excel and save it.`;
          value = '';
        }
        cell = null;
        if (value === '' || r < 0) return;
        const grown = Math.max(0, r + 1 - rows.length) + Math.max(0, c + 1 - (rows[r]?.length ?? 0));
        budget.cells -= grown;
        if (budget.cells < 0) throw new XlsxError(TOO_LARGE);
        while (rows.length <= r) rows.push([]);
        while (rows[r].length < c) rows[r].push('');
        rows[r][c] = value;
      } else cell.item?.close(name);
    },
  });
  return { name: sheetName, rows, error };
}

async function readParts(bytes) {
  const read = unpacker(bytes);
  const main = [...(await relations(read, '')).values()].find((r) => r.kind === 'officeDocument')?.path ?? 'xl/workbook.xml';
  const workbook = await read(main);
  if (workbook === null || !main.endsWith('.xml')) throw new XlsxError('This is not an Excel workbook (.xlsx). In Excel, save it as an .xlsx file.');
  const listed = [];
  walk(workbook, {
    open(name, a) {
      if (name !== 'sheet') return;
      // The relationship id has a prefix of its own choosing; "sheetId" is something else.
      const id = Object.keys(a).find((key) => key.endsWith(':id'));
      listed.push({ name: a.name ?? '', id: a[id] });
    },
  });
  const rels = await relations(read, main);
  const sharedPath = [...rels.values()].find((r) => r.kind === 'sharedStrings')?.path;
  const shared = sharedPath ? await read(sharedPath) : null;
  const strings = shared === null ? [] : sharedStrings(shared);
  const budget = { cells: LIMITS.cells };
  const sheets = [];
  for (const { name, id } of listed) {
    const rel = rels.get(id);
    if (!rel) throw new XlsxError(DAMAGED);
    if (rel.kind !== 'worksheet') continue; // a chart sheet has no cells
    const xml = await read(rel.path);
    if (xml === null) throw new XlsxError(DAMAGED);
    sheets.push(worksheet(xml, name, strings, budget));
  }
  return { sheets };
}

/**
 * The cells of a workbook as text. Throws `XlsxError` when it can't be read.
 * @param {Uint8Array|ArrayBuffer} input
 * @returns {Promise<{ sheets: { name: string, rows: string[][], error: string|null }[] }>}
 */
export async function readXlsx(input) {
  const bytes = new Uint8Array(input);
  if (startsWith(bytes, OLE)) throw new XlsxError(OLD);
  try {
    return await readParts(bytes);
  } catch (err) {
    // Offsets outside the file and data that does not unpack come out as other errors.
    throw err instanceof XlsxError ? err : new XlsxError(DAMAGED);
  }
}
