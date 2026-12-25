// Inline SVG icons for UI built from script. Each is a 24x24 outline drawn with `currentColor`.
// Icons are decorative: the button that holds one carries the accessible name.

const SVG_NS = 'http://www.w3.org/2000/svg';

const PATHS = {
  select: ['M5 3l14 7-6 2-2 6z'],
  trace: ['M4 18l5-8 5 4 6-9', 'M2.5 18a1.5 1.5 0 1 0 3 0a1.5 1.5 0 1 0-3 0', 'M18.5 5a1.5 1.5 0 1 0 3 0a1.5 1.5 0 1 0-3 0'],
  // A pipe with a branch, and the flash of doing it by itself.
  autoTrace: ['M3 17h7l4-5', 'M10 17h4', 'M1.5 17a1.5 1.5 0 1 0 3 0a1.5 1.5 0 1 0-3 0', 'M16 2.5l-3 5h4l-3 5'],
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
  // Isometric gen.
  eye: ['M2 12s3.5-6.5 10-6.5S22 12 22 12s-3.5 6.5-10 6.5S2 12 2 12z', 'M9 12a3 3 0 1 0 6 0a3 3 0 1 0-6 0'],
  eyeOff: ['M2 12s3.5-6.5 10-6.5S22 12 22 12s-3.5 6.5-10 6.5S2 12 2 12z', 'M9 12a3 3 0 1 0 6 0a3 3 0 1 0-6 0', 'M4 20L20 4'],
  // Two points and the way between them.
  path: ['M4 18a2 2 0 1 0 4 0a2 2 0 1 0-4 0', 'M16 6a2 2 0 1 0 4 0a2 2 0 1 0-4 0', 'M8 18h6a3 3 0 0 0 0-6h-4a3 3 0 0 1 0-6h6'],
  undo: ['M9 14L4 9l5-5', 'M4 9h10a6 6 0 0 1 0 12h-3'],
  redo: ['M15 14l5-5-5-5', 'M20 9H10a6 6 0 0 0 0 12h3'],
  download: ['M12 4v11', 'M7 10l5 5 5-5', 'M4 19h16'],
  warning: ['M12 4l9 16H3z', 'M12 10v4', 'M12 17h.01'],
  help: ['M3 12a9 9 0 1 0 18 0a9 9 0 1 0-18 0', 'M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.7.4-1 .9-1 1.7', 'M12 17h.01'],
  save: ['M5 3h11l3 3v15H5z', 'M8 3v5h7V3', 'M8 21v-7h8v7'],
  load: ['M12 15V4', 'M7 9l5-5 5 5', 'M4 15v5h16v-5'],
  listFile: ['M6 3h8l4 4v14H6z', 'M14 3v4h4', 'M12 11v6', 'M9 14h6'],
  paste: ['M8 5H6v16h12V5h-2', 'M9 3h6v4H9z', 'M9 12h6', 'M9 16h6'],
  plus: ['M12 5v14', 'M5 12h14'],
  minus: ['M5 12h14'],
  fit: ['M4 9V4h5', 'M20 9V4h-5', 'M4 15v5h5', 'M20 15v5h-5'],
  // A broom: back to the automatic drawing.
  tidy: ['M19 4l-8 8', 'M8 11l5 5-2 4c-4 0-6-2-7-6z', 'M7 16l2-1', 'M10 19l1-3'],
  moveUp: ['M6 14l6-6 6 6'],
  moveDown: ['M6 10l6 6 6-6'],
  grip: ['M9 6h.01', 'M15 6h.01', 'M9 12h.01', 'M15 12h.01', 'M9 18h.01', 'M15 18h.01'],
  turnLeft: ['M4 5v5h5', 'M4.5 10a8 8 0 1 1 1 7'],
  turnRight: ['M20 5v5h-5', 'M19.5 10a8 8 0 1 0-1 7'],
  mirror: ['M12 3v18', 'M9 7L4 17h5z', 'M15 7l5 10h-5z'],
  reverse: ['M4 8h15', 'M15 4l4 4-4 4', 'M20 16H5', 'M9 12l-4 4 4 4'],
  duplicate: ['M9 9h11v11H9z', 'M5 15H4V4h11v1'],
  unjoin: ['M9 15l-2 2a3 3 0 0 1-4-4l3-3', 'M15 9l2-2a3 3 0 0 1 4 4l-3 3', 'M8 4l1 3', 'M4 8l3 1', 'M16 20l-1-3', 'M20 16l-3-1'],
  riser: ['M5 20h7V5', 'M8 9l4-4 4 4'],
  riserDown: ['M5 4h7v15', 'M8 15l4 4 4-4'],
  to: ['M4 12h15', 'M14 7l5 5-5 5'],
  up: ['M12 17V4', 'M7 9l5-5 5 5', 'M6 21h12'],
  down: ['M12 7v13', 'M7 15l5 5 5-5', 'M6 3h12'],
  // What is at the end of a pipe. Fittings are drawn as pipes, with two walls, so they read without words.
  endAuto: ['M4 20L15 9', 'M17 3v6', 'M14 6h6', 'M6 5v4', 'M4 7h4', 'M19 14v4', 'M17 16h4'],
  endNone: ['M4 12a8 8 0 1 0 16 0a8 8 0 1 0-16 0', 'M6.5 17.5l11-11'],
  pump: ['M3 13a8 8 0 1 0 16 0a8 8 0 1 0-16 0', 'M11 5h10v6h-2.3', 'M8.5 9.5l7 3.5-7 3.5z'],
  tank: ['M5 6a7 3 0 1 0 14 0a7 3 0 1 0-14 0', 'M5 6v12c0 1.7 3.1 3 7 3s7-1.3 7-3V6', 'M8.5 15h7'],
  endFitting: ['M2 9h8', 'M2 15h8', 'M10 12a6 8 0 1 0 12 0a6 8 0 1 0-12 0'],
  // A pipe (the long box) with what is done to it.
  cut: ['M3 6a3 3 0 1 0 6 0a3 3 0 1 0-6 0', 'M3 18a3 3 0 1 0 6 0a3 3 0 1 0-6 0', 'M8.5 8L21 18', 'M8.5 16L21 6'],
  isometric: ['M12 3l8 4.5v9L12 21l-8-4.5v-9z', 'M4 7.5l8 4.5 8-4.5', 'M12 12v9'],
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
