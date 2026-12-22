// Inline SVG icons for UI built from script. Each is a 24x24 outline drawn with `currentColor`.
// Icons are decorative: the button that holds one carries the accessible name.

const SVG_NS = 'http://www.w3.org/2000/svg';

const PATHS = {
  select: ['M5 3l14 7-6 2-2 6z'],
  trace: ['M4 18l5-8 5 4 6-9', 'M2.5 18a1.5 1.5 0 1 0 3 0a1.5 1.5 0 1 0-3 0', 'M18.5 5a1.5 1.5 0 1 0 3 0a1.5 1.5 0 1 0-3 0'],
  measure: ['M5 19L19 5', 'M3.5 19a1.5 1.5 0 1 0 3 0a1.5 1.5 0 1 0-3 0', 'M17.5 5a1.5 1.5 0 1 0 3 0a1.5 1.5 0 1 0-3 0'],
  fitting: ['M3 8h18', 'M12 8v12', 'M9 20h6'],
  // A magnet: the snap toggle.
  snap: ['M6 4v9a6 6 0 0 0 12 0V4', 'M6 8h4', 'M14 8h4'],
  close: ['M6 6l12 12', 'M18 6L6 18'],
  chevron: ['M6 9l6 6 6-6'],
  // An arrow away from a line: take the size of the run above, or of the one below.
  takeAbove: ['M5 4h14', 'M12 8v12', 'M6.5 14.5L12 20l5.5-5.5'],
  takeBelow: ['M5 20h14', 'M12 16V4', 'M6.5 9.5L12 4l5.5 5.5'],
  // A ruler: the scale of one route.
  scale: ['M3.5 15.5l12-12 5 5-12 12z', 'M7 12l2.5 2.5', 'M10 9l2.5 2.5', 'M13 6l2.5 2.5'],
  pencil: ['M4 20l1-4L16 5l3 3L8 19z', 'M14 7l3 3'],
  // Three lines with a dot each: the steps of a route.
  steps: ['M9 6h11', 'M9 12h11', 'M9 18h11', 'M3.5 6a1 1 0 1 0 2 0a1 1 0 1 0-2 0', 'M3.5 12a1 1 0 1 0 2 0a1 1 0 1 0-2 0', 'M3.5 18a1 1 0 1 0 2 0a1 1 0 1 0-2 0'],
  trash: ['M5 7h14', 'M10 7V4h4v3', 'M7 7l1 13h8l1-13', 'M10 11v6', 'M14 11v6'],
};

/** @param {keyof typeof PATHS} name @returns {SVGSVGElement} */
export function icon(name) {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('class', 'icon');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  for (const d of PATHS[name]) {
    const path = document.createElementNS(SVG_NS, 'path');
    path.setAttribute('d', d);
    svg.appendChild(path);
  }
  return svg;
}

/** The route's way through a fitting and, for a tee, its third opening, as 16x16 paths. The inlet is always at the left centre. */
function fittingPaths({ kind, side, branch }) {
  if (kind === 'tee-straight') return ['M1 8H15', branch ? (branch === 'right' ? 'M8 8V15' : 'M8 8V1') : null];
  if (!side) return ['M1 8H8', null];
  const down = side === 'right';
  if (kind === '45') return [down ? 'M1 8H8L13 13' : 'M1 8H8L13 3', null];
  const route = down ? 'M1 8H8V15' : 'M1 8H8V1';
  if (kind === '90' || !branch) return [route, null];
  return [route, branch === 'ahead' ? 'M8 8H15' : down ? 'M8 8V1' : 'M8 8V15'];
}

/** The small picture of one fitting of a breakdown. Decorative: the words are beside it. @param {{ kind: string, side?: string, branch?: string }} item @returns {SVGSVGElement} */
export function fittingIcon(item) {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('class', 'bd-icon');
  svg.setAttribute('viewBox', '0 0 16 16');
  svg.setAttribute('aria-hidden', 'true');
  const [route, other] = fittingPaths(item);
  for (const [d, className] of [[other, 'bd-icon-other'], [route, 'bd-icon-route']]) {
    if (!d) continue;
    const path = document.createElementNS(SVG_NS, 'path');
    path.setAttribute('d', d);
    path.setAttribute('class', className);
    svg.appendChild(path);
  }
  return svg;
}
