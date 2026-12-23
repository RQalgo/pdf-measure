// An arrow that points the way a pipe of a direction runs on the sheet.

import { COS30, STEPS } from '../layout.js';

const NS = 'http://www.w3.org/2000/svg';

export function arrowIcon(direction) {
  const [x, y] = [STEPS[direction][0] * COS30, STEPS[direction][1] / 2];
  const length = Math.hypot(x, y);
  const [ux, uy] = [x / length, y / length];
  const at = (along, across) => `${(12 + ux * along - uy * across).toFixed(1)} ${(12 + uy * along + ux * across).toFixed(1)}`;
  const vertical = direction === 'Up' || direction === 'Down';
  const d = [
    `M${at(-8, 0)}L${at(8, 0)}`, `M${at(2.5, -4.5)}L${at(8, 0)}L${at(2.5, 4.5)}`,
    // Up and down carry a bar at their tail, so they are not mistaken for the steep directions.
    ...(vertical ? [`M${at(-8, -5)}L${at(-8, 5)}`] : []),
  ];
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  svg.classList.add('icon');
  for (const part of d) {
    const path = document.createElementNS(NS, 'path');
    path.setAttribute('d', part);
    svg.appendChild(path);
  }
  return svg;
}
