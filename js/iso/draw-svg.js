// The sheet's items as SVG, for the screen, and as a PNG made from that SVG. Uses DOM methods only.

const NS = 'http://www.w3.org/2000/svg';
const FONT = 'Helvetica, Arial, sans-serif';

const at = (n) => String(Math.round(n * 100) / 100);
const pointList = (points) => points.map(([x, y]) => `${at(x)},${at(y)}`).join(' ');

function node(doc, tag, attributes) {
  const el = doc.createElementNS(NS, tag);
  for (const [key, value] of Object.entries(attributes)) el.setAttribute(key, value);
  return el;
}

/** One item of a sheet as an SVG node. */
export function itemNode(doc, item) {
  const paint = () => ({ fill: item.fill ?? 'none', stroke: item.stroke ?? 'none', 'stroke-width': at(item.width), 'stroke-linejoin': 'round' });
  if (item.type === 'line') return node(doc, 'polyline', { points: pointList(item.points), fill: 'none', stroke: item.color, 'stroke-width': at(item.width), 'stroke-linecap': 'round' });
  if (item.type === 'polygon') return node(doc, 'polygon', { points: pointList(item.points), ...paint() });
  if (item.type === 'ellipse') {
    return node(doc, 'ellipse', { cx: at(item.cx), cy: at(item.cy), rx: at(item.rx), ry: at(item.ry), transform: `rotate(${at(item.rotate)} ${at(item.cx)} ${at(item.cy)})`, ...paint() });
  }
  const text = node(doc, 'text', {
    x: at(item.x), y: at(item.y), fill: item.color, 'font-family': FONT, 'font-size': at(item.size), 'text-anchor': item.anchor,
    ...(item.bold ? { 'font-weight': 'bold' } : {}),
  });
  text.textContent = item.text;
  return text;
}

/** @param {{ width: number, height: number, items: import('./sheet.js').Item[] }} sheet @param {Document} [doc] */
export function sheetSvg(sheet, doc = document) {
  const svg = node(doc, 'svg', { viewBox: `0 0 ${sheet.width} ${sheet.height}`, width: sheet.width, height: sheet.height });
  svg.append(...sheet.items.map((item) => itemNode(doc, item)));
  return svg;
}

/** A PNG of the sheet at `scale` pixels per point. @returns {Promise<Blob>} */
export async function sheetPng(sheet, scale = 3) {
  const svg = sheetSvg(sheet);
  svg.setAttribute('width', sheet.width * scale);
  svg.setAttribute('height', sheet.height * scale);
  const url = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(svg)], { type: 'image/svg+xml' }));
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = sheet.width * scale;
    canvas.height = sheet.height * scale;
    canvas.getContext('2d').drawImage(image, 0, 0);
    return await new Promise((resolve, reject) => canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('The picture could not be made.'))), 'image/png'));
  } finally {
    URL.revokeObjectURL(url);
  }
}
