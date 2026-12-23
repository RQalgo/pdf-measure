// The sheet's items as a PDF. pdf-lib is loaded only when a PDF is made.

/**
 * @param {{ width: number, height: number, items: import('./sheet.js').Item[] }} sheet
 * @returns {Promise<{ bytes: Uint8Array, replaced: string[] }>} `replaced` are the characters the PDF's fonts can't show,
 *   written as "?"
 */
export async function sheetPdf(sheet) {
  const { PDFDocument, StandardFonts, degrees, rgb } = await import('../../vendor/pdf-lib/pdf-lib.esm.min.js');
  const doc = await PDFDocument.create();
  const page = doc.addPage([sheet.width, sheet.height]);
  const fonts = { false: await doc.embedFont(StandardFonts.Helvetica), true: await doc.embedFont(StandardFonts.HelveticaBold) };
  const known = new Set(fonts.false.getCharacterSet());
  const replaced = new Set();
  const writable = (text) => [...text.replace(/\s/g, ' ')].map((c) => {
    if (known.has(c.codePointAt(0))) return c;
    replaced.add(c);
    return '?';
  }).join('');
  const color = (hex) => (hex ? rgb(...[1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)) : undefined);
  const up = (y) => sheet.height - y; // PDF counts from the bottom
  const path = (points) => `M ${points.map((p) => p.map((n) => n.toFixed(2)).join(' ')).join(' L ')}`;

  for (const item of sheet.items) {
    if (item.type === 'line') {
      page.drawSvgPath(path(item.points), { x: 0, y: sheet.height, borderColor: color(item.color), borderWidth: item.width, borderLineCap: 1 });
    } else if (item.type === 'polygon') {
      page.drawSvgPath(`${path(item.points)} Z`, {
        x: 0, y: sheet.height, color: color(item.fill), borderColor: color(item.stroke), borderWidth: item.stroke ? item.width : 0,
      });
    } else if (item.type === 'ellipse') {
      page.drawEllipse({
        x: item.cx, y: up(item.cy), xScale: item.rx, yScale: item.ry, rotate: degrees(-item.rotate),
        color: color(item.fill), borderColor: color(item.stroke), borderWidth: item.stroke ? item.width : 0,
      });
    } else {
      const font = fonts[item.bold];
      const value = writable(item.text);
      const share = { start: 0, middle: 0.5, end: 1 }[item.anchor];
      page.drawText(value, { x: item.x - share * font.widthOfTextAtSize(value, item.size), y: up(item.y), size: item.size, font, color: color(item.color) });
    }
  }
  return { bytes: await doc.save(), replaced: [...replaced] };
}
