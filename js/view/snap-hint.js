// A small hint beside the pointer while it is snapped to another route: "joins Route 1".

import { drawLabel } from './routes-layer.js';

/**
 * @param {SVGElement} parent @param {{ x: number, y: number }} screen where the snap is
 * @param {{ name: string }|null} route the route the point joins, if any
 * @param {{ stageWidth: number }} viewport
 */
export function drawJoinHint(parent, screen, route, viewport) {
  if (!route) return;
  const label = drawLabel(parent, [`joins ${route.name}`], { color: '#1b1f24' });
  const right = screen.x + 14 + label.width / 2;
  const cx = right + label.width / 2 > viewport.stageWidth - 4 ? screen.x - 14 - label.width / 2 : right;
  label.moveTo(Math.max(label.width / 2 + 2, cx), Math.max(label.height / 2 + 2, screen.y - 16));
}
