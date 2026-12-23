// The widths of Helvetica, so that labels and the table are measured the same on the screen and in the PDF. Pure.

// Characters 32 to 126, in thousandths of the size.
const REGULAR = '278,278,355,556,556,889,667,191,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,278,278,584,584,584,556,1015,667,667,722,722,667,611,778,722,278,500,667,556,833,722,778,667,778,722,667,611,722,667,944,667,667,611,278,278,278,469,556,333,556,556,500,556,556,278,556,556,222,222,500,222,833,556,556,556,556,333,500,278,556,500,722,500,500,500,334,260,334,584'.split(',').map(Number);
const BOLD = '278,333,474,556,556,889,722,238,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,333,333,584,584,584,611,975,722,722,722,722,667,611,778,722,278,556,722,611,833,722,778,667,778,722,667,611,722,667,944,667,667,611,333,278,333,584,556,333,556,611,556,611,556,333,611,611,278,278,556,278,889,611,611,611,611,389,556,333,611,556,778,556,556,500,389,280,389,584'.split(',').map(Number);
const OTHER = { '\u00b0': 400, '\u2026': 1000 };

/** The width of a text in points. An accented letter is as wide as its plain one. */
export function textWidth(text, size, bold = false) {
  const table = bold ? BOLD : REGULAR;
  let sum = 0;
  for (const c of text) sum += OTHER[c] ?? table[c.normalize('NFD').charCodeAt(0) - 32] ?? 556;
  return (sum * size) / 1000;
}

/** The text cut to fit a width, ending in an ellipsis when something was left out. */
export function fitText(text, width, size, bold = false) {
  if (textWidth(text, size, bold) <= width) return text;
  const chars = [...text];
  while (chars.length && textWidth(`${chars.join('').trimEnd()}\u2026`, size, bold) > width) chars.pop();
  return `${chars.join('').trimEnd()}\u2026`;
}
