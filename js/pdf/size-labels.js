// Pipe size labels in the text of a page: "Ø40 TEST", "DN 65", "∅125, SAMPLE", "65Ø". Pure: takes PDF.js text content.
//
// A label is often several text items (the symbol in one font, the number in another), so items that follow each other on
// one line are joined first. Lines printed right above or below a label belong to it ("∅125, SAMPLE" over "7.00m FALL"):
// they are not read, but the block they form together says where the label sits.

const SYMBOL = '[ØøΦφ∅⌀]';
// A comma next to a number makes it part of a longer one ("1,200"), which is not read.
const END = '(?![\\d.]|,\\d)';
const PATTERNS = [
  new RegExp(`${SYMBOL}\\s*(\\d{2,4})${END}`),
  new RegExp(`(?:^|[^A-Z])DN\\s*(\\d{2,4})${END}`, 'i'),
  new RegExp(`(?:^|[^\\d.,])(\\d{2,4})\\s*(?:mm)?\\s*${SYMBOL}`, 'i'),
  /(?:^|[^\d.,])(\d{2,4})\s*(?:mm)?\s*DIA(?![A-Z])/i,
  new RegExp(`(?:^|[^A-Z])DIA\\.?\\s*(\\d{2,4})${END}`, 'i'),
];
/** Texts that give a diameter of something that is not a pipe. */
const NOT_PIPE = /\b(?:REBARS?|BOLTS?|HOLES?)\b/i;
/** "Ø100x5": a size run into another number is a section or a fitting, not the size of the pipe. */
const RUN_ON = new RegExp(`(?:(?:${SYMBOL}|DN|DIA)\\s*\\d{2,4}|\\d{2,4}(?:mm)?(?:${SYMBOL}|DIA))[x×]\\d`, 'i');
/** A label is short: the rest of a long text is not looked at. */
const MAX_TEXT = 200;
const MIN_DN = 10;
const MAX_DN = 2400;

/** The size a text states, in mm, or null. @param {string} text */
export function sizeInText(full) {
  const text = full.slice(0, MAX_TEXT);
  if (NOT_PIPE.test(text) || RUN_ON.test(text)) return null;
  // "1234mm DIA. x 5678mm" is a tank or an opening, not a pipe
  if (/\d\s*(?:mm)?\s*DIA(?![A-Z])[^\d]{0,8}[x×]\s*\d{3}/i.test(text)) return null;
  for (const pattern of PATTERNS) {
    const n = Number(pattern.exec(text)?.[1]);
    if (n >= MIN_DN && n <= MAX_DN) return n;
  }
  return null;
}

/** The service a label names after its size ("TEST" in "Ø40 TEST"), or null: the first word of capitals. @param {string} text */
export function serviceInText(text) {
  const after = text.slice(0, MAX_TEXT).replace(new RegExp(`^.*?(?:${SYMBOL}|DN|DIA\\.?)\\s*\\d*\\s*`, 'i'), '');
  return /(?:^|[^A-Za-z])(?!MM\b|DN\b|DIA\b)([A-Z]{2,5})(?![A-Za-z])/.exec(after)?.[1] ?? null;
}

/**
 * @typedef {{ dn: number, service?: string|null, text: string, x: number, y: number, ux: number, uy: number, half: number, h: number, up: number, down: number }} SizeLabel
 *   (x, y) is the middle of the label's own line, (ux, uy) its reading direction, `half` half its length and `h` its text
 *   height. `up` and `down` say how far its block reaches from (x, y) across the reading direction (down = the next line's side).
 */

/** Text items joined into lines, in page space. */
function textLines(items, t, isVisible) {
  const lines = [];
  const marked = [];
  let hidden = 0;
  for (const item of items) {
    if (item.type) {
      if (item.type === 'endMarkedContent') hidden -= marked.pop() ?? 0;
      else {
        const off = item.type === 'beginMarkedContentProps' && item.id && !isVisible({ type: 'OCG', id: item.id }) ? 1 : 0;
        marked.push(off);
        hidden += off;
      }
      continue;
    }
    if (hidden || !item.str || !item.str.trim()) continue;
    const m = item.transform;
    let ux = t[0] * m[0] + t[2] * m[1];
    let uy = t[1] * m[0] + t[3] * m[1];
    const unit = Math.hypot(ux, uy);
    if (!(unit > 0)) continue;
    ux /= unit;
    uy /= unit;
    const zoom = Math.sqrt(Math.abs(t[0] * t[3] - t[1] * t[2]));
    const h = Math.hypot(m[2], m[3]) * zoom;
    const x = t[0] * m[4] + t[2] * m[5] + t[4];
    const y = t[1] * m[4] + t[3] * m[5] + t[5];
    const width = item.width * zoom;
    const last = lines.at(-1);
    if (last && ux * last.ux + uy * last.uy > 0.999) {
      const along = (x - last.x) * ux + (y - last.y) * uy - last.width;
      const across = (y - last.y) * ux - (x - last.x) * uy;
      if (Math.abs(across) < 0.25 * last.h && along > -0.3 * last.h && along < 0.6 * last.h) {
        last.text += (along > 0.15 * last.h ? ' ' : '') + item.str;
        last.width = along + last.width + width;
        last.h = Math.max(last.h, h);
        continue;
      }
    }
    lines.push({ text: item.str, x, y, ux, uy, width, h });
  }
  return lines;
}

/**
 * @param {{ items: any[] }} content `page.getTextContent({ includeMarkedContent: true })`
 * @param {number[]} transform the page's viewport transform at scale 1
 * @param {(props: any) => boolean} [isVisible] whether an optional content group is shown
 * @returns {SizeLabel[]}
 */
export function sizeLabels(content, transform, isVisible = () => true) {
  const lines = textLines(content.items, transform, isVisible).map((l) => ({
    // the baseline start becomes the middle of the text: half the length along, about a third of the height up
    ...l, half: l.width / 2, x: l.x + (l.ux * l.width) / 2 + l.uy * 0.36 * l.h, y: l.y + (l.uy * l.width) / 2 - l.ux * 0.36 * l.h,
  }));
  const labels = [];
  for (const l of lines) {
    const dn = sizeInText(l.text);
    if (dn === null) continue;
    const label = { dn, service: serviceInText(l.text), text: l.text.trim(), x: l.x, y: l.y, ux: l.ux, uy: l.uy, half: l.half, h: l.h, up: 0.5 * l.h, down: 0.5 * l.h };
    for (const o of lines) {
      if (o === l || Math.abs(o.x - l.x) + Math.abs(o.y - l.y) > 2 * (l.half + o.half) || o.ux * l.ux + o.uy * l.uy < 0.99 || Math.abs(o.h - l.h) > 0.25 * l.h) continue;
      const along = (o.x - l.x) * l.ux + (o.y - l.y) * l.uy;
      const across = (o.y - l.y) * l.ux - (o.x - l.x) * l.uy;
      if (Math.abs(along) > Math.max(l.half, o.half) * 0.8 || Math.abs(across) > 1.8 * l.h || Math.abs(across) < 0.6 * l.h || sizeInText(o.text) !== null) continue;
      if (across > 0) label.down = Math.max(label.down, across + 0.5 * o.h);
      else label.up = Math.max(label.up, -across + 0.5 * o.h);
    }
    labels.push(label);
  }
  return labels;
}
